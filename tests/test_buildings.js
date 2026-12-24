/* SHRINE & CROWN — v1.3 Scale tests: 8 new buildings, village
   planner zoning, effects measured, rivals, saves, sprites, balance.
   Run: node tests/test_buildings.js */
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
const NEW = CFG.NEW_BUILDINGS;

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
function rich(s) {
  s.stock = { food: 500, wood: 600, stone: 500, iron: 120, gold: 120 };
  s.discovered.iron = true; s.discovered.gold = true;
  return s;
}
function addAt(s, type, idx) {
  const site = SC.ai.planSite(s, idx || 0, type);
  if (!site) return null;
  if (!idx) return SC.economy.addBuilding(s, type, site.x, site.y, true);
  // rival building record shape mirrors rivals.addRivalBuilding
  const def = CFG.BUILDINGS[type];
  const b = { id: s.nextId++, type, x: site.x, y: site.y, w: def.w, h: def.h,
              done: true, progress: 1, hp: 100, owner: idx };
  s.rivalBuildings.push(b);
  return b;
}

console.log('— catalogue —');
ok(SC.VERSION === 'SHRINE & CROWN — Stage 6 · v1.6 Polish',
   'version marker v1.6 Polish', SC.VERSION);
ok(NEW.length === 9, 'nine new buildings (v1.2 eight + stables)');
for (const t of NEW) {
  const d = CFG.BUILDINGS[t];
  ok(d && d.cost && d.cap >= 1 && d.cap <= 2 && d.w >= 2 && d.effect &&
     SC.king.DECREES['build_' + t],
     t + ': cost/cap/footprint/effect/decree present',
     JSON.stringify(d && d.cost) + ' cap ' + (d && d.cap));
}

console.log('— prereqs + caps —');
{
  const s = rich(SC.economy.createGame('pre'));
  // v1.6: smithy needs an iron mine or 10 iron in store —
  // discovery alone deadlocked the decree (costs 10 iron).
  s.discovered.iron = true; s.stock.iron = 0;
  ok(!SC.king.buildingAvailable(s, 'smithy'),
     'smithy locked on iron discovery alone');
  s.stock.iron = 10;
  ok(SC.king.buildingAvailable(s, 'smithy'),
     'smithy unlocks with 10 iron in store');
  ok(!SC.king.buildingAvailable(s, 'library'),
     'library locked below pop 8 (pop ' + SC.economy.population(s) + ')');
  while (SC.economy.population(s) < 8) {
    const p = JSON.parse(JSON.stringify(s.peasants[0]));
    p.id = s.nextId++; p.name = 'Extra' + p.id; s.peasants.push(p);
  }
  ok(SC.king.buildingAvailable(s, 'library'), 'library unlocks at pop 8');
  // Cap: decree a second sawmill (cap 1) — planner refuses.
  addAt(s, 'sawmill');
  SC.king.issueDecree(s, 'build_sawmill', { duration: 999 });
  SC.ai.planner(s);
  ok(SC.buildings.count(s, 0, 'sawmill') === 1, 'cap 1 enforced by planner');
}

console.log('— every decree reachable: planner starts construction —');
for (const t of NEW) {
  const s = rich(SC.economy.createGame('reach-' + t));
  while (SC.economy.population(s) < 9) {
    const p = JSON.parse(JSON.stringify(s.peasants[0]));
    p.id = s.nextId++; p.name = 'Extra' + p.id; s.peasants.push(p);
  }
  SC.king.issueDecree(s, 'build_' + t, { duration: 999 });
  SC.ai.planner(s);
  const site = s.buildings.filter(b => b.type === t && !b.done)[0];
  ok(!!site, t + ' construction starts under its decree');
}

console.log('— trait bias in decree weights —');
{
  const w = (traits, id) => {
    const s = SC.economy.createGame('bias');
    SC.king.applyTraits(s, traits);
    return s.king.mods.decreeWeights[id] || 1;
  };
  ok(w(['greedy'], 'build_market') > 1.5 && w(['greedy'], 'build_granary') > 1.35,
     'greedy → market/granary');
  ok(w(['warlike'], 'build_barracks') > 1.5 && w(['warlike'], 'build_smithy') > 1.4,
     'warlike → barracks/smithy');
  ok(w(['kind'], 'build_tavern') > 1.4 && w(['kind'], 'build_well') > 1.35,
     'kind → tavern/well');
  ok(w(['pious'], 'build_library') > 1.4, 'pious → library');
  ok(w(['lazy'], 'build_sawmill') < 0.75 && w(['industrious'], 'build_sawmill') > 1.35,
     'lazy builds less, industrious more');
}

console.log('— effects measured before/after —');
{
  const s = rich(SC.economy.createGame('fx'));
  const fx0 = SC.buildings.effects(s, 0);
  ok(fx0.foodCap === 240 && fx0.woodYield === 1 && fx0.researchMul === 1,
     'baseline effects neutral');
  addAt(s, 'granary'); addAt(s, 'sawmill'); addAt(s, 'smithy');
  addAt(s, 'market'); addAt(s, 'tavern'); addAt(s, 'barracks');
  addAt(s, 'well'); addAt(s, 'library');
  const fx = SC.buildings.effects(s, 0);
  ok(fx.foodCap === 420 && fx.spoilMul === 0.5, 'granary: cap 240→420, spoilage halved');
  ok(fx.woodYield === 1.30, 'sawmill: wood yield ×1.30');
  ok(fx.mineYield === 1.25 && Math.abs(fx.militiaStrength - 1.35) < 0.01,
     'smithy+barracks: mine ×1.25, militia strength ×1.35');
  ok(fx.tradeMul === 1.25 && fx.goldPerDay === 1, 'market: trade ×1.25, +1 gold/day');
  ok(fx.happiness === 10 && fx.unrestEase === 6, 'tavern+well: happiness +10, unrest ease 6');
  ok(fx.militiaCapBonus === 2, 'barracks: militia cap +2');
  ok(fx.diseaseMul === 0.65 && fx.fireSaveBonus === 0.25,
     'well: disease ×0.65, fire save +0.25');
  ok(fx.researchMul === 1.45, 'library: research ×1.45');
  // Spoilage actually bites without a granary, less with one.
  const spoil = (withGranary) => {
    const g = rich(SC.economy.createGame('spoil'));
    if (withGranary) addAt(g, 'granary');
    g.stock.food = 600;
    SC.economy.tickEconomy(g, DAY);
    return g.stats.spoiled || 0;
  };
  const noG = spoil(false), withG = spoil(true);
  ok(noG > 30 && withG < noG * 0.45,
     'spoilage/day at 600 food: ' + noG.toFixed(1) + ' no granary vs ' +
     withG.toFixed(1) + ' with granary');
  // Market dues + trade terms + strength move for real.
  const g2 = rich(SC.economy.createGame('dues'));
  const gold0 = g2.stock.gold;
  addAt(g2, 'market');
  SC.economy.tickEconomy(g2, DAY);
  ok(g2.stock.gold > gold0 + 0.9, 'market dues accrue ~1 gold/day');
  const str0 = SC.rivals.strengthOf(g2, 0);
  addAt(g2, 'smithy'); addAt(g2, 'barracks');
  ok(SC.rivals.strengthOf(g2, 0) >= str0,
     'smithy/barracks do not weaken the village');
}

console.log('— village planner: zoned, street-fronting, no scatter —');
{
  const seq = ['house', 'farm', 'house', 'well', 'market', 'house', 'farm',
               'tavern', 'granary', 'house', 'sawmill', 'smithy', 'barracks',
               'library', 'watchtower', 'house', 'farm'];
  let plazaViol = 0, overlaps = 0, doorBad = 0, front = 0, placed = 0;
  const houseNN = [], marketDist = [], farmFertile = [], sawTrees = [],
        houseTrees = [];
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  const treesNear = (s, cx, cy) => {
    let n = 0;
    for (let y = cy - 10; y <= cy + 10; y++) for (let x = cx - 10; x <= cx + 10; x++) {
      if (x < 0 || y < 0 || x >= s.map.w || y >= s.map.h) continue;
      const nd = s.map.node[y * s.map.w + x];
      if (nd === SC.N.TREE || nd === SC.N.PINE) n++;
    }
    return n;
  };
  for (let seed = 1; seed <= 12; seed++) {
    const s = SC.economy.createGame('plan' + seed);
    for (const type of seq) {
      const b = addAt(s, type);
      if (!b) continue;
      placed++;
      const layout = SC.ai.villageLayout(s, 0);
      for (let y = b.y; y < b.y + b.h; y++)
        for (let x = b.x; x < b.x + b.w; x++)
          if (layout.plaza[x + ',' + y]) plazaViol++;
      let fr = false;
      for (let y = b.y - 1; y <= b.y + b.h; y++)
        for (let x = b.x - 1; x <= b.x + b.w; x++)
          if (layout.street[x + ',' + y] || layout.plaza[x + ',' + y]) fr = true;
      if (fr) front++;
      const dx = b.x + Math.floor(b.w / 2), dy = b.y + b.h;
      if (s.map.terrain[dy * s.map.w + dx] === SC.T.WATER ||
          s.map.node[dy * s.map.w + dx] !== SC.N.NONE) doorBad++;
      if (type === 'market')
        marketDist.push(Math.hypot(b.x + b.w / 2 - layout.cx, b.y + b.h / 2 - layout.cy));
      if (type === 'sawmill') sawTrees.push(treesNear(s, b.x + 3, b.y + 2));
      if (type === 'farm') {
        let f = 0;
        for (let y = b.y; y < b.y + b.h; y++)
          for (let x = b.x; x < b.x + b.w; x++)
            if (s.map.terrain[y * s.map.w + x] === SC.T.FERTILE) f++;
        farmFertile.push(f);
      }
    }
    const bs = s.buildings;
    for (let i = 0; i < bs.length; i++)
      for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i], b = bs[j];
        if (a.x < b.x + b.w && b.x < a.x + a.w &&
            a.y < b.y + b.h && b.y < a.y + a.h) overlaps++;
      }
    const houses = bs.filter(b => b.type === 'house');
    houses.forEach(h => {
      let nd = 99;
      houses.forEach(o => {
        if (o !== h) nd = Math.min(nd, Math.hypot(h.x - o.x, h.y - o.y));
      });
      houseNN.push(nd);
      houseTrees.push(treesNear(s, h.x + 2, h.y + 1));
    });
  }
  ok(placed === 12 * seq.length, 'planner sites every building (' + placed + ')');
  ok(plazaViol === 0, 'plaza kept clear in front of town hall');
  ok(overlaps === 0 && doorBad === 0, 'no overlaps, every door walkable');
  ok(front / placed >= 0.35,
     'street/plaza frontage ' + Math.round(100 * front / placed) + '% of new buildings');
  ok(avg(houseNN) <= 8.4, // v1.3: doubled tiles
     'houses cluster: avg nearest house ' + avg(houseNN).toFixed(2) + ' tiles');
  ok(avg(marketDist) <= 10, // v1.3 scale
     'market near centre: avg ' + avg(marketDist).toFixed(2) + ' tiles');
  ok(avg(farmFertile) >= 16, // of 28 farm tiles
     'farms on fertile land: avg ' + avg(farmFertile).toFixed(2) + '/28 tiles');
  ok(avg(sawTrees) > avg(houseTrees) * 1.8,
     'sawmill at forest edge: ' + avg(sawTrees).toFixed(1) + ' trees near vs ' +
     avg(houseTrees).toFixed(1) + ' near houses');
}

console.log('— rivals build them too —');
{
  const rc = {};
  let s = null;
  for (const seed of ['bal1', 'bal2', 'bal3']) {
    s = SC.economy.createGame(seed);
    s.prayer.autoPray = sensibleGod;
    SC.ai.fastForward(s, 25 * DAY);
    s.rivalBuildings.forEach(b => { if (b.done) rc[b.type] = (rc[b.type] || 0) + 1; });
  }
  const rivalNew = NEW.reduce((a, t) => a + (rc[t] || 0), 0);
  ok(rivalNew >= 6, 'rival villages built ' + rivalNew + ' new-type buildings (3 seeds × 25d)',
     JSON.stringify(rc));
  // Rival planner: plaza clear + no overlap in a rival town.
  const layout = SC.ai.villageLayout(s, 1);
  const rb = SC.buildings.list(s, 1);
  let viol = 0;
  rb.forEach(b => {
    for (let y = b.y; y < b.y + b.h; y++)
      for (let x = b.x; x < b.x + b.w; x++)
        if (layout.plaza[x + ',' + y] && b.type !== 'townhall') viol++;
  });
  ok(viol === 0, 'rival plaza kept clear');
}

console.log('— prayer counsel can nudge a building —');
{
  let found = 0;
  for (const seed of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) {
    const s = rich(SC.economy.createGame(seed));
    s.prayer.autoPray = null;
    SC.prayer.forcePrayer(s, 'periodic');
    let t = 0;
    while (s.prayer.phase !== 'open' && t < 90) { SC.ai.tick(s, 0.1); t += 0.1; }
    if (s.prayer.current && s.prayer.current.options.some(o =>
        o.decree && NEW.indexOf(o.decree.slice(6)) >= 0)) found++;
    if (s.prayer.phase === 'open') SC.prayer.answer(s, 'silent');
  }
  ok(found >= 3, 'building counsel offered in ' + found + '/6 periodic prayers');
  // Crisis prayers stay on-crisis.
  const s = rich(SC.economy.createGame('crisis'));
  SC.prayer.forcePrayer(s, 'food_low');
  let t = 0;
  while (s.prayer.phase !== 'open' && t < 90) { SC.ai.tick(s, 0.1); t += 0.1; }
  ok(s.prayer.current && !s.prayer.current.options.some(o =>
       o.decree && NEW.indexOf(o.decree.slice(6)) >= 0),
     'food-crisis prayer offers no building counsel');
}

console.log('— fire / repair —');
{
  const s = rich(SC.economy.createGame('repair'));
  const b = addAt(s, 'tavern');
  b.hp = 55;
  SC.economy.tickEconomy(s, DAY);
  ok(b.hp > 57, 'damaged building repairs over time (55→' + b.hp.toFixed(1) + ')');
}

console.log('— saves: old world loads, new buildings round-trip —');
{
  const s = rich(SC.economy.createGame('save12'));
  const text0 = SC.save.serializeToString(s);
  const back0 = SC.save.parseSaveString(text0).state;
  ok(back0 && back0.buildings.every(b => NEW.indexOf(b.type) < 0),
     'save without new buildings loads (v1.0–v1.1.1 shape)');
  addAt(s, 'granary'); addAt(s, 'library'); addAt(s, 'well');
  const back = SC.save.parseSaveString(SC.save.serializeToString(s)).state;
  ok(back && ['granary', 'library', 'well'].every(t =>
       back.buildings.some(b => b.type === t && b.done)),
     'new buildings survive save round-trip');
}

console.log('— sprites: base-pad audit + bundle —');
{
  for (const t of NEW) {
    const p = path.join(__dirname, '..', 'assets', 'sprites', t + '.png');
    const buf = fs.readFileSync(p);
    // PNG IHDR width/height; alpha pad measured by the build audit in
    // test_visual style — here: file exists, sane size, PNG signature.
    ok(buf.length > 4000 && buf[0] === 0x89 && buf[1] === 0x50,
       t + '.png present (' + buf.length + ' B)');
  }
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(html.includes('v1.6 Polish'), 'bundle carries v1.4 marker');
  // v1.4: budget raised to ~1.5MB for the wall sprites + walls.js
  // (wall PNGs palette-quantized to ~23KB total to stay inside it).
  ok(html.length <= 1.65 * 1024 * 1024,
     'bundle ≤ ~1.65MB (' + (html.length / 1048576).toFixed(2) + ' MiB)');
}

console.log('— balance: 10 seeds × 25 days, sensible counsel —');
{
  let pop = 0, food = 0, happy = 0, pray = 0, survive = 0;
  const counts = {};
  for (let i = 1; i <= 10; i++) {
    const s = SC.economy.createGame('bal' + i);
    s.prayer.autoPray = sensibleGod;
    SC.ai.fastForward(s, 25 * DAY);
    const p = SC.economy.population(s);
    pop += p; food += s.stock.food;
    happy += s.village.avgHappiness || 0;
    pray += s.prayer.history.length / 25;
    if (p >= 6) survive++;
    const c = {};
    s.buildings.forEach(b => { if (b.done) c[b.type] = (c[b.type] || 0) + 1; });
    Object.keys(c).forEach(k => { counts[k] = (counts[k] || 0) + c[k] / 10; });
    ok(Number.isFinite(s.stock.food + s.stock.wood + s.stock.gold),
       'bal' + i + ' no NaN stocks');
  }
  const newAvg = NEW.reduce((a, t) => a + (counts[t] || 0), 0);
  const typesBuilt = NEW.filter(t => (counts[t] || 0) > 0).length;
  console.log('  AVG pop ' + (pop / 10).toFixed(1) + ' food ' +
    Math.round(food / 10) + ' happy ' + Math.round(happy / 10) +
    ' prayers/day ' + (pray / 10).toFixed(2) + ' survive ' + survive + '/10');
  console.log('  buildings avg ' + JSON.stringify(
    Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, +v.toFixed(2)]))));
  ok(survive >= 9, 'survival ≥9/10 (' + survive + '/10)');
  ok(newAvg >= 2, 'new buildings actually built: ' + newAvg.toFixed(2) + '/village avg');
  ok(typesBuilt >= 6, typesBuilt + '/8 new types built across seeds');
  ok(pray / 10 <= 1.15, 'prayers/day sane (' + (pray / 10).toFixed(2) + ')');
}

console.log('\nBuildings: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
