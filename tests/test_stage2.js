#!/usr/bin/env node
/* SHRINE & CROWN Stage 2 tests — king traits, decree brain, divergence.
   Run: node tests/test_stage2.js   (exit 1 on any failure) */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
globalThis.window = undefined;
for (const mod of ['config.js', 'rng.js', 'mapgen.js', 'king.js', 'research.js',
                   'people.js', 'prayer.js', 'events.js', 'rivals.js', 'walls.js', 'living.js',
                   'economy.js', 'ai.js', 'save.js', 'sound.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', mod), 'utf8'),
                      { filename: mod });
}
const SC = globalThis.SC;
const { CFG } = SC;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  PASS ' + name + (detail ? ' — ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

// ---- 1) Trait generation: 1000 kings ----
console.log('Trait generation (1000 kings):');
{
  let bad = [];
  const seenTraits = new Set();
  const counts = {};
  for (let i = 1; i <= 1000; i++) {
    const k = SC.king.generate('kingtest-' + i);
    counts[k.traits.length] = (counts[k.traits.length] || 0) + 1;
    k.traits.forEach(t => seenTraits.add(t));
    const oppBad = SC.king.OPPOSITES.some(([a, b]) =>
      k.traits.includes(a) && k.traits.includes(b));
    if (k.traits.length < 3 || k.traits.length > 5 || oppBad ||
        new Set(k.traits).size !== k.traits.length ||
        !k.traits.every(t => SC.king.TRAITS[t]) ||
        !/^King \w+ the /.test(k.name) ||
        k.faith < 0 || k.faith > 100 ||
        ![k.goals.grow, k.goals.defend, k.goals.content]
          .every(g => g >= 5 && g <= 98)) {
      bad.push({ i, traits: k.traits, name: k.name });
    }
  }
  check('1000 kings: 3-5 traits, never an opposite pair, valid epithet/faith/goals',
        bad.length === 0, JSON.stringify(bad.slice(0, 3)));
  check('trait-count spread covers 3, 4 and 5',
        counts[3] > 100 && counts[4] > 100 && counts[5] > 100,
        JSON.stringify(counts));
  check('all 12 traits appear across 1000 kings', seenTraits.size === 12,
        [...seenTraits].sort().join(','));
  const a = SC.king.generate('424242'), b = SC.king.generate('424242');
  check('same seed -> same king (name + traits + faith)',
        a.name === b.name && a.traits.join() === b.traits.join() &&
        a.faith === b.faith, a.name + ' [' + a.traits.join(',') + ']');
  check('opposite pairs are exactly the declared four',
        SC.king.OPPOSITES.length === 4 &&
        SC.king.validTraitSet(['kind', 'cruel']) === false &&
        SC.king.validTraitSet(['greedy', 'generous']) === false &&
        SC.king.validTraitSet(['lazy', 'industrious']) === false &&
        SC.king.validTraitSet(['cautious', 'ambitious']) === false &&
        SC.king.validTraitSet(['kind', 'generous', 'pious']) === true);
}

// ---- 2) Behaviour divergence: same map, three forced kings, 4 days ----
console.log('\nBehaviour divergence (seed 777, 4 days each):');
function runKing(traits, seed, days) {
  const s = SC.economy.createGame(seed || '777');
  if (traits) {
    if (!SC.king.applyTraits(s, traits)) throw new Error('bad traits ' + traits);
  }
  SC.ai.fastForward(s, CFG.DAY_SECONDS * (days || 4));
  return {
    state: s,
    label: traits ? traits.join('+') : s.king.traits.join('+'),
    stock: { food: Math.floor(s.stock.food), wood: Math.floor(s.stock.wood),
              stone: Math.floor(s.stock.stone) },
    gathered: { ...s.stats.gathered },
    built: s.stats.built,
    buildings: s.buildings.map(b => b.type).join(','),
    decisions: s.king.decisions,
    decreeCounts: { ...s.king.decreeCounts },
    restDecrees: s.stats.restDecrees,
    rests: s.stats.rests,
    shrineVisits: s.king.shrineVisits,
    explored: s.explored.reduce((a, b) => a + b, 0),
    mood: s.king.mood, faith: Math.round(s.king.faith)
  };
}
const greedy = runKing(['greedy', 'paranoid', 'industrious']);
const kind = runKing(['kind', 'generous', 'pious']);
const lazy = runKing(['lazy', 'cautious', 'stubborn']);
for (const r of [greedy, kind, lazy]) {
  console.log(`  ${r.label}: stock f${r.stock.food} w${r.stock.wood} s${r.stock.stone}, ` +
    `gathered f${r.gathered.food} w${r.gathered.wood} s${r.gathered.stone}, ` +
    `built ${r.built} [${r.buildings}], decisions ${r.decisions} ` +
    `${JSON.stringify(r.decreeCounts)}, restDecrees ${r.restDecrees}, rests ${r.rests}, ` +
    `shrineVisits ${r.shrineVisits}, explored ${r.explored}, mood ${r.mood}, faith ${r.faith}`);
}
check('greedy+paranoid hoards far more stone than kind+generous',
      greedy.gathered.stone > kind.gathered.stone + 80 &&
      greedy.stock.stone > kind.stock.stone + 50,
      `gathered stone ${greedy.gathered.stone} vs ${kind.gathered.stone}`);
check('kind+generous+pious rests far more than greedy+paranoid',
      kind.restDecrees >= 3 && kind.rests > greedy.rests * 4,
      `restDecrees ${kind.restDecrees} vs ${greedy.restDecrees}, rests ${kind.rests} vs ${greedy.rests}`);
check('pious king visits the shrine far more than the greedy king',
      kind.shrineVisits >= greedy.shrineVisits + 3,
      `${kind.shrineVisits} vs ${greedy.shrineVisits}`);
check('lazy king decides far less often than industrious king',
      lazy.decisions * 2.5 < greedy.decisions, // Stage 5: diplomacy counsel adds decrees to both
      `${lazy.decisions} vs ${greedy.decisions} decisions in 4 days`);
check('industrious/paranoid king builds more (incl. watchtower) than lazy king',
      greedy.built > lazy.built &&
      greedy.buildings.includes('watchtower'),
      `built ${greedy.built} vs ${lazy.built}`);
check('all three villages stay fed (no death spiral from temperament)',
      [greedy, kind, lazy].every(r => r.stock.food > 40),
      [greedy, kind, lazy].map(r => r.stock.food).join('/'));

// Cruel vs kind pace/rest, ambitious scouting (extra divergence proof)
{
  const cruel = runKing(['cruel', 'warlike', 'ambitious']);
  console.log(`  ${cruel.label}: built ${cruel.built}, rests ${cruel.rests}, ` +
    `explored ${cruel.explored}, decisions ${cruel.decisions} ` +
    JSON.stringify(cruel.decreeCounts));
  check('cruel king allows zero rest breaks', cruel.rests === 0, 'rests=' + cruel.rests);
  check('ambitious king explores far more than lazy+cautious king',
        cruel.explored > lazy.explored + 150, // Stage 5: discovery lifts fog for every king;
        // v1.4: warlike kings spend early decrees raising the palisade,
        // so the exploration margin narrows (measured +226 tiles)
        `${cruel.explored} vs ${lazy.explored} tiles`);
}

// ---- 3) Sim sanity with natural (random-trait) kings ----
console.log('\nNatural kings (5 seeds x 4 days):');
for (const seed of ['11', '222', '3333', '44444', '555555']) {
  const r = runKing(null, seed);
  const s = r.state;
  const stuck = s.peasants.filter(p =>
    !Number.isFinite(p.x) || !Number.isFinite(p.y) || (!p.task && !p.idleReason));
  check(`seed ${seed} (${r.label}): gathers, builds, fed, decrees flow, nobody stuck`,
        r.gathered.food > 0 && r.gathered.wood > 0 && r.built >= 1 &&
        r.stock.food > 0 && r.decisions >= 5 && stuck.length === 0 &&
        s.buildings.some(b => b.type === 'farm' && b.done),
        `decisions ${r.decisions}, built ${r.built}, food ${r.stock.food}, mood ${r.mood}`);
  console.log(`  seed ${seed}: ${s.king.name} [${r.label}] day ${s.day}, ` +
    `stock f${r.stock.food} w${r.stock.wood} s${r.stock.stone}, built ${r.built}, ` +
    `decisions ${r.decisions}, shrine ${r.shrineVisits}, explored ${r.explored}`);
}

// Decree log lines carry a why; founding log names the traits.
{
  const s = SC.economy.createGame('777');
  SC.ai.fastForward(s, CFG.DAY_SECONDS * 2);
  const decreeLines = s.log.filter(e => e.kind === 'decree');
  check('decrees are logged with a why',
        decreeLines.length >= 3 &&
        decreeLines.every(e => /decrees: .+ — .+/.test(e.msg)),
        decreeLines.length + ' decree lines, e.g. "' +
          (decreeLines[0] ? decreeLines[0].msg : '') + '"');
  check('founding log announces king + traits',
        /takes the throne/.test(s.log[0].msg) &&
        s.king.traits.every(t =>
          s.log[0].msg.includes(SC.king.TRAITS[t].name.toLowerCase())),
        s.log[0].msg);
  check('version marker is v1.5 Living World', SC.VERSION === 'SHRINE & CROWN — Stage 6 · v1.5 Living World',
        SC.VERSION);
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
