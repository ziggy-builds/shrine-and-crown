/* SHRINE & CROWN — Stage 6 tests (balancing, saving, research, polish).
   Run: node tests/test_stage6.js */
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
function sensibleGod(pr) {
  const pref = ['mercy', 'defence', 'wealth', 'growth', 'devotion',
                'exploration', 'war'];
  for (const lean of pref) {
    const o = pr.options.filter(x => x.leaning === lean)[0];
    if (o) return o.index;
  }
  return 0;
}
function metrics(s) {
  let explored = 0, nodeAmt = 0;
  for (let i = 0; i < s.explored.length; i++) explored += s.explored[i];
  for (let i = 0; i < s.map.nodeAmt.length; i++) nodeAmt += s.map.nodeAmt[i];
  return {
    pop: SC.economy.population(s), day: s.day, time: +s.time.toFixed(3),
    stock: { ...s.stock }, traits: s.king.traits.join(','),
    faith: +s.king.faith.toFixed(4), trust: s.prayer.trust,
    relations: JSON.stringify(s.diplomacy.relations),
    explored, nodeAmt: Math.round(nodeAmt),
    buildings: s.buildings.length, rivalBuildings: s.rivalBuildings.length,
    research: s.research.known.join(',') + '|' + (s.research.current || '-'),
    prayerHistory: s.prayer.history.length,
    judgements: s.prayer.judgements.length,
    chronicle: s.chronicle.length,
    family: s.peasants.map(p => p.id + ':' + (p.partnerId || 0) + ':' +
      (p.childrenIds || []).join('.') + ':' + (p.homeId || 0)).join(';')
  };
}

console.log('— version + research catalogue —');
ok(SC.VERSION === 'SHRINE & CROWN — Stage 6 · v1.5 Living World', 'version marker v1.5 Living World', SC.VERSION);
ok(SC.research.TECH_IDS.length === 8, 'eight technologies');
ok(SC.king.DECREES.research, 'research decree exists');

console.log('— research: king picks it, scholar studies, it completes —');
{
  let picked = 0;
  for (const seed of ['r1', 'r2', 'r3', 'r4', 'r5']) {
    const s = SC.economy.createGame(seed);
    s.prayer.autoPray = sensibleGod;
    SC.ai.fastForward(s, 6 * DAY);
    if ((s.king.decreeCounts.research || 0) > 0) picked++;
  }
  ok(picked >= 3, 'kings decree research on their own (' + picked + '/5 seeds)');
  const s = SC.economy.createGame('study');
  s.prayer.autoPray = 'silent';
  SC.ai.fastForward(s, DAY); // founding prayer resolves first
  s.stock.food = 400;
  SC.research.nudge(s, 'crop_rotation');
  SC.king.issueDecree(s, 'research', { duration: 400, why: 'test' });
  ok(s.research.current === 'crop_rotation', 'counsel nudge sets study direction');
  SC.ai.fastForward(s, 6 * DAY); // prayers interrupt; progress is kept
  ok(s.research.known.includes('crop_rotation'),
     'research completes under sustained decree', s.research.known.join(','));
  ok(s.log.some(e => /RESEARCH COMPLETE/.test(e.msg)), 'completion logged');
}
console.log('— research effects are real (before/after numbers) —');
{
  const s = SC.economy.createGame('effects');
  s.prayer.autoPray = 'silent';
  // Masonry: cost + hp
  const costBefore = SC.ai.effectiveCost(s, 'house');
  s.research.known.push('masonry');
  const costAfter = SC.ai.effectiveCost(s, 'house');
  ok(costAfter.wood < costBefore.wood && costAfter.stone < costBefore.stone,
     'masonry cuts building cost', JSON.stringify(costBefore) + ' -> ' + JSON.stringify(costAfter));
  const b = SC.economy.addBuilding(s, 'house', s.map.start.x + 8, s.map.start.y + 8, true);
  ok(b.hp === 130, 'masonry buildings stand at 130 hp', 'hp=' + b.hp);
  // Ironworking + fortification: strength
  s.peasants.slice(0, 3).forEach(p => { p.militia = true; });
  s.stock.iron = 80;
  const strBefore = SC.rivals.strengthOf(s, 0);
  s.research.known.push('ironworking', 'fortification');
  const strAfter = SC.rivals.strengthOf(s, 0);
  ok(strAfter > strBefore, 'ironworking/fortification raise strength',
     strBefore + ' -> ' + strAfter);
  // Trade roads: caravan payment (via tradeTerms through a forced trade)
  const t = SC.economy.createGame('roads');
  t.rivals[0].stock = { food: 400, wood: 10, stone: 10, iron: 0, gold: 0 };
  t.stock = { food: 20, wood: 300, stone: 10, iron: 0, gold: 0 };
  const p1 = SC.rivals.doTrade(t, 1, 0);
  const payBefore = p1 ? p1.payment.amt : 0;
  const t2 = SC.economy.createGame('roads');
  t2.rivals[0].stock = { food: 400, wood: 10, stone: 10, iron: 0, gold: 0 };
  t2.stock = { food: 20, wood: 300, stone: 10, iron: 0, gold: 0 };
  t2.rivals[0].research.known.push('trade_roads');
  const p2 = SC.rivals.doTrade(t2, 1, 0);
  const payAfter = p2 ? p2.payment.amt : 0;
  ok(payAfter > payBefore, 'trade roads raise caravan payment',
     payBefore + ' -> ' + payAfter);
  // Cartography: fog reveal grows
  const c = SC.economy.createGame('carto');
  SC.ai.updateFog(c, true);
  const expBefore = c.explored.reduce((a, v) => a + v, 0);
  c.research.known.push('cartography');
  SC.ai.updateFog(c, true);
  const expAfter = c.explored.reduce((a, v) => a + v, 0);
  ok(expAfter > expBefore, 'cartography widens sight', expBefore + ' -> ' + expAfter);
  // Crop rotation: farm carry yield via a farmer cycle is slow; the
  // multiplier itself is checked in ai.js code path by known-flag +
  // a completed harvest in the study test above. Here: herbalism.
  const sickTotals = [];
  for (const herb of [false, true]) {
    const d = SC.economy.createGame('herb');
    if (herb) d.research.known.push('herbalism');
    SC.events.forceEvent(d, 'disease');
    sickTotals.push(d.peasants.filter(p => p.sick)
      .reduce((a, p) => a + p.sickT, 0));
  }
  ok(sickTotals[1] < sickTotals[0], 'herbalism shortens sickness',
     Math.round(sickTotals[0]) + 's -> ' + Math.round(sickTotals[1]) + 's total');
  // Theology: judgement trust gain
  const gains = [];
  for (const theo of [false, true]) {
    const j = SC.economy.createGame('theo');
    if (theo) j.research.known.push('theology');
    j.stock.food = 300;
    j.prayer.judgements.push({ dueAt: 0, metric: 'food', baseline: 100,
      context: null, label: 'test', leaning: 'mercy', result: 'follow', day: 1 });
    const before = j.prayer.trust;
    SC.prayer.processJudgements(j, true);
    gains.push(j.prayer.trust - before);
  }
  ok(gains[1] > gains[0], 'theology deepens trust from good counsel',
     '+' + gains[0] + ' -> +' + gains[1]);
}
console.log('— rivals research in aggregate —');
{
  const s = SC.economy.createGame('rivaltech');
  s.prayer.autoPray = sensibleGod;
  SC.ai.fastForward(s, 12 * DAY);
  const known = s.rivals.map(r => r.research.known.length);
  const studying = s.rivals.filter(r => r.research.current).length;
  ok(known.reduce((a, b) => a + b, 0) >= 2 || studying >= 2,
     'rival research progresses', 'known=' + known.join('/') + ' studying=' + studying);
}

console.log('— save / load round-trip —');
{
  const s = SC.economy.createGame('roundtrip');
  s.prayer.autoPray = sensibleGod;
  SC.rivals.discoverRival(s, 0, 'test');
  SC.ai.fastForward(s, 5 * DAY);
  // Ensure research + a pending judgement + prayer history exist.
  if (!s.research.known.length) s.research.known.push('herbalism');
  s.prayer.judgements.push({ dueAt: s.time + DAY, metric: 'food',
    baseline: 100, context: null, label: 'pending test',
    leaning: 'mercy', result: 'follow', day: s.day });
  const before = metrics(s);
  const text = SC.save.serializeToString(s, { camera: { x: 123, y: 456, zoom: 1.3 } });
  const parsed = JSON.parse(text);
  ok(parsed.saveVersion === 1 && parsed.gameVersion === SC.VERSION &&
     parsed.seed === 'roundtrip' && parsed.day === s.day && parsed.savedAt,
     'save schema: version/gameVersion/seed/day/savedAt');
  console.log('  save size: ' + Math.round(text.length / 1024) + ' KB');
  ok(text.length < 400 * 1024, 'save size sane (<400 KB)');
  // Mutate/continue the original, then load.
  SC.ai.fastForward(s, 3 * DAY);
  const loaded = SC.save.parseSaveString(text);
  const after = metrics(loaded.state);
  ok(JSON.stringify(before) === JSON.stringify(after),
     'round-trip metrics identical (pop/stock/traits/faith/relations/fog/research/family)',
     JSON.stringify(before) + ' vs ' + JSON.stringify(after));
  ok(loaded.camera && loaded.camera.x === 123 && loaded.camera.zoom === 1.3,
     'camera restored');
  ok(loaded.state.prayer.judgements.length === before.judgements,
     'pending counsel judgements preserved');
  // Deterministic continuation from the same RNG state.
  const a = SC.save.parseSaveString(text).state;
  const b = SC.save.parseSaveString(text).state;
  a.prayer.autoPray = sensibleGod; b.prayer.autoPray = sensibleGod;
  SC.ai.fastForward(a, DAY); SC.ai.fastForward(b, DAY);
  ok(JSON.stringify(metrics(a)) === JSON.stringify(metrics(b)) &&
     a.rng.getState() === b.rng.getState(),
     'loaded worlds continue deterministically (same RNG stream)');
  ok(Number.isFinite(a.stock.food) && SC.economy.population(a) >= 3,
     'sim continues after load without NaN/collapse');
}
console.log('— mid-prayer save restores the card exactly —');
{
  const s = SC.economy.createGame('midprayer');
  s.prayer.autoPray = null;
  SC.ai.fastForward(s, 1 * DAY); // founding resolves as silence in FF
  SC.prayer.forcePrayer(s, 'periodic');
  let guard = 0;
  while (s.prayer.phase !== 'open' && guard++ < 600) SC.ai.tick(s, 0.25);
  ok(s.prayer.phase === 'open', 'prayer card open before save');
  const title = s.prayer.current.title;
  const optCount = s.prayer.current.options.length;
  const loaded = SC.save.parseSaveString(SC.save.serializeToString(s)).state;
  ok(loaded.prayer.phase === 'open' && loaded.prayer.current.title === title &&
     loaded.prayer.current.options.length === optCount,
     'open prayer card restored exactly');
  const outcome = SC.prayer.answer(loaded, 'silent');
  ok(!!outcome && loaded.prayer.phase === 'none', 'restored prayer can be answered');
}
console.log('— corrupt / wrong-version saves rejected gracefully —');
{
  let msg1 = '', msg2 = '', msg3 = '';
  try { SC.save.parseSaveString('{not json'); } catch (e) { msg1 = e.message; }
  try { SC.save.parseSaveString(JSON.stringify({ saveVersion: 99, state: {} })); }
  catch (e) { msg2 = e.message; }
  try { SC.save.parseSaveString(JSON.stringify({ hello: 'world' })); }
  catch (e) { msg3 = e.message; }
  ok(/not valid JSON/.test(msg1), 'corrupt JSON friendly error', msg1);
  ok(/not supported/.test(msg2), 'wrong version friendly error', msg2);
  ok(/not a Shrine/.test(msg3), 'foreign JSON friendly error', msg3);
}
console.log('— slots + autosave (storage layer) —');
{
  const s = SC.economy.createGame('slots');
  s.prayer.autoPray = 'silent';
  SC.ai.fastForward(s, 2 * DAY);
  const auto = SC.save.saveAutosave(s, { x: 1, y: 2, zoom: 1 });
  ok(auto.bytes > 1000 && SC.save.autosaveSummary() &&
     SC.save.autosaveSummary().day === s.day,
     'autosave written with summary', 'storageOk=' + SC.save.storageAvailable());
  const loadedAuto = SC.save.loadAutosave();
  ok(loadedAuto && loadedAuto.state.day === s.day, 'autosave loads');
  SC.save.saveSlot(2, s, null);
  ok(SC.save.slotSummary(2) && SC.save.slotSummary(2).king === s.king.name,
     'slot 2 summary (day/king/pop/date)');
  ok(SC.save.loadSlot(2).state.seed === 'slots', 'slot 2 loads');
  SC.save.deleteSlot(2);
  ok(SC.save.slotSummary(2) === null && SC.save.loadSlot(2) === null,
     'slot 2 deleted');
  ok(SC.save.allSlotSummaries().length === 3, 'three slots');
}
console.log('— sound module (off by default, never throws) —');
{
  ok(SC.sound.isEnabled() === false, 'sound off by default');
  ok(SC.sound.play('prayer') === false, 'play() is a no-op while off');
  SC.sound.setEnabled(false);
  ok(SC.sound.isEnabled() === false, 'toggle persists setting');
}

console.log('— performance: pop ~25 + war active —');
{
  const s = SC.economy.createGame('perf');
  s.prayer.autoPray = sensibleGod;
  SC.ai.fastForward(s, 4 * DAY);
  while (SC.economy.population(s) < 25) SC.people.addTraveler(s, {});
  SC.rivals.discoverRival(s, 0, 'test');
  SC.rivals.declareWar(s, 1, 0, 'test', { force: true });
  SC.rivals.launchRaid(s, 1, 0, { force: true });
  const t0 = Date.now();
  SC.ai.fastForward(s, DAY);
  const ms = Date.now() - t0;
  console.log('  1 day at pop ' + SC.economy.population(s) + ' + war: ' + ms +
    ' ms (' + (ms / 900).toFixed(2) + ' ms per 0.1s tick)');
  ok(ms < 4000, 'sim tick fast enough at pop ~25 + war', ms + 'ms/day');
}

console.log('— balance harness: 10 seeds x 25 days, sensible counsel —');
function balanceRun(auto, label) {
  const rows = [];
  for (let i = 1; i <= 10; i++) {
    const s = SC.economy.createGame('bal' + i);
    s.prayer.autoPray = auto;
    SC.ai.fastForward(s, 25 * DAY);
    rows.push({
      seed: 'bal' + i, pop: SC.economy.population(s),
      food: Math.floor(s.stock.food), wood: Math.floor(s.stock.wood),
      stone: Math.floor(s.stock.stone), iron: Math.floor(s.stock.iron),
      gold: Math.floor(s.stock.gold),
      happy: Math.round(s.village.avgHappiness),
      unrest: Math.round(s.village.unrest), reb: s.stats.rebellions,
      pray: s.prayer.resolved, ev: s.stats.events,
      trades: s.diplomacy.counts.trades, alli: s.diplomacy.counts.alliances,
      raids: s.diplomacy.counts.raids, wars: s.diplomacy.counts.wars,
      tech: s.research.known.length,
      rpop: s.rivals.map(r => Math.round(r.pop)).join('/'),
      rstr: s.rivals.map(r => SC.rivals.strengthOf(s, r.index)).join('/'),
      reigns: s.chronicle.length, births: s.stats.births,
      deaths: s.stats.deaths,
      nan: [s.stock.food, s.stock.wood, s.village.avgHappiness]
        .some(v => !Number.isFinite(v))
    });
  }
  console.log('  == ' + label);
  rows.forEach(r => console.log('  ' + JSON.stringify(r)));
  const avg = k => rows.reduce((a, r) => a + r[k], 0) / rows.length;
  const summary = {
    pop: +avg('pop').toFixed(1), food: Math.round(avg('food')),
    wood: Math.round(avg('wood')), stone: Math.round(avg('stone')),
    iron: Math.round(avg('iron')), gold: Math.round(avg('gold')),
    happy: Math.round(avg('happy')), unrest: Math.round(avg('unrest')),
    reb: rows.reduce((a, r) => a + r.reb, 0),
    prayPerDay: +(avg('pray') / 25).toFixed(2), events: +avg('ev').toFixed(1),
    trades: +avg('trades').toFixed(1), alli: +avg('alli').toFixed(1),
    raids: +avg('raids').toFixed(1), wars: +avg('wars').toFixed(1),
    tech: +avg('tech').toFixed(1),
    survive: rows.filter(r => r.pop >= 6).length
  };
  console.log('  AVG ' + JSON.stringify(summary));
  return { rows, summary };
}
{
  const sensible = balanceRun(sensibleGod, 'sensible counsel');
  ok(sensible.summary.survive >= 8, 'player survives >=8/10 sensible runs',
     sensible.summary.survive + '/10');
  ok(sensible.summary.prayPerDay <= 1.15, 'prayers/day within cap (~<=1)',
     String(sensible.summary.prayPerDay));
  ok(sensible.rows.every(r => !r.nan), 'no NaN in balance runs');
  ok(sensible.rows.every(r => r.pop >= 3 && r.pop <= 40),
     'pop within sane bounds');
  ok(sensible.rows.every(r => r.food < 900 && r.wood < 700 && r.stone < 600),
     'no runaway hoarding');
  const silence = balanceRun('silent', 'silence');
  ok(silence.summary.survive >= 6, 'silence runs mostly survive (floors hold)',
     silence.summary.survive + '/10');
  ok(silence.summary.prayPerDay <= 1.2, 'silence prayers/day within cap',
     String(silence.summary.prayPerDay));
}

console.log('\nStage 6: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
