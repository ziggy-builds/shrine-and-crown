/* v1.6 Polish balance: 10 seeds x 25 days x 3 counsel styles,
   daily stock curves (sensible), vs v1.5 reference (pop 16.5,
   unrest peak 47, rebellions 1, survival 10/10, quarry 9/10,
   iron mine 6/10, gold mine 1/10, stone d25 avg 111, iron 38,
   gold 14, food 265). */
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
    food: 0, wood: 0, stone: 0, iron: 0, gold: 0, survived: 0,
    rebellions: 0, quarry: 0, ironMine: 0, goldMine: 0, stables: 0,
    dock: 0, smithy: 0, trades: 0, ms: 0 };
  const curve = [];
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
    } else s.prayer.autoPray = 'silent';
    if (style === 'cruel')
      SC.king.setTraits(s, ['cruel', 'greedy', 'warlike', 'stubborn']);
    let peak = 0;
    const t0 = Date.now();
    for (let d = 0; d < 25; d++) {
      SC.ai.fastForward(s, DAY);
      peak = Math.max(peak, s.village ? s.village.unrest : 0);
      if (style === 'sensible') {
        curve[d] = curve[d] || { pop: 0, stone: 0, iron: 0, gold: 0,
                                 food: 0, wood: 0 };
        curve[d].pop += SC.economy.population(s);
        curve[d].stone += s.stock.stone; curve[d].iron += s.stock.iron;
        curve[d].gold += s.stock.gold; curve[d].food += s.stock.food;
        curve[d].wood += s.stock.wood;
      }
    }
    agg.ms += Date.now() - t0;
    const pop = SC.economy.population(s);
    agg.pop += pop; agg.happy += s.village.avgHappiness;
    agg.unrest += s.village.unrest; agg.unrestPeak += peak;
    agg.prayers += s.prayer.resolved / 25;
    agg.food += s.stock.food; agg.wood += s.stock.wood;
    agg.stone += s.stock.stone; agg.iron += s.stock.iron;
    agg.gold += s.stock.gold;
    agg.survived += pop >= 4 ? 1 : 0;
    agg.rebellions += s.stats.rebellions || 0;
    agg.quarry += SC.buildings.count(s, 0, 'quarry', true) > 0 ? 1 : 0;
    agg.ironMine += s.buildings.some(b => b.type === 'mine' && b.done &&
      b.deposit && b.deposit.res === 'iron') ? 1 : 0;
    agg.goldMine += s.buildings.some(b => b.type === 'mine' && b.done &&
      b.deposit && b.deposit.res === 'gold') ? 1 : 0;
    agg.stables += SC.buildings.count(s, 0, 'stables', true) > 0 ? 1 : 0;
    agg.dock += SC.buildings.count(s, 0, 'dock', true) > 0 ? 1 : 0;
    agg.smithy += SC.buildings.count(s, 0, 'smithy', true) > 0 ? 1 : 0;
    agg.trades += s.stats.trades || 0;
    console.log(style + ' seed ' + i + ' pop=' + pop +
      ' stone=' + Math.floor(s.stock.stone) +
      ' iron=' + Math.floor(s.stock.iron) +
      ' gold=' + Math.floor(s.stock.gold) +
      ' food=' + Math.floor(s.stock.food));
  }
  if (style === 'sensible') {
    console.log('curve day: pop stone iron gold food wood (avg)');
    [0, 2, 4, 6, 9, 14, 19, 24].forEach(d => {
      const c = curve[d];
      console.log(' d' + (d + 1) + ': ' +
        [c.pop, c.stone, c.iron, c.gold, c.food, c.wood]
          .map(v => Math.round(v / N)).join(' '));
    });
  }
  console.log('AVG ' + style +
    ' pop=' + (agg.pop / N).toFixed(1) +
    ' happy=' + (agg.happy / N).toFixed(0) +
    ' unrest=' + (agg.unrest / N).toFixed(0) +
    ' peak=' + (agg.unrestPeak / N).toFixed(0) +
    ' prayers/day=' + (agg.prayers / N).toFixed(2) +
    ' food=' + Math.round(agg.food / N) +
    ' wood=' + Math.round(agg.wood / N) +
    ' stone=' + Math.round(agg.stone / N) +
    ' iron=' + Math.round(agg.iron / N) +
    ' gold=' + Math.round(agg.gold / N) +
    ' survived=' + agg.survived + '/' + N +
    ' rebellions=' + agg.rebellions +
    ' quarry=' + agg.quarry + '/' + N +
    ' ironMine=' + agg.ironMine + '/' + N +
    ' goldMine=' + agg.goldMine + '/' + N +
    ' stables=' + agg.stables + '/' + N +
    ' dock=' + agg.dock + '/' + N +
    ' smithy=' + agg.smithy + '/' + N +
    ' trades=' + agg.trades +
    ' simMs/seed=' + Math.round(agg.ms / N));
  return agg;
}
const only = process.argv[2];
['sensible', 'silence', 'cruel'].forEach(st => {
  if (!only || only === st) run(st);
});
console.log('v1.5 reference: pop 16.5 peak47 rebellions1 survived10/10 ' +
            'quarry9 ironMine6 goldMine1 stone111 iron38 gold14 food265');
