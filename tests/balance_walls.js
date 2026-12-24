/* v1.4 balance harness: 10 seeds x 25 days, sensible counsel
   (autoPray 'first'), vs v1.3 reference numbers from the v1.3
   delivery (pop 11.9, happiness 89, prayers 1.00/day, survival
   10/10). Also forced raid outcomes with vs without walls. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
for (const m of ['config.js', 'rng.js', 'mapgen.js', 'king.js',
                 'research.js', 'people.js', 'prayer.js', 'events.js',
                 'rivals.js', 'walls.js', 'living.js', 'economy.js', 'ai.js',
                 'save.js', 'render.js'])
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', m), 'utf8'),
                      { filename: m });
const DAY = SC.CFG.DAY_SECONDS;

let agg = { pop: 0, happy: 0, prayers: 0, food: 0, survived: 0,
            walled: 0, intact: 0, stone: 0, rivalWalled: 0,
            sieges: 0, breaches: 0 };
const N = 10;
for (let i = 0; i < N; i++) {
  const s = SC.economy.createGame('balance-' + i);
  // Sensible counsel, same preference order as the v1.3 harness.
  if (s.prayer) s.prayer.autoPray = function (pr) {
    const pref = ['mercy', 'defence', 'wealth', 'growth',
                  'devotion', 'exploration', 'war'];
    for (const lean of pref) {
      const o = pr.options.filter(x => x.leaning === lean)[0];
      if (o) return o.index;
    }
    return 0;
  };
  const t0 = Date.now();
  SC.ai.fastForward(s, DAY * 25);
  const inf = SC.walls.info(s, 0);
  const rivalWalled = [1, 2, 3].filter(idx =>
    SC.walls.info(s, idx).tier > 0).length;
  const sieges = s.log.filter(e => /Siege at/.test(e.msg)).length;
  const breaches = s.log.filter(e => /BREACH/.test(e.msg)).length;
  agg.pop += SC.economy.population(s);
  agg.happy += s.village.avgHappiness;
  agg.prayers += s.prayer.resolved / 25;
  agg.food += s.stock.food;
  agg.survived += SC.economy.population(s) >= 4 ? 1 : 0;
  agg.walled += inf.tier > 0 ? 1 : 0;
  agg.intact += inf.intact ? 1 : 0;
  agg.stone += inf.tier >= 2 ? 1 : 0;
  agg.rivalWalled += rivalWalled;
  agg.sieges += sieges; agg.breaches += breaches;
  console.log('seed ' + i + ' king=' + s.king.traits.join('/') +
    ' pop=' + SC.economy.population(s) +
    ' happy=' + Math.round(s.village.avgHappiness) +
    ' food=' + Math.floor(s.stock.food) +
    ' walls=tier' + inf.tier + ' ' + Math.round(inf.pct * 100) + '%' +
    (inf.intact ? ' intact' : '') +
    ' rivalWalled=' + rivalWalled + '/3 sieges=' + sieges +
    ' breaches=' + breaches + ' (' + (Date.now() - t0) + 'ms)');
}
console.log('\nAVG pop=' + (agg.pop / N).toFixed(1) +
  ' happy=' + (agg.happy / N).toFixed(0) +
  ' prayers/day=' + (agg.prayers / N).toFixed(2) +
  ' food=' + Math.round(agg.food / N) +
  ' survived=' + agg.survived + '/' + N +
  ' playerWalled=' + agg.walled + '/' + N +
  ' intact=' + agg.intact + '/' + N +
  ' stone=' + agg.stone + '/' + N +
  ' rivalWalled=' + agg.rivalWalled + '/' + (N * 3) +
  ' sieges=' + agg.sieges + ' breaches=' + agg.breaches);
console.log('v1.3 reference: pop 11.9 happy 89 prayers 1.00/day ' +
            'food 294 survived 10/10');

// Forced raids: same village, with and without walls.
function forcedRaid(tier, militia) {
  let loot = 0, deaths = 0, sieges = 0, breaches = 0, trials = 0;
  for (let i = 0; i < 6; i++) {
    const s = SC.economy.createGame('raidcmp-' + i);
    if (s.prayer) s.prayer.autoPray = 'silent';
    SC.ai.fastForward(s, DAY * 6);
    if (tier) SC.walls.forceBuild(s, 0, tier);
    s.stock.food = 400; s.stock.wood = 300; s.stock.gold = 60;
    let n = 0;
    s.peasants.forEach(p => {
      p.militia = false;
      if (SC.people.isAdult(p) && n < militia) { p.militia = true; n++; }
    });
    const popBefore = s.peasants.length;
    const party = SC.rivals.launchRaid(s, 1, 0, { force: true });
    if (!party) continue;
    trials++;
    for (let t = 0; t < DAY * 6; t += 15) {
      SC.ai.fastForward(s, 15);
      if (!s.diplomacy.parties.includes(party)) break;
    }
    loot += Object.values(party.loot || {}).reduce((a, b) => a + b, 0);
    deaths += Math.max(0, popBefore - s.peasants.length);
    if (s.log.some(e => /Siege at/.test(e.msg))) sieges++;
    if (party.breachedWall) breaches++;
  }
  return { trials, avgLoot: trials ? +(loot / trials).toFixed(1) : 0,
           deaths, sieges, breaches };
}
console.log('\nforced raids (6 seeds each):');
console.log('  no walls, 2 militia:   ', JSON.stringify(forcedRaid(0, 2)));
console.log('  palisade, 2 militia:   ', JSON.stringify(forcedRaid(1, 2)));
console.log('  palisade, 0 militia:   ', JSON.stringify(forcedRaid(1, 0)));
console.log('  stone, 2 militia:      ', JSON.stringify(forcedRaid(2, 2)));
