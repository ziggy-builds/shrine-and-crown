/* SHRINE & CROWN — Stage 5 tests (rival villages, trade, alliances, war).
   Run: node tests/test_stage5.js */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

globalThis.window = undefined;
for (const m of ['config.js', 'rng.js', 'mapgen.js', 'king.js', 'research.js',
                 'people.js', 'prayer.js', 'events.js', 'rivals.js', 'walls.js', 'living.js',
                 'economy.js', 'ai.js', 'save.js', 'sound.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', m), 'utf8'),
                      { filename: m });
}
const SC = globalThis.SC, CFG = SC.CFG, DAY = CFG.DAY_SECONDS;

let passed = 0, failed = 0;
function ok(cond, label, extra) {
  if (cond) { passed++; console.log('  ok  ' + label); }
  else { failed++; console.log('FAIL  ' + label + (extra ? ' — ' + extra : '')); }
}
// A sensible god: mercy/defence/wealth counsel first, war last.
function sensibleGod(pr) {
  const pref = ['mercy', 'defence', 'wealth', 'growth', 'devotion',
                'exploration', 'war'];
  for (const lean of pref) {
    const o = pr.options.filter(x => x.leaning === lean)[0];
    if (o) return o.index;
  }
  return 0;
}
function game(seed, auto) {
  const s = SC.economy.createGame(seed);
  s.prayer.autoPray = auto === undefined ? sensibleGod : auto;
  return s;
}
const OPPOSITES = [['kind', 'cruel'], ['greedy', 'generous'],
                   ['lazy', 'industrious'], ['cautious', 'ambitious']];

console.log('— placement: 30 seeds —');
{
  let minPlayer = 1e9, minRival = 1e9, weak = 0, badTraits = 0, wrongCount = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const s = game('place' + seed);
    if (s.rivals.length !== 3) wrongCount++;
    const start = s.map.start;
    s.rivals.forEach(r => {
      minPlayer = Math.min(minPlayer, Math.hypot(r.x - start.x, r.y - start.y));
      let water = 0, forest = 0, fertile = 0;
      for (let y = r.y - 28; y <= r.y + 28; y++)
        for (let x = r.x - 28; x <= r.x + 28; x++) {
          if (x < 0 || y < 0 || x >= s.map.w || y >= s.map.h) continue;
          const i = y * s.map.w + x;
          if (s.map.terrain[i] === SC.T.WATER) water++;
          if (s.map.terrain[i] === SC.T.FERTILE) fertile++;
          if (s.map.node[i] === SC.N.TREE || s.map.node[i] === SC.N.PINE) forest++;
        }
      if (water < 12 || forest < 24 || fertile < 20) weak++;
      const t = r.ruler.traits;
      if (t.length < 3 || t.length > 5) badTraits++;
      OPPOSITES.forEach(([a, b]) => {
        if (t.includes(a) && t.includes(b)) badTraits++;
      });
      if (Math.round(r.pop) !== 6) badTraits++;
    });
    for (let i = 0; i < 3; i++)
      for (let j = i + 1; j < 3; j++)
        minRival = Math.min(minRival, Math.hypot(
          s.rivals[i].x - s.rivals[j].x, s.rivals[i].y - s.rivals[j].y));
  }
  console.log('  min player↔rival ' + minPlayer.toFixed(1) +
              ' tiles, min rival↔rival ' + minRival.toFixed(1) + ' tiles');
  ok(wrongCount === 0, 'exactly 3 rival villages on every seed');
  ok(minPlayer >= 90, 'rivals far from player start', minPlayer.toFixed(1));
  ok(minRival >= 72, 'rivals far from each other', minRival.toFixed(1));
  ok(weak === 0, 'every rival site survivable (water/forest/fertile)');
  ok(badTraits === 0, 'rulers: 3–5 traits, no opposites, pop ~6');
  const a = game('repeat'), b = game('repeat');
  ok(JSON.stringify(a.rivals.map(r => [r.name, r.x, r.y, r.ruler.name])) ===
     JSON.stringify(b.rivals.map(r => [r.name, r.x, r.y, r.ruler.name])),
     'same seed → same rivals (reproducible)');
  ok(a.rivals.every(r => !r.discovered), 'rivals start undiscovered');
  const bld = a.rivalBuildings.length;
  ok(bld >= 15, 'rival buildings exist on the map (' + bld + ')');
}

console.log('— growth over 12 days —');
{
  const s = game('777');
  const before = s.rivals.map(r => ({
    pop: r.pop, bld: s.rivalBuildings.filter(x => x.owner === r.index).length,
    food: r.stock.food
  }));
  SC.ai.fastForward(s, 12 * DAY);
  s.rivals.forEach((r, i) => {
    const bld = s.rivalBuildings.filter(x => x.owner === r.index).length;
    console.log('  ' + r.name + ' (' + r.ruler.traits.join('/') + '): pop ' +
      before[i].pop + '→' + Math.round(r.pop) + ', buildings ' +
      before[i].bld + '→' + bld + ', food ' + Math.round(before[i].food) +
      '→' + Math.floor(r.stock.food) + ', strength ' +
      SC.rivals.strengthOf(s, r.index));
  });
  const grew = s.rivals.filter((r, i) =>
    r.pop > before[i].pop ||
    s.rivalBuildings.filter(x => x.owner === r.index).length > before[i].bld);
  ok(grew.length >= 2, 'at least 2 of 3 rivals grow (pop or buildings)');
  ok(s.rivals.every(r => r.pop >= 3), 'no rival wiped out');
  // Warlike vs kind ruler, same seed: strength diverges.
  const w = game('traits'), k = game('traits');
  w.rivals[0].ruler.traits = ['warlike', 'paranoid', 'industrious'];
  w.rivals[0].militia = 1;
  k.rivals[0].ruler.traits = ['kind', 'generous', 'pious'];
  k.rivals[0].militia = 1;
  SC.ai.fastForward(w, 10 * DAY);
  SC.ai.fastForward(k, 10 * DAY);
  const ws = SC.rivals.strengthOf(w, 1), ks = SC.rivals.strengthOf(k, 1);
  console.log('  warlike rival strength ' + ws + ' vs kind rival ' + ks);
  ok(ws > ks, 'warlike rival builds more strength than kind rival');
}

console.log('— diplomacy: trade, alliance, betrayal, tribute —');
{
  const s = game('diplo');
  s.prayer.autoPray = 'silent';
  SC.rivals.discoverRival(s, 0, 'test');
  SC.rivals.discoverRival(s, 1, 'test');
  // Forced trade moves real goods both ways, relations rise.
  const aFood = s.rivals[0].stock.food, bWood = s.rivals[1].stock.wood;
  s.rivals[0].stock = { food: 300, wood: 10, stone: 10, iron: 0, gold: 0 };
  s.rivals[1].stock = { food: 20, wood: 300, stone: 10, iron: 0, gold: 0 };
  const relBefore = SC.rivals.relation(s, 1, 2);
  const party = SC.rivals.doTrade(s, 1, 2,
    { giveRes: 'food', giveAmt: 40, getRes: 'wood', getAmt: 30 });
  ok(!!party && party.kind === 'caravan', 'trade caravan spawns');
  ok(s.rivals[0].stock.food === 260, 'goods deducted from sender at departure');
  // Stage 6 balance (trade size/cooldowns) means the receiver may
  // trade/eat the delivery away by day 3 — check on arrival instead.
  // v1.3: rival villages are ~3x farther apart; this caravan's
  // measured march is ~1.4 days, so arrival is checked at day 2.
  SC.ai.fastForward(s, 2 * DAY);
  ok(s.rivals[1].stock.food > 5 ||
     s.log.some(e => /merchant wagon/.test(e.msg)),
     'receiver got the food (' +
     Math.floor(s.rivals[1].stock.food) + ')');
  SC.ai.fastForward(s, 1.8 * DAY);
  ok(s.rivals[0].stock.wood > 10, 'sender got payment wood (' +
     Math.floor(s.rivals[0].stock.wood) + ')');
  ok(SC.rivals.relation(s, 1, 2) > relBefore,
     'relations rose after trade (' + Math.round(relBefore) + '→' +
     Math.round(SC.rivals.relation(s, 1, 2)) + ')');
  // Alliance + ally reacts to attack.
  ok(SC.rivals.formAlliance(s, 0, 1), 'alliance forms player↔rival1');
  ok(SC.rivals.relationState(s, 0, 1) === 'Allied', 'state reads Allied');
  let allyReacted = false;
  for (let trial = 0; trial < 8 && !allyReacted; trial++) {
    const s2 = game('ally' + trial);
    s2.prayer.autoPray = 'silent';
    SC.rivals.formAlliance(s2, 0, 1);
    SC.rivals.declareWar(s2, 2, 0, 'test', { force: true });
    allyReacted = SC.rivals.atWar(s2, 1, 2) ||
      s2.diplomacy.log.some(e => /honours its alliance/.test(e.text));
  }
  ok(allyReacted, 'ally reacts when player is attacked (mutual defence)');
  // Betrayal breaks alliance, raids, relations crater.
  const relAlly = SC.rivals.relation(s, 0, 1);
  ok(SC.rivals.betray(s, 1, 0, { force: true }), 'betrayal executes');
  ok(!SC.rivals.allied(s, 0, 1), 'alliance broken by betrayal');
  ok(SC.rivals.relation(s, 0, 1) < relAlly - 40,
     'relations crater (' + Math.round(relAlly) + '→' +
     Math.round(SC.rivals.relation(s, 0, 1)) + ')');
  ok(s.diplomacy.parties.some(p => p.kind === 'raid' && p.to === 0),
     'betrayal launches a raid on the player');
  // Tribute pay + refuse paths.
  const s3 = game('tribute');
  s3.prayer.autoPray = 'silent';
  const goldBefore = s3.rivals[1].stock.gold + s3.rivals[1].stock.food;
  const paid = SC.rivals.demandTribute(s3, 1, 2,
    { force: true, forcePay: true, amt: 30 });
  ok(paid === 'paid', 'tribute pay path');
  const s4 = game('tribute');
  s4.prayer.autoPray = 'silent';
  s4.rng.chance = () => false;
  const refused = SC.rivals.demandTribute(s4, 1, 2,
    { force: true, amt: 30 });
  ok(refused === 'refused', 'tribute refuse path (war/raid risk follows)');
}

console.log('— raids & war —');
{
  const s = game('raid');
  s.prayer.autoPray = 'silent';
  SC.rivals.discoverRival(s, 0, 'test');
  s.stock.food = 260; s.stock.wood = 160; s.stock.gold = 40;
  s.rivals[0].militia = 7;
  const foodBefore = s.stock.food, popBefore = SC.economy.population(s);
  const raid = SC.rivals.launchRaid(s, 1, 0, { force: true });
  ok(!!raid, 'forced raid marches');
  SC.ai.fastForward(s, 2.5 * DAY);
  console.log('  after raid: player food ' + foodBefore + '→' +
    Math.floor(s.stock.food) + ', pop ' + popBefore + '→' +
    SC.economy.population(s) + ', battles ' + s.diplomacy.counts.battles);
  ok(s.diplomacy.counts.battles >= 1, 'battle resolved at the village');
  ok(s.stock.food < foodBefore + 60, 'raid stole or cost the village');
  ok(SC.economy.population(s) >= 3, 'player village not wiped (floor holds)');
  ok(s.buildings.some(b => b.type === 'townhall'), 'town hall survives');
  // Forced war: battle, loot/tribute, eventual peace.
  const w = game('war');
  w.prayer.autoPray = sensibleGod;
  SC.ai.fastForward(w, 5 * DAY); // past the early grace
  SC.rivals.discoverRival(w, 0, 'test');
  SC.rivals.declareWar(w, 1, 0, 'test', { force: true });
  ok(SC.rivals.atWar(w, 0, 1), 'war declared');
  ok(SC.rivals.relationState(w, 0, 1) === 'War', 'state reads War');
  SC.ai.fastForward(w, 12 * DAY);
  console.log('  war sim: battles ' + w.diplomacy.counts.battles +
    ', peaces ' + w.diplomacy.counts.peaces + ', player pop ' +
    SC.economy.population(w) + ', atWar ' + SC.rivals.atWar(w, 0, 1));
  ok(w.diplomacy.counts.battles >= 1, 'war battle fought');
  ok(w.diplomacy.counts.peaces >= 1 || !SC.rivals.atWar(w, 0, 1),
     'peace eventually (exhaustion/terms)');
  ok(SC.economy.population(w) >= 3, 'player survives the war');
  // Early grace across seeds: no raid/war party hits player before day 4.
  let graceBreaks = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const g = game('grace' + seed);
    for (let step = 0; step < 8; step++) {
      SC.ai.fastForward(g, DAY / 2);
      if (g.time < CFG.RIVALS.GRACE_DAYS * DAY) {
        if (Object.keys(g.diplomacy.wars).some(k => k.startsWith('0-')))
          graceBreaks++;
        if (g.diplomacy.parties.some(p => p.to === 0 && p.kind !== 'caravan'))
          graceBreaks++;
      }
    }
  }
  ok(graceBreaks === 0, 'early grace: no raid/war on player before day 4 (8 seeds)');
}

console.log('— prayer integration —');
{
  const s = game('prayer5');
  s.prayer.autoPray = null;
  SC.ai.fastForward(s, DAY); // founding prayer auto-silenced in ff
  SC.king.applyTraits(s, ['pious', 'kind', 'generous']);
  SC.rivals.discoverRival(s, 0, 'test');
  // Drive until the first-contact prayer opens.
  let opened = null;
  for (let i = 0; i < 600 && !opened; i++) {
    SC.ai.tick(s, 0.5);
    if (s.prayer.phase === 'open') {
      if (s.prayer.current.kind === 'first_contact') opened = s.prayer.current;
      else SC.prayer.answer(s, 'silent');
    }
  }
  ok(!!opened && opened.kind === 'first_contact',
     'first contact opens a prayer', opened && opened.kind);
  if (opened) {
    const labels = opened.options.map(o => o.label).join(' ');
    ok(/gift|trade/i.test(labels) && /distance|fortify/i.test(labels) &&
       /tribute/i.test(labels),
       'first-contact options: gifts/trade, distance, tribute');
    // A pious, trusting king follows greet-with-gifts; relations rise.
    s.king.faith = 100; s.prayer.trust = 100;
    const relBefore = SC.rivals.relation(s, 0, 1);
    const giftOpt = opened.options.filter(o =>
      o.effect === 'diplo:greet_gift')[0];
    const outcome = SC.prayer.answer(s, giftOpt.index);
    ok(outcome.result === 'follow', 'pious king follows the counsel',
       outcome.result);
    SC.ai.fastForward(s, 2 * DAY);
    ok(SC.rivals.relation(s, 0, 1) > relBefore,
       'followed advice warmed relations (' + Math.round(relBefore) +
       '→' + Math.round(SC.rivals.relation(s, 0, 1)) + ')');
  }
  // War-declared prayer options.
  const w = game('warprayer');
  w.prayer.autoPray = null;
  SC.ai.fastForward(w, 5 * DAY);
  SC.rivals.discoverRival(w, 0, 'test');
  SC.ai.fastForward(w, 2 * DAY); // let first-contact resolve (silence)
  SC.rivals.declareWar(w, 1, 0, 'test', { force: true });
  let warPrayer = null;
  for (let i = 0; i < 400 && !warPrayer; i++) {
    SC.ai.tick(w, 0.5);
    if (w.prayer.phase === 'open' &&
        (w.prayer.current.kind === 'war_declared' ||
         w.prayer.current.kind === 'army_sighted'))
      warPrayer = w.prayer.current;
    else if (w.prayer.phase === 'open') SC.prayer.answer(w, 'silent');
  }
  ok(!!warPrayer, 'war declared → king prays', warPrayer && warPrayer.kind);
  if (warPrayer) {
    const labels = warPrayer.options.map(o => o.label).join(' ');
    ok(/militia|field|spear/i.test(labels) && /defend|fortif|bar/i.test(labels),
       'war options: muster/meet them + defend the village');
  }
}

console.log('— iron & gold mining —');
{
  const s = game('mining');
  s.explored.fill(1);
  s.discovered.iron = true; s.discovered.gold = true;
  // v1.5: a mine must be built over the seam first.
  s.stock.wood = 400; s.stock.stone = 200;
  SC.king.issueDecree(s, 'build_mine', { duration: 6 * DAY });
  SC.ai.fastForward(s, 6 * DAY);
  SC.king.issueDecree(s, 'mine_iron', { duration: 3 * DAY });
  SC.ai.fastForward(s, 3 * DAY);
  console.log('  iron stock ' + Math.floor(s.stock.iron) +
              ', gathered ' + s.stats.gathered.iron);
  ok(s.stats.gathered.iron > 0, 'iron actually mined by villagers');
  SC.king.issueDecree(s, 'build_mine', { duration: 6 * DAY });
  SC.ai.fastForward(s, 6 * DAY);
  SC.king.issueDecree(s, 'mine_gold', { duration: 3 * DAY });
  SC.ai.fastForward(s, 3 * DAY);
  console.log('  gold stock ' + Math.floor(s.stock.gold) +
              ', gathered ' + s.stats.gathered.gold);
  ok(s.stats.gathered.gold > 0, 'gold actually mined by villagers');
}

console.log('— long sanity: 3 seeds × 20 days —');
{
  for (const seed of ['777', '42', '2026']) {
    const s = game(seed);
    const t0 = Date.now();
    SC.ai.fastForward(s, 20 * DAY);
    const ms = Date.now() - t0;
    const snap = SC.rivals.snapshotData(s);
    const c = snap.counts;
    console.log('  seed ' + seed + ': day ' + s.day + ', player pop ' +
      SC.economy.population(s) + ', king ' + s.king.name + ', food ' +
      Math.floor(s.stock.food) + ', iron ' + Math.floor(s.stock.iron) +
      ', gold ' + Math.floor(s.stock.gold) + ', militia ' +
      snap.playerMilitia + ', strength ' + snap.playerStrength +
      ' (' + ms + 'ms)');
    console.log('    diplomacy counts ' + JSON.stringify(c));
    console.log('    relations matrix ' + JSON.stringify(snap.relations));
    snap.rivals.forEach(r => console.log('    ' + r.name + ' pop ' + r.pop +
      ' strength ' + r.strength + ' rel ' + r.relation + ' ' +
      r.relationState + ' discovered ' + r.discovered));
    ok(SC.economy.population(s) >= 5, 'seed ' + seed + ' player alive (pop ≥ 5)');
    ok(c.trades + c.gifts >= 3, 'seed ' + seed + ' diplomacy visibly happens');
    ok(s.rivals.every(r => r.pop >= 3), 'seed ' + seed + ' rivals persist');
    const nan = [s.stock.food, s.stock.wood, s.stock.iron, s.stock.gold,
                 s.village.unrest].some(v => Number.isNaN(v)) ||
      snap.relations.flat().some(v => Number.isNaN(v));
    ok(!nan, 'seed ' + seed + ' no NaN');
    ok(ms < 30000, 'seed ' + seed + ' perf fine (' + ms + 'ms / 20 days)');
  }
  const s = game('snap');
  const snap = SC.rivals.snapshotData(s);
  ok(snap.rivals.length === 3 && snap.relations.length === 4 &&
     Array.isArray(snap.wars) && Array.isArray(snap.parties) &&
     Array.isArray(snap.diplomacyLog),
     'snapshot: rivals/relations/wars/parties/diplomacy log');
  ok(SC.VERSION === 'SHRINE & CROWN — Stage 6 · v1.5 Living World', 'version marker v1.5 Living World');
}

console.log('\nStage 5: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
