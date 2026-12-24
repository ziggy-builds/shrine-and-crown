/* v1.5 Living World balance: 10 seeds x 25 days x 3 counsel
   styles (sensible / silence / cruel king + silence), vs v1.4
   reference (pop 11.8, happiness 88, unrest ~0 sensible, silence
   rebellions ~7 total, prayers 1.00/day, survival 10/10). */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
for (const m of ['config.js', 'rng.js', 'mapgen.js', 'king.js',
                 'research.js', 'people.js', 'prayer.js', 'events.js',
                 'rivals.js', 'walls.js', 'living.js', 'economy.js',
                 'ai.js', 'save.js', 'render.js'])
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', m), 'utf8'),
                      { filename: m });
const DAY = SC.CFG.DAY_SECONDS;
const N = 10;

function run(style) {
  const agg = { pop: 0, happy: 0, unrest: 0, unrestPeak: 0, prayers: 0,
    food: 0, survived: 0, rebellions: 0, minor: 0, major: 0, mega: 0,
    quarry: 0, mine: 0, stables: 0, dock: 0, hunted: 0, fished: 0,
    trades: 0, wagonRaids: 0, stone: 0, iron: 0, gold: 0, ms: 0 };
  for (let i = 0; i < N; i++) {
    const s = SC.economy.createGame('balance-' + i);
    if (style === 'sensible') {
      s.prayer.autoPray = function (pr) {
        const pref = ['mercy', 'defence', 'wealth', 'growth',
                      'devotion', 'exploration', 'war'];
        for (const lean of pref) {
          const o = pr.options.filter(x => x.leaning === lean)[0];
          if (o) return o.index;
        }
        return 0;
      };
    } else {
      s.prayer.autoPray = 'silent';
    }
    if (style === 'cruel') {
      SC.king.setTraits(s, ['cruel', 'greedy', 'warlike', 'stubborn']);
    }
    let peak = 0;
    const t0 = Date.now();
    for (let d = 0; d < 25; d++) {
      SC.ai.fastForward(s, DAY);
      peak = Math.max(peak, s.village ? s.village.unrest : 0);
    }
    agg.ms += Date.now() - t0;
    const pop = SC.economy.population(s);
    agg.pop += pop;
    agg.happy += s.village.avgHappiness;
    agg.unrest += s.village.unrest;
    agg.unrestPeak += peak;
    agg.prayers += s.prayer.resolved / 25;
    agg.food += s.stock.food;
    agg.survived += pop >= 4 ? 1 : 0;
    agg.rebellions += s.stats.rebellions || 0;
    const es = s.eventStats || {};
    agg.minor += es.minor || 0; agg.major += es.major || 0;
    agg.mega += es.mega || 0;
    agg.quarry += SC.buildings.count(s, 0, 'quarry', true) > 0 ? 1 : 0;
    agg.mine += SC.buildings.count(s, 0, 'mine', true) > 0 ? 1 : 0;
    agg.stables += SC.buildings.count(s, 0, 'stables', true) > 0 ? 1 : 0;
    agg.dock += SC.buildings.count(s, 0, 'dock', true) > 0 ? 1 : 0;
    agg.hunted += s.stats.hunted || 0;
    agg.fished += s.stats.fished || 0;
    agg.trades += s.stats.trades || 0;
    agg.wagonRaids += s.stats.wagonRaids || 0;
    agg.stone += s.stock.stone; agg.iron += s.stock.iron;
    agg.gold += s.stock.gold;
    console.log(style + ' seed ' + i + ' pop=' + pop +
      ' happy=' + Math.round(s.village.avgHappiness) +
      ' unrest=' + Math.round(s.village.unrest) +
      ' peak=' + Math.round(peak) +
      ' food=' + Math.floor(s.stock.food) +
      ' ev=' + (es.minor || 0) + '/' + (es.major || 0) + '/' +
      (es.mega || 0));
  }
  console.log('AVG ' + style +
    ' pop=' + (agg.pop / N).toFixed(1) +
    ' happy=' + (agg.happy / N).toFixed(0) +
    ' unrest=' + (agg.unrest / N).toFixed(0) +
    ' peak=' + (agg.unrestPeak / N).toFixed(0) +
    ' prayers/day=' + (agg.prayers / N).toFixed(2) +
    ' food=' + Math.round(agg.food / N) +
    ' survived=' + agg.survived + '/' + N +
    ' rebellions=' + agg.rebellions +
    ' events minor/major/mega per25d=' +
    (agg.minor / N).toFixed(1) + '/' + (agg.major / N).toFixed(1) +
    '/' + (agg.mega / N).toFixed(1) +
    ' quarry=' + agg.quarry + '/' + N + ' mine=' + agg.mine + '/' + N +
    ' stables=' + agg.stables + '/' + N + ' dock=' + agg.dock + '/' + N +
    ' hunted=' + Math.round(agg.hunted / N) +
    ' fished=' + Math.round(agg.fished / N) +
    ' trades=' + agg.trades + ' wagonRaids=' + agg.wagonRaids +
    ' stone=' + Math.round(agg.stone / N) +
    ' iron=' + Math.round(agg.iron / N) +
    ' gold=' + Math.round(agg.gold / N) +
    ' simMs/seed=' + Math.round(agg.ms / N));
  return agg;
}
const only = process.argv[2];
['sensible', 'silence', 'cruel'].forEach(function (st) {
  if (!only || only === st) run(st);
});
console.log('v1.4 reference: pop 11.8 happy 88 unrest ~0 sensible, ' +
            'silence rebellions ~7, prayers 1.00/day, survived 10/10');
