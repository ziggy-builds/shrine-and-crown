/* SHRINE & CROWN — v1.1 Visual tests: animation mapping, frame clock,
   sprite sheets present, v1.0 save compatibility.
   Run: node tests/test_visual.js */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const zlib = require('zlib');

globalThis.window = undefined;
for (const m of ['config.js', 'rng.js', 'mapgen.js', 'king.js', 'research.js',
                 'people.js', 'prayer.js', 'events.js', 'rivals.js', 'walls.js', 'living.js',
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
ok(SC.VERSION === 'SHRINE & CROWN — Stage 6 · v1.5 Living World', 'v1.5 Living World marker', SC.VERSION);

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
  ok(html.includes('v1.5 Living World'), 'bundle carries v1.4 marker');
  ok(html.length <= 1.65 * 1024 * 1024,
     'bundle <= ~1.65MB (' + Math.round(html.length / 1024) + 'KB)');
}


console.log('— feet baseline: nobody floats (v1.1.1 regression) —');
/* Minimal PNG alpha decoder (8-bit palette+tRNS and RGBA) so the
   test re-measures the actual sheets: if a re-render moves the
   feet, or someone re-anchors to the frame bottom, this fails. */
function pngAlpha(file) {
  const b = fs.readFileSync(file);
  let off = 8, w = 0, h = 0, colorType = 0, trns = null;
  const idat = [];
  while (off < b.length) {
    const len = b.readUInt32BE(off), type = b.toString('ascii', off + 4, off + 8);
    const data = b.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      if (data[8] !== 8) throw new Error('bit depth ' + data[8]);
      colorType = data[9];
    } else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : colorType === 3 ? 1 : 0;
  if (!bpp) throw new Error('color type ' + colorType);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp, px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = px.subarray(y * stride, (y + 1) * stride);
    const prev = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[x - bpp] : 0, bb = prev ? prev[x] : 0;
      const c = x >= bpp && prev ? prev[x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += bb;
      else if (f === 3) v += (a + bb) >> 1;
      else if (f === 4) {
        const pp = a + bb - c, pa = Math.abs(pp - a), pb = Math.abs(pp - bb), pc = Math.abs(pp - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? bb : c;
      }
      out[x] = v & 255;
    }
  }
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++)
    alpha[i] = colorType === 6 ? px[i * 4 + 3]
             : (trns && px[i] < trns.length ? trns[px[i]] : 255);
  return { w, h, alpha };
}
/* Measured feet/seat bottom (exclusive row in the 96px frame),
   from the v1.1 sheets. Standing 80, seated rest/pray 87. */
const FEET = {
  char: { idle: 80, walk: 81, carry: 81, chop: 80, mine: 80,
          harvest: 80, build: 80, fight: 80, rest: 87, pray: 87 },
  king: { idle: 80, walk: 81, pray: 87, rest: 87, cheer: 80 },
  militia: { idle: 80, walk: 81, fight: 80, guard: 82 }
};
for (const [sheet, anims] of Object.entries(FEET)) {
  const img = pngAlpha(path.join(__dirname, '..', 'assets', 'sprites', sheet + '.png'));
  for (const [anim, feet] of Object.entries(anims)) {
    ok(R.baselineFor(sheet, anim) === feet,
       `${sheet}/${anim} anchor = measured feet row ${feet}`,
       'anchor ' + R.baselineFor(sheet, anim));
    /* Contact proof from the pixels: in the central body band
       (x 34..62, tools at the sides excluded) the lowest opaque
       row across the cycle must reach the anchor (some frame
       plants its feet there) without the body sinking past it
       in the resting frames. Idle/rest/pray: every frame. */
    const row = R.SHEETS[sheet][anim], bottoms = [];
    for (let c = 0; c < 8; c++) {
      let bottom = 0;
      for (let y = 0; y < 96; y++)
        for (let x = 34; x < 62; x++)
          if (img.alpha[(row * 96 + y) * img.w + c * 96 + x] > 10) bottom = y + 1;
      bottoms.push(bottom);
    }
    const contact = Math.max(...bottoms);
    if (anim === 'idle' || anim === 'rest' || anim === 'pray' || anim === 'cheer')
      ok(bottoms.every(v => Math.abs(v - feet) <= 1),
         `${sheet}/${anim} every frame rests on row ${feet}`,
         'bottoms ' + bottoms.join(','));
    else if (anim === 'walk' || anim === 'carry')
      ok(contact === feet && Math.min(...bottoms) >= feet - 6,
         `${sheet}/${anim} contact frame plants at ${feet}, lift <= 6px`,
         'bottoms ' + bottoms.join(','));
    else /* work/fight/guard: tools may strike below the feet line,
            but the body must still plant at the anchor in-cycle */
      ok(bottoms.some(v => Math.abs(v - feet) <= 1),
         `${sheet}/${anim} body plants at row ${feet} in-cycle`,
         'bottoms ' + bottoms.join(','));
  }
}
/* Shadow geometry (round 2): feet anchor and shadow centre must
   derive from ONE ground point so they can never drift apart.
   The ellipse must overlap the feet: top well above the feet
   line (behind the ankles), bottom below it (toward viewer),
   centre lifted exactly centreLift*ry above the ground point.
   Round 1 centred a thin ellipse on the feet edge and the
   visible crescent below the boots still read as floating. */
{
  const groundY = 500;
  for (const tile of [22, 32, 56, 32 * 0.66]) { // phone, default, zoomed, child
    const s = R.personShadow(groundY, tile);
    const top = s.cy - s.ry, bottom = s.cy + s.ry;
    ok(Math.abs((groundY - s.cy) - R.PERSON_SHADOW.centreLift * s.ry) < 1e-9,
       `shadow centre offset = centreLift*ry at tile ${tile}`);
    ok(top < groundY - s.ry && bottom > groundY + s.ry * 0.4,
       `shadow pool overlaps feet at tile ${tile}`,
       `span ${top.toFixed(1)}..${bottom.toFixed(1)} vs feet ${groundY}`);
    ok(s.ry >= tile * 0.13,
       `shadow ry >= 0.13 tile at tile ${tile}`, 'ry ' + s.ry.toFixed(1));
  }
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'render.js'), 'utf8');
  ok(src.includes('personShadow(pbase, personTile)') &&
     src.includes('drawPerson(ctx, p, d, pcx, pbase,'),
     'feet anchor and shadow both derive from pbase (one ground point)');
  ok(!/pbase - 2/.test(src), 'no separate pbase offset remains');
}
/* World sprites: measured transparent pad below the base is ~2%
   of height (buildings also sink 0.12 tile into the ground), so
   they do not float; guard against a re-render changing that. */
for (const name of ['townhall','house','house2','shrine','farm','watchtower',
                    'tree','tree2','pine','rock','iron','gold']) {
  const img = pngAlpha(path.join(__dirname, '..', 'assets', 'sprites', name + '.png'));
  let bottom = 0;
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++)
      if (img.alpha[y * img.w + x] > 10) bottom = y + 1;
  ok((img.h - bottom) / img.h <= 0.035,
     name + ' base pad <= 3.5% (no float)',
     'pad ' + (img.h - bottom) + '/' + img.h);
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
