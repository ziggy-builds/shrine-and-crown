/* SHRINE & CROWN — v1.3 Scale tests: 288x288 map (3x each
   dimension, 9x area), realistic person/building proportions,
   planner metrics at the new scale, pathfinding/search perf
   bounds, save size + round-trip, and a REAL v1.2 (96x96) save
   fixture loading and playing. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
for (const m of ['config.js', 'rng.js', 'mapgen.js', 'king.js',
                 'research.js', 'people.js', 'prayer.js', 'events.js',
                 'rivals.js', 'walls.js', 'living.js', 'economy.js', 'ai.js', 'save.js', 'render.js'])
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', m), 'utf8'),
                      { filename: m });
let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? ' — ' + extra : '')); }
}
const DAY = SC.CFG.DAY_SECONDS;

console.log('— map dimensions & scale constants —');
{
  const s = SC.economy.createGame('scale1');
  ok(s.map.w === 288 && s.map.h === 288, 'new games are 288x288 tiles');
  ok(SC.scaleOf(s) === 2, 'scaleOf(new world) = 2');
  ok(SC.CFG.PEASANT_SPEED === 112 && SC.CFG.KING_SPEED === 82,
     'walk speeds rescaled (112/82 px/s)');
  ok(SC.CFG.SIGHT_PEASANT === 10 && SC.CFG.SIGHT_BUILDING === 12,
     'sight radii doubled (10/12 tiles)');
  const fp = SC.footprint(s, 'house'), th = SC.footprint(s, 'townhall');
  ok(fp.w === 4 && fp.h === 3 && th.w === 6 && th.h === 4,
     'footprints: house 4x3, town hall 6x4');
  const startTypes = s.buildings.map(b => b.type).sort().join(',');
  ok(startTypes === 'house,house,house,shrine,townhall',
     'starting village unchanged: town hall, shrine, 3 houses');
  ok(s.stock.food === 120 && s.stock.wood === 80 && s.stock.stone === 40,
     'starting stock unchanged 120/80/40');
  ok(s.peasants.length === 5, 'starting peasants still 5');
}

console.log('— proportions (measured from draw constants + sprite aspects) —');
{
  const R = SC.render, D = R.SPRITE_DRAW;
  function pngSize(name) {
    const b = fs.readFileSync(path.join(ROOT, 'assets/sprites', name + '.png'));
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  }
  function heightTiles(name) {
    const d = pngSize(name);
    return D[name] * d.h / d.w;
  }
  // Person: idle content is 68px of the 96px frame (measured alpha).
  const personH = 68 / 96 * R.PERSON_DRAW;
  const houseH = heightTiles('house');
  const doorH = houseH * 55 / 198; // door ≈55px of the 198px house sprite
  const thH = heightTiles('townhall'), treeH = heightTiles('tree');
  const libH = heightTiles('library'), wtH = heightTiles('watchtower');
  console.log('  person ' + personH.toFixed(2) + ' tiles, door ' +
    doorH.toFixed(2) + ', house ' + houseH.toFixed(2) + ' (' +
    (houseH / personH).toFixed(2) + 'x person incl. roof/depth), ' +
    'town hall ' + thH.toFixed(2) + ', tree ' + treeH.toFixed(2) +
    ', library ' + libH.toFixed(2) + ', watchtower ' + wtH.toFixed(2));
  ok(doorH / personH > 0.85 && doorH / personH < 1.1,
     'person ≈ door height (' + (doorH / personH).toFixed(2) + 'x)');
  ok(houseH / personH > 3.0 && houseH / personH < 3.9,
     'house (roof+depth included) ~3.4x person');
  ok(thH / personH > 4.2, 'town hall looms >4.2x person');
  ok(treeH / personH > 2.4 && treeH > houseH * 0.7,
     'trees tower over people, near house height');
  ok(libH / personH > 3.4 && wtH / personH > 3.4,
     'library/watchtower taller than houses');
  // Phone readability: 412px, ~16 tiles across -> person px height.
  const personPx = personH * 412 / 16;
  ok(personPx >= 26, 'person ~' + Math.round(personPx) +
     'px tall at phone default zoom (tools readable)');
}

console.log('— planner at new scale (6 seeds x 17 buildings) —');
{
  const seq = ['farm', 'house', 'house', 'well', 'market', 'farm',
               'tavern', 'granary', 'house', 'sawmill', 'smithy',
               'barracks', 'watchtower', 'library', 'house', 'farm',
               'house'];
  let plazaViol = 0, overlaps = 0, doorBad = 0, front = 0, placed = 0;
  const houseNN = [], marketDist = [], farmFertile = [];
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  for (let seed = 1; seed <= 6; seed++) {
    const s = SC.economy.createGame('plan' + seed);
    for (const type of seq) {
      const site = SC.ai.planSite(s, 0, type);
      if (!site) continue;
      const b = SC.economy.addBuilding(s, type, site.x, site.y, true);
      SC.economy.rebuildBlocked(s);
      placed++;
      const layout = SC.ai.villageLayout(s, 0);
      let fr = false;
      for (let y = b.y; y < b.y + b.h; y++)
        for (let x = b.x; x < b.x + b.w; x++) {
          if (layout.plaza[x + ',' + y] && b.type !== 'townhall') plazaViol++;
          if (s.buildings.some(o => o !== b && x >= o.x && x < o.x + o.w &&
                                    y >= o.y && y < o.y + o.h)) overlaps++;
        }
      for (let y = b.y - 1; y <= b.y + b.h; y++)
        for (let x = b.x - 1; x <= b.x + b.w; x++)
          if (layout.street[x + ',' + y] || layout.plaza[x + ',' + y]) fr = true;
      if (fr) front++;
      const dx = b.x + Math.floor(b.w / 2), dy = b.y + b.h;
      if (s.map.terrain[dy * s.map.w + dx] === SC.T.WATER ||
          s.map.node[dy * s.map.w + dx] !== SC.N.NONE) doorBad++;
      if (type === 'market')
        marketDist.push(Math.hypot(b.x + b.w / 2 - layout.cx,
                                   b.y + b.h / 2 - layout.cy));
      if (type === 'farm') {
        let f = 0;
        for (let y = b.y; y < b.y + b.h; y++)
          for (let x = b.x; x < b.x + b.w; x++)
            if (s.map.terrain[y * s.map.w + x] === SC.T.FERTILE) f++;
        farmFertile.push(f / (b.w * b.h));
      }
    }
    const houses = s.buildings.filter(b => b.type === 'house');
    houses.forEach(h => {
      let best = 1e9;
      houses.forEach(o => {
        if (o !== h) best = Math.min(best, Math.hypot(
          h.x + h.w / 2 - (o.x + o.w / 2), h.y + h.h / 2 - (o.y + o.h / 2)));
      });
      if (best < 1e9) houseNN.push(best);
    });
  }
  console.log('  placed ' + placed + ', frontage ' +
    Math.round(100 * front / placed) + '%, house NN ' +
    avg(houseNN).toFixed(2) + ' tiles, market ' +
    avg(marketDist).toFixed(2) + ' tiles from centre, farm fertile ' +
    Math.round(100 * avg(farmFertile)) + '%');
  ok(plazaViol === 0, 'plaza kept clear at new scale');
  ok(overlaps === 0 && doorBad === 0, 'no overlaps, every door walkable');
  ok(front / placed >= 0.35, 'street/plaza frontage >= 35%');
  ok(avg(houseNN) <= 9, 'houses cluster (avg NN <= 9 tiles, was 4.2 at half scale)');
  ok(avg(marketDist) <= 10, 'market near centre (<= 10 tiles)');
  ok(avg(farmFertile) >= 0.45, 'farms mostly on fertile land');
}

console.log('— perf bounds —');
{
  const s = SC.economy.createGame('perf');
  s.prayer.autoPray = 'silent';
  SC.ai.fastForward(s, 6 * DAY);
  // Cross-map A*: village to far corner and back, 10x.
  const st = s.map.start;
  let t0 = Date.now(), paths = 0;
  for (let i = 0; i < 10; i++) {
    const p = SC.ai.findPath(s, st.x, st.y, 20 + i * 20, 260 - i * 15);
    if (p) paths++;
  }
  const pathMs = Date.now() - t0;
  console.log('  10 cross-map A* paths: ' + pathMs + 'ms (' + paths + ' found)');
  ok(pathMs < 2000, 'A* bounded on 288x288 (no full-map BFS)');
  t0 = Date.now();
  SC.ai.fastForward(s, DAY);
  const dayMs = Date.now() - t0;
  console.log('  1 sim-day at pop ' + (s.peasants.length + 1) + ': ' +
              dayMs + 'ms (' + (dayMs / 900).toFixed(2) + 'ms/tick)');
  ok(dayMs < 1500, 'sim tick sane at new scale');
  // exploredCount consistency
  let recount = 0;
  for (let i = 0; i < s.explored.length; i++) recount += s.explored[i];
  ok(recount === s.exploredCount, 'exploredCount matches fog grid');
}

console.log('— save size + round-trip at 288 —');
{
  const s = SC.economy.createGame('save288');
  s.prayer.autoPray = 'silent';
  const fresh = SC.save.serializeToString(s);
  SC.ai.fastForward(s, 10 * DAY);
  const grown = SC.save.serializeToString(s);
  console.log('  fresh save ' + Math.round(fresh.length / 1024) +
              'KB, day-11 save ' + Math.round(grown.length / 1024) + 'KB');
  ok(fresh.length < 200 * 1024, 'fresh save < 200KB (RLE grids)');
  ok(grown.length < 600 * 1024, 'grown save < 600KB target');
  const t0 = Date.now();
  const back = SC.save.parseSaveString(grown).state;
  console.log('  load ' + (Date.now() - t0) + 'ms');
  ok(back.map.w === 288 && back.day === s.day &&
     back.peasants.length === s.peasants.length &&
     Math.round(back.stock.food) === Math.round(s.stock.food) &&
     back.exploredCount === s.exploredCount,
     'round-trip preserves world metrics');
  back.prayer.autoPray = 'silent';
  SC.ai.fastForward(back, DAY);
  ok(back.day === s.day + 1, 'loaded world keeps playing');
}

console.log('— old v1.2 save (96x96 fixture) loads and plays —');
{
  const text = fs.readFileSync(
    path.join(ROOT, 'tests/fixtures/old-save-v12.json'), 'utf8');
  const loaded = SC.save.parseSaveString(text);
  const s = loaded.state;
  ok(s.map.w === 96 && s.map.h === 96, 'old save keeps 96x96 map');
  ok(SC.scaleOf(s) === 1, 'scaleOf(old world) = 1 (legacy geometry)');
  ok(s.buildings.every(b => b.w <= 3 && b.h <= 2),
     'old buildings keep legacy footprints');
  s.prayer.autoPray = 'silent';
  const dayBefore = s.day;
  SC.ai.fastForward(s, 2 * DAY);
  ok(s.day === dayBefore + 2 && s.peasants.length >= 3,
     'old world ticks and survives 2 more days');
  const site = SC.ai.planSite(s, 0, 'house');
  ok(!!site, 'planner still sites buildings in old world');
  if (site) {
    const b = SC.economy.addBuilding(s, 'house', site.x, site.y, true);
    ok(b.w === 2 && b.h === 2, 'new house in old world uses legacy 2x2');
  }
  const again = SC.save.serializeToString(s);
  const reloaded = SC.save.parseSaveString(again).state;
  ok(reloaded.map.w === 96, 'old world re-saves and reloads');
}

console.log('\nScale: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
