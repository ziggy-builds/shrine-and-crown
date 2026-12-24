/* SHRINE & CROWN — v1.6 Polish tests: HUD fit rules, animal scale,
   log tiers, decree-lottery fixes (quarry/mine guarantee, smithy
   deadlock, gold second mine), critical bug fixes (sea teleport,
   builder-militia freeze), deposit scoring, save relink. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
for (const m of ['config.js', 'rng.js', 'mapgen.js', 'king.js',
                 'research.js', 'people.js', 'prayer.js', 'events.js',
                 'rivals.js', 'walls.js', 'living.js', 'economy.js',
                 'ai.js', 'save.js', 'render.js'])
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', m), 'utf8'),
                      { filename: m });
let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? ' — ' + extra : '')); }
}
const DAY = SC.CFG.DAY_SECONDS;
function fresh(seed) {
  const s = SC.economy.createGame(seed);
  if (s.prayer) s.prayer.autoPray = 'first';
  return s;
}

console.log('— version + HUD rules —');
{
  ok(SC.VERSION === 'SHRINE & CROWN — Stage 6 · v1.6 Polish',
     'version marker v1.6 Polish', SC.VERSION);
  const css = fs.readFileSync(path.join(ROOT, 'src/style.css'), 'utf8');
  ok(/#title \{ display: flex; flex-wrap: wrap/.test(css),
     'title wraps so badge never truncates behind minimap');
  ok(/#toast \{ top: auto; bottom: 252px/.test(css),
     'toast below topbar, not covering decree line');
  ok(/\.log-line\.mega/.test(css) && /\.log-line\.minor/.test(css),
     'log tier colours present');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ok(html.includes('v1.6 Polish'), 'bundle carries v1.6 marker');
  ok(html.length <= 1700000, 'bundle <= 1.7MB', html.length + ' B');
}

console.log('— animal scale —');
{
  const A = SC.render.ANIMAL_SIZE;
  ok(A.chicken >= 0.85 && A.rabbit >= 0.9 && A.sheep >= 1.15,
     'small stock readable at phone zoom', JSON.stringify(A));
  ok(A.horse > A.cow && A.cow > A.deer && A.deer > A.sheep,
     'animal size ordering sane');
}

console.log('— tuning values —');
{
  ok(SC.CFG.CARRY.gold === 5, 'gold carry 5');
  ok(SC.CFG.STOCK_TARGETS.iron === 45 && SC.CFG.STOCK_TARGETS.gold === 32,
     'iron/gold stock targets raised');
}

console.log('— smithy deadlock fixed —');
{
  const s = fresh('polish-smithy');
  s.discovered.iron = true; s.stock.iron = 0;
  ok(!SC.king.buildingAvailable(s, 'smithy'),
     'smithy locked on discovery alone (no iron, no mine)');
  s.stock.iron = 10;
  ok(SC.king.buildingAvailable(s, 'smithy'),
     'smithy unlocked with 10 iron in store');
}

console.log('— quarry/mine actually happen (decree lottery) —');
{
  let quarry = 0, mine = 0, goldMine = 0;
  for (let i = 0; i < 10; i++) {
    const s = SC.economy.createGame('balance-' + i);
    s.prayer.autoPray = function (pr) {
      const pref = ['mercy', 'defence', 'wealth', 'growth',
                    'devotion', 'exploration', 'war'];
      for (const lean of pref) {
        const o = pr.options.filter(x => x.leaning === lean)[0];
        if (o) return o.index;
      }
      return 0;
    };
    SC.ai.fastForward(s, DAY * 25);
    if (SC.buildings.count(s, 0, 'quarry', true) > 0) quarry++;
    if (s.buildings.some(b => b.type === 'mine' && b.done &&
        b.deposit && b.deposit.res === 'iron')) mine++;
    if (s.buildings.some(b => b.type === 'mine' && b.done &&
        b.deposit && b.deposit.res === 'gold')) goldMine++;
  }
  console.log('  quarry ' + quarry + '/10 iron-mine ' + mine +
              '/10 gold-mine ' + goldMine + '/10 (v1.5: 9/6/1)');
  ok(quarry >= 9, 'quarry in >=9/10 sensible villages', quarry + '/10');
  ok(mine >= 8, 'iron mine in >=8/10 sensible villages', mine + '/10');
  ok(goldMine >= 3, 'gold mine in >=3/10 sensible villages',
     goldMine + '/10');
}

console.log('— sea teleport bug —');
{
  const s = fresh('polish-teleport');
  const p = s.peasants[0];
  // Strand him in open water far from home, no path.
  let wx = -1, wy = -1;
  outer: for (let y = 2; y < s.map.h - 2; y++)
    for (let x = 2; x < s.map.w - 2; x++)
      if (s.map.terrain[y * s.map.w + x] === SC.T.WATER &&
          Math.hypot(x - s.map.start.x, y - s.map.start.y) > 40) {
        wx = x; wy = y; break outer;
      }
  ok(wx > 0, 'found open water to strand peasant');
  p.x = (wx + 0.5) * 32; p.y = (wy + 0.5) * 32;
  p.path = null; p.moving = false;
  p.task = { type: 'wait', phase: 'wait' }; p.waitT = 999;
  s._unstuckT = 0; s._unstuckI = -1; // next sweep picks peasants[0]
  SC.ai.tick(s, 0.1);
  const tx = Math.floor(p.x / 32), ty = Math.floor(p.y / 32);
  ok(Math.hypot(tx - s.map.start.x, ty - s.map.start.y) < 12,
     'unstuck sweep relocates to town hall door (pixels, not tiles)',
     'now at tile ' + tx + ',' + ty);
  ok(s.map.terrain[ty * s.map.w + tx] !== SC.T.WATER,
     'relocated peasant is on land');
}

console.log('— builder-militia freeze —');
{
  const s = fresh('polish-builder');
  SC.ai.fastForward(s, DAY * 2);
  const site = s.buildings.filter(b => !b.done)[0] ||
    SC.economy.addBuilding(s, 'house', s.map.start.x + 8,
                           s.map.start.y + 8, false);
  const builder = s.peasants.filter(p =>
    SC.people.ableToWork(p) && !p.militia)[0];
  site.builderId = builder.id; site.progress = 0;
  builder.militia = true; // recruited mid-build
  builder.task = null;
  // Another peasant deciding must release + claim the site.
  const other = s.peasants.filter(p => p !== builder &&
    SC.people.ableToWork(p) && !p.militia)[0];
  other.task = null; other.carry = null;
  SC.ai.decide(s, other);
  ok(site.builderId === other.id,
     'site released from militia builder and claimed by another',
     'builderId=' + site.builderId + ' other=' + other.id);
}

console.log('— deposit scoring prefers near seams —');
{
  const s = fresh('polish-deposit');
  // Explore everything so depositSite sees all seams.
  s.explored.fill(1); s.exploredCount = s.explored.length;
  const site = SC.living.depositSite(s, 0, 'stone');
  ok(!!site, 'stone deposit site found');
  if (site) ok(site.dist <= 60, 'deposit within 60 tiles',
                'dist ' + site.dist.toFixed(1));
  if (site) ok(site.amt <= 900, 'stone reserve capped at 900',
                'amt ' + site.amt);
}

console.log('— log tiers —');
{
  const s = fresh('polish-log');
  SC.ai.fastForward(s, DAY * 2);
  SC.events.forceEvent(s, 'stray_dog');
  ok(s.log.some(e => e.kind === 'minor'), 'minor event logs as minor');
  SC.events.forceEvent(s, 'golden_age');
  ok(s.log.some(e => e.kind === 'mega'), 'mega event logs as mega');
}

console.log('— save relink + old save —');
{
  const s = fresh('polish-save');
  SC.ai.fastForward(s, DAY * 6);
  if (SC.walls && s.walls && s.walls[0] && s.walls[0].segments.length) {
    const gate = s.walls[0].segments.filter(x => x.kind === 'gate')[0];
    if (gate) s.walls[0].siegeGate = gate;
  }
  const text = SC.save.serializeToString(s, {});
  const loaded = SC.save.parseSaveString(text).state;
  ok(!!loaded && loaded.day === s.day, 'save round-trips');
  if (s.walls && s.walls[0] && s.walls[0].siegeGate) {
    const lw = loaded.walls[0];
    ok(lw.segments.indexOf(lw.siegeGate) >= 0,
       'siegeGate relinked to live segment after load');
  } else {
    ok(true, 'siegeGate relink (no ring this seed — skipped)');
  }
  const fixture = fs.readFileSync(
    path.join(ROOT, 'tests/fixtures/old-save-v12.json'), 'utf8');
  const old = SC.save.parseSaveString(fixture).state;
  SC.ai.fastForward(old, DAY);
  ok(old.map.w === 96 && SC.economy.population(old) >= 3,
     'v1.2 save loads and plays');
}

console.log('\nPolish: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
