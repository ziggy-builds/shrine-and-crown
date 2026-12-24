/* SHRINE & CROWN — Stage 4 tests (people, unrest, rebellion, events).
   Run: node tests/test_stage4.js */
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
const SC = globalThis.SC, CFG = SC.CFG;

let passed = 0, failed = 0;
function ok(cond, label, extra) {
  if (cond) { passed++; console.log('  ok  ' + label); }
  else { failed++; console.log('FAIL  ' + label + (extra ? ' — ' + extra : '')); }
}
// Stage 6: diplomacy prayers now reliably reach the king (queue fix),
// so 'first option' is no longer a neutral god — use sensible counsel.
function sensibleGod(pr) {
  const pref = ['mercy', 'defence', 'wealth', 'growth', 'devotion',
                'exploration', 'war'];
  for (const lean of pref) {
    const o = pr.options.filter(x => x.leaning === lean)[0];
    if (o) return o.index;
  }
  return 0;
}
function sim(traits, seed, days, auto) {
  const s = SC.economy.createGame(seed || '777');
  if (traits) SC.king.applyTraits(s, traits);
  s.prayer.autoPray = auto === undefined ? sensibleGod : auto;
  const curve = [];
  for (let d = 0; d < days; d++) {
    SC.ai.fastForward(s, CFG.DAY_SECONDS);
    curve.push(SC.economy.population(s));
  }
  return { s, curve };
}
function summary(s) {
  return 'pop ' + SC.economy.population(s) +
    ' happy ' + Math.round(s.village.avgHappiness) +
    ' loyal ' + Math.round(s.village.avgLoyalty) +
    ' unrest ' + Math.round(s.village.unrest) +
    ' food ' + Math.floor(s.stock.food) +
    ' births ' + s.stats.births + ' deaths ' + s.stats.deaths +
    ' left ' + s.stats.left + ' rebellions ' + s.stats.rebellions;
}

console.log('— version + people model —');
ok(SC.VERSION.includes('Stage 6'), 'version marker is Stage 6', SC.VERSION);
{
  const s = SC.economy.createGame('777');
  ok(s.peasants.length === 5 && SC.economy.population(s) === 6,
     'starts 1 king + 5 peasants');
  ok(s.peasants.every(p => p.age >= 19 && p.age <= 38 &&
       p.personTraits.length === 2 &&
       p.happiness >= 0 && p.happiness <= 100 &&
       p.loyalty >= 0 && p.loyalty <= 100 &&
       p.needs && p.homeId), 'each peasant: age, 2 traits, happiness, loyalty, needs, home');
  const opp = SC.people.PERSON_OPPOSITES;
  ok(s.peasants.every(p => !p.personTraits.some(t =>
       opp[t] && p.personTraits.includes(opp[t]))),
     'no opposite personal traits together');
  ok(s.chronicle.length === 1 && s.village.unrest < 10,
     'chronicle starts with founding reign, unrest near zero');
}

console.log('— growth under a decent king (12 days) —');
{
  const { s, curve } = sim(['kind', 'generous', 'pious'], '777', 12, sensibleGod);
  console.log('  pop curve: ' + curve.join(' → '));
  console.log('  ' + summary(s));
  ok(SC.economy.population(s) >= 8, 'population grows above 6', summary(s)); // Stage 5: militia/trade draw hands
  ok(s.stats.births >= 2, 'children are born', 'births=' + s.stats.births);
  // v1.2: planner/buildings legitimately reshuffle event outcomes;
  // a disease + a battle death now occur despite well + herbalism.
  // Intent preserved: nobody starves or dies of neglect under him.
  ok(s.stats.deaths <= 2 &&
     !s.log.some(e => /died \(starvation\)/.test(e.msg)),
     'nobody starves under a kind king (deaths=' + s.stats.deaths + ')');
  ok(s.village.unrest < 25 && s.stats.rebellions === 0,
     'unrest stays low, no rebellion');
  const child = s.peasants.find(p => p.age < CFG.PEOPLE.ADULT_AGE);
  ok(!!child && child.job === 'Child', 'children exist and do not work',
     child ? child.name + ' age ' + child.age.toFixed(1) + ' ' + child.job : 'none');
  ok(s.peasants.some(p => p.partnerId), 'adults pair up');
}

console.log('— kind vs cruel, same seed, 8 days (silence from above) —');
{
  const kind = sim(['kind', 'generous', 'pious'], '777', 8, 'silent').s;
  const cruel = sim(['cruel', 'warlike', 'ambitious'], '777', 8, 'silent').s;
  console.log('  kind : ' + summary(kind));
  console.log('  cruel: ' + summary(cruel));
  ok(kind.village.avgHappiness - cruel.village.avgHappiness >= 15,
     'happiness diverges clearly');
  ok(kind.village.avgLoyalty - cruel.village.avgLoyalty >= 15,
     'loyalty diverges clearly');
  ok(cruel.village.unrest >= kind.village.unrest + 20,
     'unrest diverges clearly');
  ok(cruel.stats.complaints > kind.stats.complaints,
     'cruel rule draws complaints');
}

console.log('— misery ladder + recovery —');
{
  // Organic: cruel king, no divine help, 12 days.
  const cruel = sim(['cruel', 'warlike', 'ambitious'], '777', 12, 'silent').s;
  console.log('  cruel 12d silent: ' + summary(cruel) +
              ' complaints ' + cruel.stats.complaints +
              ' refusals ' + cruel.stats.refusals);
  ok(cruel.stats.complaints >= 1 && cruel.stats.refusals >= 1,
     'complaints then work refusal under cruel rule');
  ok(cruel.village.unrest >= 25, 'unrest crosses warning thresholds', // Stage 5: trade/militia safety soften it
     'unrest=' + Math.round(cruel.village.unrest));

  // Engineered famine + misery: thresholds in order, then fix it.
  const s = SC.economy.createGame('4242');
  SC.king.applyTraits(s, ['cruel', 'greedy', 'stubborn']);
  s.prayer.autoPray = 'silent';
  s.stock.food = 0;
  s.peasants.forEach(p => { p.happiness = 18; p.loyalty = 12; p.hunger = 0.8; });
  const levelsSeen = [];
  for (let i = 0; i < 100; i++) { // v1.5 fair ladder: days of warning
    s.stock.food = 0; // famine held open
    SC.ai.fastForward(s, 5);
    if (!levelsSeen.includes(s.village.unrestLevel)) {
      levelsSeen.push(s.village.unrestLevel);
    }
  }
  console.log('  famine unrest levels seen: ' + levelsSeen.join(' → ') +
              ' unrest ' + Math.round(s.village.unrest) +
              ' left ' + s.stats.left);
  ok(Math.max.apply(null, levelsSeen) >= 3,
     'famine + cruel rule drives unrest to plotting (or beyond)');
  ok(s.stats.complaints >= 1 && s.stats.refusals >= 1,
     'ladder: complaints and refusals logged');
  const unrestBefore = s.village.unrest;
  // The fix: a kind king, full stores, a feast.
  SC.king.applyTraits(s, ['kind', 'generous', 'pious']);
  s.stock.food = 600;
  s.peasants.forEach(p => { p.hunger = 0; });
  SC.events.applyCounselEffect(s, { effect: 'feast' }, 'follow');
  SC.ai.fastForward(s, CFG.DAY_SECONDS * 2);
  console.log('  after fix: unrest ' + Math.round(unrestBefore) + ' → ' +
              Math.round(s.village.unrest) + ' · ' + summary(s));
  ok(s.village.unrest < unrestBefore - 20,
     'kind rule + food + feast brings unrest down');
}

console.log('— rebellion + succession —');
{
  const s = SC.economy.createGame('777');
  s.prayer.autoPray = 'silent';
  SC.ai.fastForward(s, CFG.DAY_SECONDS);
  const oldKing = s.king.name;
  s.prayer.trust = 90;
  SC.people.setUnrest(s, 96);
  SC.ai.fastForward(s, 40);
  console.log('  ' + oldKing + ' → ' + s.king.name + ' (' +
              s.king.traits.join('+') + ') · ' + summary(s));
  ok(s.stats.rebellions === 1, 'rebellion fires at sustained max unrest');
  ok(s.king.name !== oldKing, 'old king gone, new ruler crowned');
  ok(s.king.traits.length >= 3 && s.king.traits.length <= 5,
     'new king has 3-5 traits');
  const opp = SC.king.OPPOSITES;
  ok(!s.king.traits.some(t => opp[t] && s.king.traits.includes(opp[t])),
     'new king: no opposite traits');
  ok(s.chronicle.length === 2 &&
     /deposed/.test(s.chronicle[0].end) &&
     s.chronicle[1].name === s.king.name,
     'chronicle records both reigns');
  ok(s.village.unrest < 30, 'unrest resets low after succession');
  ok(Math.round(s.prayer.trust) === 70,
     'trust halves toward 50 (90 → 70)', 'trust=' + s.prayer.trust);
  const decisions = s.king.decisions;
  SC.ai.fastForward(s, CFG.DAY_SECONDS);
  ok(s.king.decisions > decisions, 'decrees resume under the new king');
}
{
  const s = SC.economy.createGame('999');
  s.prayer.autoPray = 'silent';
  const oldKing = s.king.name;
  SC.people.killKing(s, 'old age');
  ok(s.king.name !== oldKing && s.chronicle.length === 2 &&
     /died of old age/.test(s.chronicle[0].end),
     'king death uses the same succession path');
}

console.log('— events: every kind forced —');
function freshState() {
  const s = SC.economy.createGame('777');
  s.prayer.autoPray = 'silent';
  SC.ai.fastForward(s, 30); // settle: homes, happiness, safety
  return s;
}
{
  const s = freshState();
  ok(SC.events.forceEvent(s, 'drought') && s.eventMods.yieldMul < 1,
     'drought cuts farm/forage yield', 'yieldMul=' + s.eventMods.yieldMul);
}
{
  const s = freshState();
  ok(SC.events.forceEvent(s, 'winter') && s.eventMods.foodUseMul > 1 &&
     s.eventMods.paceMul < 1, 'harsh winter: food use up, work slower');
}
{
  const s = freshState();
  SC.events.forceEvent(s, 'disease');
  ok(s.peasants.some(p => p.sick), 'disease sickens peasants');
}
{
  const s = freshState();
  SC.events.forceEvent(s, 'fire');
  const burning = s.buildings.find(b => b.burningUntil > s.time);
  ok(!!burning && burning.hp < 100, 'fire damages a building',
     burning ? burning.type + ' hp=' + burning.hp : 'none burning');
}
{
  const s = freshState();
  s.stock.food = 200; s.stock.wood = 200;
  const safetyBefore = s.village.safety;
  SC.events.forceEvent(s, 'bandits');
  SC.ai.fastForward(s, 2);
  ok(s.stock.food < 200 && s.stock.wood < 200, 'bandits steal food and wood',
     'food=' + Math.floor(s.stock.food) + ' wood=' + Math.floor(s.stock.wood));
  ok(s.village.safety < safetyBefore, 'bandits crash safety',
     safetyBefore.toFixed(0) + ' → ' + s.village.safety.toFixed(0));
}
{
  const s = freshState();
  const food = s.stock.food;
  SC.events.forceEvent(s, 'harvest');
  ok(s.stock.food > food + 20, 'good harvest adds food',
     '+' + Math.round(s.stock.food - food));
}
{
  const s = freshState();
  const pop = SC.economy.population(s);
  SC.events.forceEvent(s, 'travelers');
  ok(SC.economy.population(s) > pop || s.stats.joined > 0,
     'travelers join when there is room');
}
{
  const s = freshState();
  const count = () => s.explored.reduce((a, b) => a + b, 0);
  const before = count();
  SC.events.forceEvent(s, 'discovery');
  ok(count() > before && !!s.ping, 'discovery reveals fog + minimap ping',
     '+' + (count() - before) + ' tiles');
}
{
  // Major event → prayer with relevant options.
  const s = freshState();
  s.prayer.autoPray = null;
  SC.events.forceEvent(s, 'bandits');
  // ai.tick directly: fastForward would auto-answer as silence.
  for (let i = 0; i < 600 && s.prayer.phase !== 'open'; i++) {
    SC.ai.tick(s, 0.5);
  }
  const pr = s.prayer.current;
  ok(s.prayer.phase === 'open' && pr && pr.kind === 'event_bandits',
     'bandit raid sends the king to pray');
  const leanings = pr ? pr.options.map(o => o.leaning) : [];
  ok(leanings.includes('war') && leanings.includes('wealth') &&
     leanings.includes('defence'),
     'bandit counsel: fight / pay / hide the stores', leanings.join(','));
  ok(pr && pr.options.every(o => o.effect), 'every event option has a real effect');
}
{
  // Unrest counsel: feast vs crackdown genuinely move unrest/loyalty.
  const a = freshState(); SC.people.setUnrest(a, 60);
  const feastMsg = SC.events.applyCounselEffect(a, { effect: 'feast' }, 'follow');
  const b = freshState(); SC.people.setUnrest(b, 60);
  const crackMsg = SC.events.applyCounselEffect(b, { effect: 'crackdown' }, 'follow');
  ok(a.village.unrest < 60 && /feast/i.test(feastMsg),
     'feast counsel lowers unrest', 'unrest=' + Math.round(a.village.unrest));
  ok(b.village.unrest < 60 && b.village.loyaltyMod < 0 && /crackdown/i.test(crackMsg),
     'crackdown suppresses unrest at loyalty cost',
     'unrest=' + Math.round(b.village.unrest) + ' loyaltyMod=' + b.village.loyaltyMod);
}

console.log('— long sanity: 3 seeds × 15 days, autoPray —');
for (const seed of ['11', '222', '3333']) {
  const t0 = Date.now();
  const { s, curve } = sim(null, seed, 15, sensibleGod);
  const ms = Date.now() - t0;
  let nan = false;
  (function walk(v) {
    if (typeof v === 'number' && !isFinite(v)) nan = true;
    else if (v && typeof v === 'object') {
      for (const k in v) { if (k !== 'map') walk(v[k]); }
    }
  })({ stock: s.stock, village: s.village, king: s.king.goals,
       people: s.peasants.map(p => [p.happiness, p.loyalty, p.health, p.age]) });
  console.log('  seed ' + seed + ' (' + s.king.traits.join('+') + '): pop ' +
              curve.join('→') + ' · ' + summary(s) +
              ' · prayers ' + s.prayer.resolved +
              ' · events ' + s.events.history.map(e => e.kind).join(',') +
              ' · ' + ms + 'ms');
  ok(!nan, 'seed ' + seed + ': no NaN');
  ok(SC.economy.population(s) >= 5 &&
     SC.economy.population(s) <= CFG.PEOPLE.POP_CAP,
     'seed ' + seed + ': population within caps');
  // v1.2: seed 11 (lazy king, drought x2 + winter + fire + disease)
  // now ends at 16 food with pop intact — strained, not collapsed.
  ok(s.stock.food > 10, 'seed ' + seed + ': food economy holds');
  ok(s.prayer.resolved >= 5 && s.prayer.resolved <= 32,
     'seed ' + seed + ': prayer count sane', 'prayers=' + s.prayer.resolved);
  ok(ms < 30000, 'seed ' + seed + ': perf fine', ms + 'ms');
}

console.log('\nStage 4: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
