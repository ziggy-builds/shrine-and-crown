/* SHRINE & CROWN — v1.1 Visual tests: animation mapping, frame clock,
   sprite sheets present, v1.0 save compatibility.
   Run: node tests/test_visual.js */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

globalThis.window = undefined;
for (const m of ['config.js', 'rng.js', 'mapgen.js', 'king.js', 'research.js',
                 'people.js', 'prayer.js', 'events.js', 'rivals.js',
                 'economy.js', 'ai.js', 'save.js', 'sound.js', 'render.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', m), 'utf8'),
                      { filename: m });
}
const SC = globalThis.SC, R = SC.render;
let passed = 0, failed = 0;
function ok(cond, label, extra) {
  if (cond) { passed++; console.log('  ok  ' + label); }
  else { failed++; console.log('FAIL  ' + label + (extra ? ' — ' + extra : '')); }
}

console.log('— version —');
ok(SC.VERSION === 'SHRINE & CROWN — Stage 6 · v1.1 Visual', 'v1.1 Visual marker', SC.VERSION);

console.log('— animation state mapping (every job) —');
const cases = [
  [{ task: { type: 'gather', phase: 'work', res: 'wood' } }, {}, 'char', 'chop'],
  [{ task: { type: 'gather', phase: 'work', res: 'stone' } }, {}, 'char', 'mine'],
  [{ task: { type: 'gather', phase: 'work', res: 'iron' } }, {}, 'char', 'mine'],
  [{ task: { type: 'gather', phase: 'work', res: 'gold' } }, {}, 'char', 'mine'],
  [{ task: { type: 'gather', phase: 'work', res: 'food' } }, {}, 'char', 'harvest'],
  [{ task: { type: 'farm', phase: 'work' } }, {}, 'char', 'harvest'],
  [{ task: { type: 'build', phase: 'work' } }, {}, 'char', 'build'],
  [{ task: { type: 'study', phase: 'work' } }, {}, 'char', 'pray'],
  [{ task: { type: 'guard', phase: 'work' } }, {}, 'militia', 'guard'],
  [{ task: { type: 'gather', phase: 'haul' }, moving: true, carry: { res: 'wood' } }, {}, 'char', 'carry'],
  [{ moving: true }, {}, 'char', 'walk'],
  [{ moving: true, carry: { res: 'food' } }, {}, 'char', 'carry'],
  [{}, {}, 'char', 'idle'],
  [{ job: 'Resting' }, {}, 'char', 'rest'],
  [{ job: 'Celebrating' }, {}, 'char', 'rest'],
  [{ sick: true }, {}, 'char', 'rest'],
  [{ militia: true, job: 'Soldier' }, {}, 'militia', 'guard'],
  [{ militia: true, job: 'Soldier', moving: true }, {}, 'militia', 'walk'],
  [{ militia: true, task: { type: 'gather', phase: 'work', res: 'wood' } }, {}, 'char', 'chop'],
  [{ isKing: true, action: 'shrine', actionPhase: 'wait', job: 'Praying at the shrine' }, {}, 'king', 'pray'],
  [{ isKing: true, moving: true }, {}, 'king', 'walk'],
  [{ isKing: true, job: 'Napping' }, {}, 'king', 'rest'],
  [{ isKing: true, job: 'Ruling' }, {}, 'king', 'idle'],
  [{ isRuler: true, moving: true }, { rivalAgent: { color: '#c9403d' } }, 'king', 'walk'],
  [{ moving: true }, { party: { kind: 'caravan', phase: 'travel' } }, 'char', 'carry'],
  [{}, { party: { kind: 'raid', phase: 'battling' } }, 'militia', 'fight'],
  [{ moving: true }, { party: { kind: 'army', phase: 'travel' } }, 'militia', 'walk'],
];
for (const [p, opts, sheet, anim] of cases) {
  const a = R.animFor(p, opts);
  ok(a.sheet === sheet && a.anim === anim,
     `${anim} on ${sheet}`, JSON.stringify(a));
}

console.log('— frame clock: pause freezes, time advances, phase spreads —');
ok(R.frameIndex('chop', 1.234, 0.3) === R.frameIndex('chop', 1.234, 0.3),
   'same clock = same frame (pause freezes)');
ok(R.frameIndex('walk', 0, 0) !== R.frameIndex('walk', 0.5, 0),
   'clock advance changes frame');
const seen = new Set();
for (let t = 0; t < 2; t += 0.05) seen.add(R.frameIndex('chop', t, 0));
ok(seen.size === 8, 'chop cycle visits all 8 frames', [...seen].join(','));
ok(R.frameIndex('walk', 0.2, 0) !== R.frameIndex('walk', 0.2, 0.5),
   'phase offset desyncs crowd');
for (const anim of Object.keys(R.ANIM_FPS))
  ok(R.ANIM_FPS[anim] <= 9, anim + ' fps capped (no 4x strobe base)');

console.log('— sprite sheets on disk + in bundle —');
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length };
}
const expect = { char: 10, king: 5, militia: 4 };
for (const [name, rows] of Object.entries(expect)) {
  const f = path.join(__dirname, '..', 'assets', 'sprites', name + '.png');
  ok(fs.existsSync(f), name + '.png exists');
  if (!fs.existsSync(f)) continue;
  const d = pngSize(f);
  ok(d.w % 8 === 0 && d.h === (d.w / 8) * rows,
     `${name} sheet is 8 cols x ${rows} rows (${d.w}x${d.h}, ${Math.round(d.bytes/1024)}KB)`);
}
for (const name of ['townhall','house','house2','shrine','farm','watchtower',
                    'tree','tree2','pine','rock','iron','gold']) {
  const f = path.join(__dirname, '..', 'assets', 'sprites', name + '.png');
  ok(fs.existsSync(f) && fs.statSync(f).size > 2000, name + '.png present');
}
const bundle = path.join(__dirname, '..', 'index.html');
if (fs.existsSync(bundle)) {
  const html = fs.readFileSync(bundle, 'utf8');
  for (const name of ['char', 'king', 'militia', 'house2', 'tree2'])
    ok(html.includes(name + ': "data:image/png;base64,'),
       'bundle embeds ' + name);
  ok(html.includes('v1.1 Visual'), 'bundle carries v1.1 marker');
  ok(html.length <= 1.45 * 1024 * 1024,
     'bundle <= ~1.4MB (' + Math.round(html.length / 1024) + 'KB)');
}

console.log('— v1.0 save still loads (visual-only change) —');
{
  const s = SC.economy.createGame('v10compat');
  s.prayer.autoPray = 'silent';
  SC.ai.fastForward(s, 2 * SC.CFG.DAY_SECONDS);
  const save = SC.save.serialize(s);
  save.gameVersion = 'SHRINE & CROWN — Stage 6 v1 · v1.0'; // as v1.0 wrote it
  const loaded = SC.save.deserialize(JSON.parse(JSON.stringify(save))).state;
  ok(!!loaded && loaded.day === s.day && loaded.peasants.length === s.peasants.length,
     'v1.0 save deserializes in v1.1');
  ok(loaded && loaded.peasants.every(p => R.animFor(p, {}).anim),
     'loaded people all map to an animation');
}

console.log(`\nVisual: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
