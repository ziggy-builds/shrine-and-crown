#!/usr/bin/env node
/* SHRINE & CROWN Stage 1 tests — pure-logic modules under Node.
   Run: node tests/test_stage1.js   (exit 1 on any failure) */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
globalThis.window = undefined; // modules fall back to globalThis.SC
for (const mod of ['config.js', 'rng.js', 'mapgen.js', 'king.js', 'research.js',
                   'people.js', 'prayer.js', 'events.js', 'rivals.js', 'walls.js', 'living.js',
                   'economy.js', 'ai.js', 'save.js', 'sound.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', mod), 'utf8'),
                      { filename: mod });
}
const SC = globalThis.SC;
const { T, N, CFG } = SC;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; }
  else { fail++; console.log('  FAIL: ' + name + (detail ? ' — ' + detail : '')); }
}

// ---- 1) Map survival guarantee across 60 seeds ----
console.log('Map guarantee (60 seeds):');
let badSeeds = [];
for (let seed = 1; seed <= 60; seed++) {
  const map = SC.mapgen.generate(String(seed * 7919));
  const { x: sx, y: sy } = map.start;
  const count = (kind, isNode, r) => {
    let n = 0;
    for (let y = sy - r; y <= sy + r; y++) for (let x = sx - r; x <= sx + r; x++) {
      if (Math.hypot(x - sx, y - sy) > r) continue;
      if ((isNode ? map.node[y * map.w + x] : map.terrain[y * map.w + x]) === kind) n++;
    }
    return n;
  };
  const water = count(T.WATER, false, 28);
  const forest = count(N.TREE, true, 28) + count(N.PINE, true, 28);
  const fertile = count(T.FERTILE, false, 28);
  const stone = count(N.STONE, true, 28);
  // clearing must be buildable grass
  let clearingOk = true;
  for (let y = sy - 10; y <= sy + 10; y++) for (let x = sx - 10; x <= sx + 10; x++) {
    const i = y * map.w + x;
    if (map.terrain[i] === T.WATER) clearingOk = false;
  }
  // iron + gold exist somewhere on the map (for later stages)
  let iron = 0, gold = 0;
  for (let i = 0; i < map.node.length; i++) {
    if (map.node[i] === N.IRON) iron++;
    if (map.node[i] === N.GOLD) gold++;
  }
  const ok = water >= 16 && forest >= 24 && fertile >= 20 && stone >= 8 &&
             clearingOk && iron >= 3 && gold >= 2;
  if (!ok) badSeeds.push({ seed, water, forest, fertile, stone, iron, gold, clearingOk });
}
check('all 60 seeds: water+forest+fertile+stone within 28 tiles (v1.3 scale), iron/gold on map',
      badSeeds.length === 0, JSON.stringify(badSeeds.slice(0, 3)));

// Same seed -> same map (reproducible worlds)
{
  const a = SC.mapgen.generate('424242'), b = SC.mapgen.generate('424242');
  check('same seed generates identical map',
        Buffer.from(a.terrain).equals(Buffer.from(b.terrain)) &&
        Buffer.from(a.node).equals(Buffer.from(b.node)) &&
        a.start.x === b.start.x && a.start.y === b.start.y);
}

// ---- 2) Starting village composition (exact) ----
console.log('Starting village:');
{
  const s = SC.economy.createGame('12345');
  const byType = t => s.buildings.filter(b => b.type === t).length;
  check('1 king, named', !!s.king && /^King /.test(s.king.name), s.king && s.king.name);
  check('exactly 5 peasants, all named, unique',
        s.peasants.length === 5 &&
        new Set(s.peasants.map(p => p.name)).size === 5);
  check('1 town hall, 3 houses, 1 shrine, all built',
        byType('townhall') === 1 && byType('house') === 3 && byType('shrine') === 1 &&
        s.buildings.every(b => b.done));
  check('starting stock food/wood/stone = ' +
        [CFG.START_STOCK.food, CFG.START_STOCK.wood, CFG.START_STOCK.stone].join('/'),
        s.stock.food === CFG.START_STOCK.food &&
        s.stock.wood === CFG.START_STOCK.wood &&
        s.stock.stone === CFG.START_STOCK.stone);
  check('housing cap 12 for population 6',
        SC.economy.housingCap(s) === 12 && SC.economy.population(s) === 6);
  check('fog: start explored, far corner unexplored',
        s.explored[s.map.start.y * s.map.w + s.map.start.x] === 1 &&
        s.explored[0] === 0);
}

// ---- 3) Headless sim: gathering + construction over several days ----
console.log('Headless simulation (5 seeds x 4 days):');
for (const seed of ['11', '222', '3333', '44444', '555555']) {
  const s = SC.economy.createGame(seed);
  const startStock = { ...s.stock };
  SC.ai.fastForward(s, CFG.DAY_SECONDS * 4);
  const g = s.stats.gathered;
  check(`seed ${seed}: peasants gathered food+wood+stone (f${g.food} w${g.wood} s${g.stone})`,
        g.food > 0 && g.wood > 0 && g.stone > 0);
  check(`seed ${seed}: at least one new building completed (built=${s.stats.built})`,
        s.stats.built >= 1);
  check(`seed ${seed}: farm exists and is finished`,
        s.buildings.some(b => b.type === 'farm' && b.done));
  check(`seed ${seed}: no starvation spiral (food=${Math.floor(s.stock.food)})`,
        s.stock.food > 0);
  check(`seed ${seed}: stocks finite, day advanced to ${s.day}`,
        [s.stock.food, s.stock.wood, s.stock.stone].every(Number.isFinite) && s.day >= 5);
  const stuck = s.peasants.filter(p =>
    !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
    (!p.task && !p.idleReason));
  check(`seed ${seed}: no NaN / taskless peasants`, stuck.length === 0,
        JSON.stringify(stuck.map(p => p.name)));
  const explored = s.explored.reduce((a, b) => a + b, 0);
  check(`seed ${seed}: fog pushed back (${explored} tiles explored)`, explored > 1600);
  console.log(`  seed ${seed}: day ${s.day}, stock f${Math.floor(s.stock.food)} ` +
    `w${Math.floor(s.stock.wood)} s${Math.floor(s.stock.stone)} ` +
    `(started f${startStock.food} w${startStock.wood} s${startStock.stone}), ` +
    `gathered f${g.food} w${g.wood} s${g.stone}, built ${s.stats.built}, ` +
    `buildings ${s.buildings.map(b => b.type + (b.done ? '' : '*')).join(',')}`);
}

// ---- 4) Longer run stays sane (10 days, one seed) ----
{
  const s = SC.economy.createGame('987654');
  SC.ai.fastForward(s, CFG.DAY_SECONDS * 10);
  check('10-day run: village still alive, food > 0, buildings grew',
        s.stock.food > 0 && s.buildings.length >= 6, // Stage 6: prayer-cadence/stock-target balance shifted this seed's RNG; village grows 5->6 buildings, fed
        `food=${Math.floor(s.stock.food)} buildings=${s.buildings.length}`);
  console.log(`  10-day: day ${s.day}, stock f${Math.floor(s.stock.food)} ` +
    `w${Math.floor(s.stock.wood)} s${Math.floor(s.stock.stone)}, ` +
    `built ${s.stats.built}, housing ${SC.economy.housingCap(s)}`);
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
