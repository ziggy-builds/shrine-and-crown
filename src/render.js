/* SHRINE & CROWN — render.js
   Canvas2D renderer: tiles, water, path wear, Blender sprites, fog,
   day/night tint, minimap. Browser only. */
(function () {
  'use strict';
  var SC = (typeof window !== 'undefined' ? window : globalThis).SC =
    (typeof window !== 'undefined' ? window : globalThis).SC || {};
  var CFG = SC.CFG, T = SC.T, N = SC.N;

  var images = {};
  // v1.3 realistic proportions, width in tiles (height follows
  // image aspect); anchor = bottom centre. Measured: a person is
  // ~1.08 tiles tall (68px of the 96px frame at 1.52-tile draw),
  // a house ~3.66 tiles with its door ~1.0 tile (person ≈ door),
  // town hall ~5.0, trees 2.8-3.2 (taller than houses' eaves,
  // shorter than the town hall). Legacy 96x96 saves draw at 0.55x
  // so old villages keep their geometry.
  var SPRITE_DRAW = {
    townhall: 5.4, house: 3.55, house2: 3.55, shrine: 3.8, farm: 6.4,
    watchtower: 2.6, granary: 3.5, sawmill: 5.2, smithy: 3.2,
    market: 5.4, tavern: 5.2, barracks: 5.2, well: 2.2, library: 3.6,
    stables: 5.6, mine: 4.9, quarry: 4.9, dock: 3.9, wagon: 3.5,
    tree: 2.35, tree2: 2.2, pine: 2.0,
    rock: 2.2, iron: 2.2, gold: 2.2,
    // v1.4 wall segments: one tile of footprint each; horizontal
    // runs overlap slightly so the ring reads continuous.
    // Draw widths measured by blender/make_walls.py (55.68px/tile,
    // matching the house sprite scale). N-S segments are narrow
    // and tall: modelled 1 tile deep so they stack up the grid.
    palisade_h: 1.131, palisade_v: 0.485, palisade_corner: 1.203,
    gate_h: 1.185, gate_v: 0.629, gate_h_open: 1.185,
    stonewall_h: 1.149, stonewall_v: 0.593, stonewall_corner: 1.311,
    stonegate_h: 1.239, stonegate_v: 0.700, stonegate_h_open: 1.239
  };
  var PERSON_DRAW = 1.52, KING_DRAW = 1.62;
  var drawScale = 1; // set per render() from the world's scale
  // v1.1 animated character sheets (KayKit, CC0 — see CREDITS.md).
  // 8 frames per row; row order fixed by blender/make_characters.py.
  var SHEETS = {
    char: { idle: 0, walk: 1, carry: 2, chop: 3, mine: 4, harvest: 5,
            build: 6, fight: 7, rest: 8, pray: 9 },
    king: { idle: 0, walk: 1, pray: 2, rest: 3, cheer: 4 },
    militia: { idle: 0, walk: 1, fight: 2, guard: 3 }
  };
  var ANIM_FPS = { idle: 5, walk: 9, carry: 8, chop: 7, mine: 7,
                   harvest: 6, build: 8, fight: 9, rest: 3, pray: 4,
                   cheer: 7, guard: 4 };
  // Feet baseline per animation, MEASURED from the sheet alpha:
  // in a 96px frame the standing feet bottom edge is row 80
  // (16px of transparent padding below) and the seated rest/pray
  // body rests at row 87. drawPerson anchors THIS row to the
  // person's single ground point (see PERSON_SHADOW below).
  // Tools striking below the baseline (axe/sickle/hammer) are in
  // front of the feet, so they correctly land below the feet
  // line. Guarded by tests/test_visual.js, which re-measures
  // the PNGs.
  var BASELINES = {
    char: { idle: 80, walk: 81, carry: 81, chop: 80, mine: 80,
            harvest: 80, build: 80, fight: 80, rest: 87, pray: 87 },
    king: { idle: 80, walk: 81, pray: 87, rest: 87, cheer: 80 },
    militia: { idle: 80, walk: 81, fight: 80, guard: 82 }
  };
  function baselineFor(sheet, anim) {
    var b = BASELINES[sheet];
    return (b && b[anim]) || 80;
  }
  // Ground contact (v1.1.1 round 2): ONE ground point per person.
  // The feet baseline anchors exactly on groundY, and the shadow
  // ellipse is derived from that same groundY — never a separate
  // offset. Round 1 centred a thin ellipse (ry = 0.096 tile) ON
  // the feet edge: its top half hid behind the boots and the
  // visible remainder was a detached crescent below the feet,
  // which still read as floating on Cat's phone. Now the shadow
  // is a pool the feet stand IN: centre lifted 0.45*ry above
  // groundY, ry = 0.143 tile, so the ellipse spans from
  // 1.45*ry above the feet (behind the ankles) to 0.55*ry
  // below them (toward the viewer) and overlaps the boots on
  // every side. tests/test_visual.js asserts this geometry.
  var PERSON_SHADOW = { rx: 0.34, ryRatio: 0.42, centreLift: 0.45 };
  function personShadow(groundY, personTile) {
    var rx = personTile * PERSON_SHADOW.rx;
    var ry = rx * PERSON_SHADOW.ryRatio;
    return { cy: groundY - ry * PERSON_SHADOW.centreLift, rx: rx, ry: ry };
  }
  // Tunic palette for our own people (banner colours tint rivals).
  var TUNICS = ['#c9403d', '#3d6fc9', '#3da35d', '#8a5a2b'];

  // Which animation a person should be playing, from real task state.
  // Pure (no DOM) so tests can drive it. opts: {party, rivalAgent}.
  function animFor(p, opts) {
    opts = opts || {};
    var party = opts.party;
    if (party) {
      if (party.phase === 'battling' || party.phase === 'sieging')
        return { sheet: 'militia', anim: 'fight' };
      if (party.kind === 'caravan') return { sheet: 'char', anim: 'carry' };
      return { sheet: 'militia', anim: 'walk' };
    }
    if (p.isKing || p.isRuler) {
      var praying = (p.action === 'shrine' || p.action === 'prayer') &&
                    p.actionPhase === 'wait' ||
                    /Praying/.test(p.job || '');
      if (praying && !p.moving) return { sheet: 'king', anim: 'pray' };
      if (p.moving) return { sheet: 'king', anim: 'walk' };
      if (p.job === 'Napping') return { sheet: 'king', anim: 'rest' };
      if (p.job === 'Celebrating') return { sheet: 'king', anim: 'cheer' };
      return { sheet: 'king', anim: 'idle' };
    }
    var t = p.task;
    if (t && t.phase === 'work') {
      if (t.type === 'gather')
        return { sheet: 'char', anim: t.res === 'wood' ? 'chop'
               : t.res === 'food' ? 'harvest' : 'mine' };
      if (t.type === 'farm') return { sheet: 'char', anim: 'harvest' };
      if (t.type === 'hunt') return { sheet: 'char', anim: 'fight' };
      if (t.type === 'fish') return { sheet: 'char', anim: 'harvest' };
      if (t.type === 'mine') return { sheet: 'char', anim: 'mine' };
      if (t.type === 'build' || t.type === 'wall')
        return { sheet: 'char', anim: 'build' };
      if (t.type === 'guard') return { sheet: 'militia', anim: 'guard' };
      if (t.type === 'study') return { sheet: 'char', anim: 'pray' };
    }
    if (p.militia && (p.job === 'Soldier' || (t && t.type === 'guard')))
      return { sheet: 'militia', anim: p.moving ? 'walk' : 'guard' };
    if (t && t.phase === 'haul') return { sheet: 'char', anim: 'carry' };
    if (p.moving) return { sheet: p.militia ? 'militia' : 'char',
                           anim: p.carry ? 'carry' : 'walk' };
    if (p.sick || p.job === 'Resting' || p.job === 'Celebrating' ||
        (t && (t.type === 'rest' || t.type === 'home' || t.type === 'child')))
      return { sheet: 'char', anim: 'rest' };
    if (p.status === 'marching') return { sheet: 'char', anim: 'fight' };
    return { sheet: p.militia ? 'militia' : 'char', anim: 'idle' };
  }
  // Frame index from the animation clock (seconds). Phase offsets stop
  // a crowd moving in lockstep; pause = clock frozen = frame frozen.
  function frameIndex(anim, clock, phase) {
    var fps = ANIM_FPS[anim] || 6;
    return Math.floor(clock * fps + (phase || 0) * 8) % 8;
  }
  function tunicFor(p, opts) {
    opts = opts || {};
    if (opts.party) return opts.party.color;
    if (opts.rivalAgent) return opts.rivalAgent.color;
    if (p.isKing) return null; // royal purple as rendered
    if (p.job === 'Newcomer') return '#2b9db3';
    return TUNICS[Math.abs((p.id || 0) * 7 + 1) % TUNICS.length];
  }

  // ---- runtime tunic recolour: hue-rotate the rendered hood/tunic ----
  var tintCache = {};
  function hexHsv(hex) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6; if (h < 0) h += 1;
    }
    return { h: h, s: mx ? d / mx : 0, v: mx };
  }
  function tintedSheet(name, hex) {
    var img = images[name];
    if (!img || !img.naturalWidth || !hex) return img;
    var key = name + '|' + hex;
    if (tintCache[key]) return tintCache[key];
    // Base sheets: char/militia rendered red, king rendered purple.
    var baseHue = name === 'king' ? 0.75 : 0.0;
    var target = hexHsv(hex);
    if (Math.abs(target.h - baseHue) < 0.03 && target.s > 0.3) {
      tintCache[key] = img; return img;
    }
    try {
      var c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      var cx = c.getContext('2d');
      cx.drawImage(img, 0, 0);
      var data = cx.getImageData(0, 0, c.width, c.height);
      var px = data.data;
      for (var i = 0; i < px.length; i += 4) {
        if (px[i + 3] < 40) continue;
        var r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
        if (!d || mx < 0.12) continue;
        var sat = d / mx;
        if (sat < 0.32) continue;
        var h;
        if (mx === r) h = ((g - b) / d) % 6;
        else if (mx === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h /= 6; if (h < 0) h += 1;
        var dh = Math.abs(h - baseHue);
        if (dh > 0.5) dh = 1 - dh;
        if (dh > 0.055) continue; // not tunic cloth (skin/tools/gold safe)
        var ns = Math.min(1, sat * (0.35 + target.s));
        var v = mx, f = target.h * 6, ii = Math.floor(f) % 6,
            fr = f - Math.floor(f);
        var pp = v * (1 - ns), qq = v * (1 - ns * fr),
            tt = v * (1 - ns * (1 - fr)), rgb;
        if (ii === 0) rgb = [v, tt, pp]; else if (ii === 1) rgb = [qq, v, pp];
        else if (ii === 2) rgb = [pp, v, tt]; else if (ii === 3) rgb = [pp, qq, v];
        else if (ii === 4) rgb = [tt, pp, v]; else rgb = [v, pp, qq];
        px[i] = rgb[0] * 255; px[i + 1] = rgb[1] * 255; px[i + 2] = rgb[2] * 255;
      }
      cx.putImageData(data, 0, 0);
      tintCache[key] = c;
      return c;
    } catch (e) { tintCache[key] = img; return img; }
  }
  function loadSprites(done) {
    var names = Object.keys(SC.SPRITES || {});
    var left = names.length;
    if (!left) { done(); return; }
    names.forEach(function (name) {
      var img = new Image();
      img.onload = img.onerror = function () { if (--left === 0) done(); };
      img.src = SC.SPRITES[name];
      images[name] = img;
    });
  }

  var GRASS = ['#5ea346', '#61a549', '#5ca144', '#63a74a', '#5fa447'];
  var FERTILE = ['#4e8c39', '#508e3b', '#4c8a38'];
  var SAND = ['#cdb276', '#d2b87c', '#c9ae70'];

  function drawSprite(ctx, name, cx, baseY, tilePx) {
    var img = images[name];
    if (!img || !img.naturalWidth) return;
    var w = (SPRITE_DRAW[name] || 1) * tilePx * drawScale;
    var h = w * img.naturalHeight / img.naturalWidth;
    ctx.drawImage(img, cx - w / 2, baseY - h, w, h);
  }
  function drawPerson(ctx, p, opts, cx, baseY, tilePx, clock, flip) {
    var a = animFor(p, opts);
    var img = tintedSheet(a.sheet, tunicFor(p, opts));
    if (!img || !img.naturalWidth && !img.width) return a;
    var fw = (img.naturalWidth || img.width) / 8;
    var rows = Object.keys(SHEETS[a.sheet]).length;
    var fh = (img.naturalHeight || img.height) / rows;
    var frame = frameIndex(a.anim, clock, ((p.id || 0) % 13) / 13);
    var w = tilePx * (p.isKing || p.isRuler ? KING_DRAW : PERSON_DRAW);
    // baseY is the ground point: the measured feet row lands
    // exactly on it, at any zoom or child scale.
    var destY = baseY - baselineFor(a.sheet, a.anim) / 96 * w;
    ctx.save();
    if (flip < 0) { ctx.translate(cx, 0); ctx.scale(-1, 1); ctx.translate(-cx, 0); }
    ctx.drawImage(img, frame * fw, SHEETS[a.sheet][a.anim] * fh, fw, fh,
                  cx - w / 2, destY, w, w);
    ctx.restore();
    return a;
  }

  // ---- work particles (pooled, capped, sim-clock driven) ----
  var particles = [];
  var PARTICLE_STYLE = {
    chop: ['#a9743c', '#7c5226', '#c99a5b'],
    mine: ['#9aa0a8', '#c8ccd2', '#e8a33d'],
    harvest: ['#e8c33d', '#d9a83d', '#8fce62'],
    build: ['#c9a86a', '#e8d9a8', '#ffffff'],
    walk: ['rgba(200,180,140,0.5)'],
    carry: ['rgba(200,180,140,0.5)'],
    fight: ['#e8e8f0', '#ffd34d']
  };
  function spawnParticles(anim, wx, wy, dt, rateMul) {
    var style = PARTICLE_STYLE[anim];
    if (!style || dt <= 0 || particles.length > 160) return;
    var rate = (anim === 'walk' || anim === 'carry' ? 2.2 : 7) * rateMul;
    if (Math.random() > rate * dt) return;
    var n = anim === 'walk' || anim === 'carry' ? 1 : 2;
    for (var i = 0; i < n; i++) {
      particles.push({
        x: wx + (Math.random() - 0.5) * 14, y: wy - Math.random() * 10,
        vx: (Math.random() - 0.5) * 46, vy: -18 - Math.random() * 38,
        life: 0, ttl: 0.4 + Math.random() * 0.35,
        size: 1.6 + Math.random() * 2.2,
        color: style[(Math.random() * style.length) | 0],
        dust: anim === 'walk' || anim === 'carry'
      });
    }
  }
  function stepParticles(ctx, sx, sy, zoom, dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var q = particles[i];
      q.life += dt;
      if (q.life >= q.ttl) { particles.splice(i, 1); continue; }
      q.x += q.vx * dt; q.y += q.vy * dt;
      if (!q.dust) q.vy += 190 * dt;
      var a = 1 - q.life / q.ttl;
      ctx.globalAlpha = a * 0.9;
      ctx.fillStyle = q.color;
      var s = Math.max(1.2, q.size * zoom);
      ctx.fillRect(sx(q.x) - s / 2, sy(q.y) - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }
  function shadow(ctx, cx, cy, rx, ryRatio) {
    ctx.fillStyle = 'rgba(20,40,16,0.32)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, rx * (ryRatio || 0.32), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cached 1px-per-tile base map (terrain+nodes+fog) for the
  // whole-region zoom and the minimap: drawing 83k tiles per
  // frame at tilePx<6 would crawl. Rebuilt when fog lifts or
  // every 2s (node depletion).
  var baseCache = { canvas: null, explored: -1, at: 0, map: null };
  var BASE_RGB = [[93,162,68],[76,138,56],[53,116,184],[217,194,132]];
  function baseMap(state, nowMs) {
    var m = state.map;
    if (baseCache.map === m && baseCache.canvas &&
        baseCache.explored === state.exploredCount &&
        nowMs - baseCache.at < 2000) return baseCache.canvas;
    var cv = baseCache.canvas;
    if (!cv || cv.width !== m.w || cv.height !== m.h) {
      cv = document.createElement('canvas');
      cv.width = m.w; cv.height = m.h;
      baseCache.canvas = cv;
    }
    var bctx = cv.getContext('2d');
    var img = bctx.createImageData(m.w, m.h), px = img.data;
    for (var i = 0; i < m.w * m.h; i++) {
      var o = i * 4;
      if (!state.explored[i]) { px[o] = 13; px[o+1] = 20; px[o+2] = 32; }
      else if (m.node[i] === N.TREE || m.node[i] === N.PINE) {
        px[o] = 46; px[o+1] = 107; px[o+2] = 38;
      } else if (m.node[i] !== N.NONE) {
        px[o] = 139; px[o+1] = 144; px[o+2] = 150;
      } else {
        var c = BASE_RGB[m.terrain[i]] || BASE_RGB[0];
        px[o] = c[0]; px[o+1] = c[1]; px[o+2] = c[2];
      }
      px[o+3] = 255;
    }
    bctx.putImageData(img, 0, 0);
    baseCache.explored = state.exploredCount;
    baseCache.at = nowMs; baseCache.map = m;
    return cv;
  }
  var animClock = 0, lastSimTime = null, lastNowMs = null;
  var ANIMAL_ROW = { deer: 0, boar: 1, rabbit: 2, wolf: 3, horse: 4,
                     cow: 5, sheep: 6, chicken: 7 };
  // v1.6: ~20% larger so livestock reads at phone zoom (chickens
  // were specks); still well under person height for small stock.
  var ANIMAL_SIZE = { deer: 1.8, boar: 1.35, rabbit: 0.95, wolf: 1.45,
                      horse: 1.95, cow: 1.85, sheep: 1.25, chicken: 0.9 };
  function drawAnimal(ctx, a, tilePx, sx, sy) {
    var img = images.animals;
    var cx = sx(a.x), groundY = sy(a.y + 4);
    var size = (ANIMAL_SIZE[a.kind] || 1) * tilePx * drawScale;
    ctx.save();
    ctx.fillStyle = 'rgba(30,40,20,0.42)';
    ctx.beginPath();
    ctx.ellipse(cx, groundY - size * 0.035, size * 0.42,
                size * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (!img || !img.naturalWidth) {
      ctx.font = Math.round(size * 0.8) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText({ deer: '🦌', boar: '🐗', rabbit: '🐇', wolf: '🐺',
                     horse: '🐴', cow: '🐄', sheep: '🐑',
                     chicken: '🐔' }[a.kind] || '🐾', cx, groundY);
      return;
    }
    var fw = img.naturalWidth / 4, fh = img.naturalHeight / 8;
    // Idle variety: graze/alert alternate on a per-animal rhythm.
    var idleCol = (Math.floor(animClock / 3.2 + (a.phase || 0) * 5) % 3 === 0)
      ? 3 : 2;
    var col = a.moving ? (Math.floor(animClock * 7 + a.phase * 4) % 2)
            : a.state === 'graze' ? idleCol : 3;
    var hop = (a.kind === 'rabbit' || a.kind === 'chicken') && a.moving
      ? Math.abs(Math.sin(animClock * 9 + (a.phase || 0) * 6)) * size * 0.10 : 0;
    var row = ANIMAL_ROW[a.kind] || 0;
    var dw = size * 1.333, dh = size;
    ctx.save();
    if ((a.facing || 1) < 0) {
      ctx.translate(cx, 0); ctx.scale(-1, 1); ctx.translate(-cx, 0);
    }
    ctx.drawImage(img, col * fw, row * fh, fw, fh,
                  cx - dw / 2, groundY - dh * 0.94 - hop, dw, dh);
    ctx.restore();
  }
  function render(ctx, view, state, cam, selected, nowMs) {
    // Animation clock: follows sim time (pause freezes frames) but is
    // capped at 1.7x real time so 4x speed doesn't strobe.
    if (lastSimTime !== null && lastNowMs !== null) {
      var simDt = Math.max(0, state.time - lastSimTime);
      var realDt = Math.max(0, Math.min(0.1, (nowMs - lastNowMs) / 1000));
      var animDt = Math.min(simDt, realDt * 1.7 + 0.001);
      animClock += animDt;
    } else animDt = 0;
    lastSimTime = state.time; lastNowMs = nowMs;
    var m = state.map, TILE = CFG.TILE;
    var zoom = cam.zoom, tilePx = TILE * zoom;
    drawScale = SC.scaleOf(state) === 1 ? 0.55 : 1;
    var lowZoom = tilePx < 6;
    ctx.fillStyle = '#0d1420';
    ctx.fillRect(0, 0, view.w, view.h);
    var x0 = Math.max(0, Math.floor((cam.x - view.w / 2 / zoom) / TILE) - 1);
    var y0 = Math.max(0, Math.floor((cam.y - view.h / 2 / zoom) / TILE) - 1);
    var x1 = Math.min(m.w - 1, Math.ceil((cam.x + view.w / 2 / zoom) / TILE) + 1);
    var y1 = Math.min(m.h - 1, Math.ceil((cam.y + view.h / 2 / zoom) / TILE) + 1);
    function sx(wx) { return (wx - cam.x) * zoom + view.w / 2; }
    function sy(wy) { return (wy - cam.y) * zoom + view.h / 2; }
    var time = nowMs / 1000;
    // v1.6 label declutter: first label wins, overlapping
    // non-essential labels are skipped this frame.
    var labelRects = [];
    function labelFree(x, y, w, h, force) {
      if (!force) for (var li = 0; li < labelRects.length; li++) {
        var r = labelRects[li];
        if (x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y)
          return false;
      }
      labelRects.push({ x: x, y: y, w: w, h: h });
      return true;
    }
    var season = state.season || 'Spring';
    var nightFrac = state.dayFrac < 0.22
      ? (0.22 - state.dayFrac) / 0.22
      : state.dayFrac > 0.78 ? (state.dayFrac - 0.78) / 0.22 : 0;

    // ---- terrain ----
    if (lowZoom) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(baseMap(state, nowMs), sx(0), sy(0),
                    m.w * tilePx, m.h * tilePx);
      ctx.imageSmoothingEnabled = true;
    }
    for (var ty = y0; !lowZoom && ty <= y1; ty++)
    for (var tx = x0; tx <= x1; tx++) {
      var i = ty * m.w + tx;
      if (!state.explored[i]) continue;
      var px = sx(tx * TILE), py = sy(ty * TILE);
      var v = m.variant[i];
      var terr = m.terrain[i];
      if (terr === T.WATER) {
        ctx.fillStyle = (v % 4 === 0) ? '#3a7fc0' : '#3472b2';
        ctx.fillRect(px - 0.5, py - 0.5, tilePx + 1, tilePx + 1);
        // animated shimmer: two drifting sparkle dashes per tile
        ctx.fillStyle = 'rgba(210,240,255,0.5)';
        for (var wv = 0; wv < (tilePx > 24 ? 2 : 1); wv++) {
          var phase = (v * 37 + wv * 53) % 100 / 100;
          var drift = (time * 0.12 + phase) % 1;
          var wy2 = py + tilePx * (0.2 + 0.55 * ((v >> (wv * 3)) % 5) / 5);
          ctx.fillRect(px + tilePx * (0.08 + drift * 0.55), wy2,
                       tilePx * 0.3, Math.max(1, tilePx * 0.045));
        }
        // foam edge where water meets land (north/west checks are enough
        // at this scale and keep the loop cheap)
        ctx.fillStyle = 'rgba(230,248,255,0.55)';
        if (ty > 0 && m.terrain[i - m.w] !== T.WATER)
          ctx.fillRect(px, py, tilePx, Math.max(1.4, tilePx * 0.07));
        if (tx > 0 && m.terrain[i - 1] !== T.WATER)
          ctx.fillRect(px, py, Math.max(1.4, tilePx * 0.07), tilePx);
      } else {
        ctx.fillStyle = terr === T.FERTILE ? FERTILE[v % 3]
                      : terr === T.SAND ? SAND[v % 3] : GRASS[v % 5];
        ctx.fillRect(px - 0.5, py - 0.5, tilePx + 1, tilePx + 1);
        if (season === 'Winter' && terr !== T.SAND && v % 3 === 0) {
          // patchy snow dusting, heavier in hollows (by variant);
          // sparse + soft so it doesn't read as polka dots
          ctx.fillStyle = 'rgba(238,246,255,' +
            (0.16 + (v % 5) * 0.035).toFixed(2) + ')';
          ctx.beginPath();
          ctx.ellipse(px + tilePx * (0.25 + (v % 5) * 0.13),
                      py + tilePx * (0.4 + (v % 3) * 0.18),
                      tilePx * 0.34, tilePx * 0.22, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (season === 'Autumn' && terr === T.GRASS && v % 4 === 0) {
          ctx.fillStyle = 'rgba(200,120,40,0.20)';
          ctx.beginPath();
          ctx.ellipse(px + tilePx * 0.5, py + tilePx * 0.6,
                      tilePx * 0.4, tilePx * 0.28, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        if (terr === T.FERTILE && tilePx > 14) {
          ctx.fillStyle = 'rgba(255,230,120,0.32)';
          for (var s = 0; s < 2; s++) {
            var gx = px + tilePx * (((v >> (s * 2)) % 7) / 8 + 0.1);
            var gy = py + tilePx * (((v >> (s * 2 + 1)) % 7) / 8 + 0.1);
            ctx.fillRect(gx, gy, 2, 3);
          }
        } else if (terr === T.GRASS && tilePx > 18) {
          // deterministic scatter: tufts, flowers, bushes (by variant)
          var hx = ((v * 2654435761) >>> 8) % 100 / 100;
          var hy = ((v * 40503) >>> 4) % 100 / 100;
          if (v % 6 === 0) { // grass tuft: three blades
            ctx.strokeStyle = 'rgba(38,96,32,0.75)';
            ctx.lineWidth = Math.max(1, tilePx * 0.045);
            ctx.beginPath();
            for (var bl = -1; bl <= 1; bl++) {
              var bx2 = px + tilePx * (0.2 + hx * 0.6) + bl * tilePx * 0.07;
              var by2 = py + tilePx * (0.35 + hy * 0.5);
              ctx.moveTo(bx2, by2);
              ctx.lineTo(bx2 + bl * tilePx * 0.05, by2 - tilePx * 0.22);
            }
            ctx.stroke();
          }
          if (v % 9 === 0) { // flowers
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(px + tilePx * (0.25 + hx * 0.4), py + tilePx * (0.3 + hy * 0.4), 2.4, 2.4);
            ctx.fillStyle = '#ffd34d';
            ctx.fillRect(px + tilePx * (0.55 + hx * 0.3), py + tilePx * (0.55 + hy * 0.3), 2.4, 2.4);
            ctx.fillStyle = '#ff9ecb';
            ctx.fillRect(px + tilePx * (0.4 + hy * 0.4), py + tilePx * (0.65 + hx * 0.25), 2.2, 2.2);
          }
          if (v % 31 === 0) { // bush blob
            ctx.fillStyle = '#3f7d33';
            ctx.beginPath();
            ctx.ellipse(px + tilePx * (0.3 + hx * 0.4), py + tilePx * (0.45 + hy * 0.35),
                        tilePx * 0.24, tilePx * 0.17, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#4c9440';
            ctx.beginPath();
            ctx.ellipse(px + tilePx * (0.24 + hx * 0.4), py + tilePx * (0.38 + hy * 0.35),
                        tilePx * 0.15, tilePx * 0.11, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (terr === T.SAND && tilePx > 16 && v % 6 === 0) {
          ctx.fillStyle = 'rgba(150,130,95,0.7)';
          ctx.beginPath();
          ctx.ellipse(px + tilePx * 0.4, py + tilePx * 0.55,
                      tilePx * 0.1, tilePx * 0.06, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      var wear = state.wear[i];
      if (wear > 0.03 && terr !== T.WATER) {
        ctx.fillStyle = 'rgba(205,172,112,' + Math.min(0.16, wear * 0.18).toFixed(2) + ')';
        ctx.beginPath();
        ctx.ellipse(px + tilePx / 2, py + tilePx / 2, tilePx * 0.50, tilePx * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ---- planned streets + plaza (v1.2 village planner) ----
    // Dirt streets the planner sites buildings against: plaza in front
    // of each town hall, main street south, cross street, plus a worn
    // door path from every building toward its street.
    if (SC.ai && SC.ai.villageLayout && tilePx > 10 && !lowZoom) {
      for (var vi = 0; vi <= (state.rivals || []).length; vi++) {
        var layout = SC.ai.villageLayout(state, vi);
        var drawStreetTile = function (tx2, ty2, plazaTile) {
          if (tx2 < x0 || tx2 > x1 || ty2 < y0 || ty2 > y1) return;
          var ii = ty2 * m.w + tx2;
          if (!state.explored[ii] || m.terrain[ii] === T.WATER) return;
          var px2 = sx(tx2 * TILE), py2 = sy(ty2 * TILE);
          var hv = m.variant[ii];
          // v1.6 paving: plaza gets checker flagstones, streets a
          // worn centre with cobble joints — no more flat slabs.
          if (plazaTile) {
            ctx.fillStyle = ((tx2 + ty2) % 2 === 0) ? '#cdb07a' : '#c2a468';
          } else {
            ctx.fillStyle = '#bd9c5f';
          }
          ctx.fillRect(px2 - 0.5, py2 - 0.5, tilePx + 1, tilePx + 1);
          if (tilePx > 15) {
            ctx.strokeStyle = plazaTile ? 'rgba(110,84,44,0.32)'
                                        : 'rgba(110,84,44,0.18)';
            ctx.lineWidth = Math.max(1, tilePx * 0.035);
            ctx.beginPath();
            ctx.moveTo(px2, py2 + tilePx * 0.5);
            ctx.lineTo(px2 + tilePx, py2 + tilePx * 0.5);
            var jointX = px2 + tilePx * ((hv % 3) / 3 + 0.17);
            ctx.moveTo(jointX, py2); ctx.lineTo(jointX, py2 + tilePx * 0.5);
            var jointX2 = px2 + tilePx * (((hv >> 3) % 3) / 3 + 0.17);
            ctx.moveTo(jointX2, py2 + tilePx * 0.5);
            ctx.lineTo(jointX2, py2 + tilePx);
            ctx.stroke();
            // centre wear where feet and carts actually pass
            ctx.fillStyle = 'rgba(226,204,152,0.20)';
            ctx.beginPath();
            ctx.ellipse(px2 + tilePx / 2, py2 + tilePx / 2,
                        tilePx * 0.34, tilePx * 0.26, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = 'rgba(120,92,52,0.35)';
          ctx.fillRect(px2 + tilePx * ((hv % 5) / 6 + 0.1),
                       py2 + tilePx * (((hv >> 3) % 5) / 6 + 0.1),
                       Math.max(1.5, tilePx * 0.09), Math.max(1.5, tilePx * 0.09));
          // Edge stones where street meets grass; plank terminus
          // where a street runs into water (jetty posts + boards).
          var dirs = [[1,0],[-1,0],[0,1],[0,-1]];
          for (var di = 0; di < 4; di++) {
            var nx2 = tx2 + dirs[di][0], ny2 = ty2 + dirs[di][1];
            if (nx2 < 0 || ny2 < 0 || nx2 >= m.w || ny2 >= m.h) continue;
            var nk = nx2 + ',' + ny2;
            if (layout.street[nk] || layout.plaza[nk]) continue;
            var ni2 = ny2 * m.w + nx2;
            if (m.terrain[ni2] === T.WATER) {
              ctx.fillStyle = '#8a6a42';
              if (dirs[di][1] === 1)
                ctx.fillRect(px2 + tilePx * 0.08, py2 + tilePx * 0.82,
                             tilePx * 0.84, tilePx * 0.18);
              else if (dirs[di][1] === -1)
                ctx.fillRect(px2 + tilePx * 0.08, py2,
                             tilePx * 0.84, tilePx * 0.18);
              else if (dirs[di][0] === 1)
                ctx.fillRect(px2 + tilePx * 0.82, py2 + tilePx * 0.08,
                             tilePx * 0.18, tilePx * 0.84);
              else
                ctx.fillRect(px2, py2 + tilePx * 0.08,
                             tilePx * 0.18, tilePx * 0.84);
            } else if (tilePx > 15 && !state.blocked[ni2]) {
              ctx.fillStyle = 'rgba(140,128,108,0.85)';
              var ex = dirs[di][0] === 1 ? px2 + tilePx * 0.92
                     : dirs[di][0] === -1 ? px2 : px2 + tilePx * 0.42;
              var ey = dirs[di][1] === 1 ? py2 + tilePx * 0.92
                     : dirs[di][1] === -1 ? py2 : py2 + tilePx * 0.42;
              ctx.fillRect(ex, ey, Math.max(2, tilePx * 0.09),
                           Math.max(2, tilePx * 0.09));
            }
          }
        };
        Object.keys(layout.plaza).forEach(function (k) {
          var p2 = k.split(','); drawStreetTile(+p2[0], +p2[1], true);
        });
        Object.keys(layout.street).forEach(function (k) {
          var p2 = k.split(','); drawStreetTile(+p2[0], +p2[1], false);
        });
        // v1.5 layout v2: narrower side lanes (inset dirt), garden
        // plots behind the houses with fence posts, plaza paving.
        if (layout.lane) Object.keys(layout.lane).forEach(function (k) {
          var p2 = k.split(','), lx = +p2[0], ly = +p2[1];
          if (lx < x0 || lx > x1 || ly < y0 || ly > y1) return;
          var li = ly * m.w + lx;
          if (!state.explored[li] || m.terrain[li] === T.WATER ||
              layout.street[k] || layout.plaza[k]) return;
          ctx.fillStyle = 'rgba(189,156,95,0.45)';
          ctx.fillRect(sx(lx * TILE) + tilePx * 0.16,
                       sy(ly * TILE) + tilePx * 0.16,
                       tilePx * 0.68, tilePx * 0.68);
        });
        if (layout.garden) Object.keys(layout.garden).forEach(function (k) {
          var p2 = k.split(','), gx2 = +p2[0], gy2 = +p2[1];
          if (gx2 < x0 || gx2 > x1 || gy2 < y0 || gy2 > y1) return;
          var gi = gy2 * m.w + gx2;
          if (!state.explored[gi] || m.terrain[gi] === T.WATER ||
              m.node[gi] !== N.NONE || state.blocked[gi] ||
              layout.street[k] || layout.plaza[k] ||
              (layout.lane && layout.lane[k])) return;
          ctx.fillStyle = 'rgba(94,143,62,0.55)';
          ctx.fillRect(sx(gx2 * TILE) + tilePx * 0.08,
                       sy(gy2 * TILE) + tilePx * 0.08,
                       tilePx * 0.84, tilePx * 0.84);
          ctx.fillStyle = 'rgba(70,110,45,0.8)';
          for (var gr = 0; gr < 3; gr++)
            ctx.fillRect(sx(gx2 * TILE) + tilePx * (0.18 + gr * 0.3),
                         sy(gy2 * TILE) + tilePx * 0.18,
                         Math.max(1.5, tilePx * 0.07), tilePx * 0.64);
          // flower dots along the rows
          var gcols = ['#ff9ecb', '#ffd34d', '#ffffff'];
          for (var gf = 0; gf < 3; gf++) {
            ctx.fillStyle = gcols[(gx2 + gy2 + gf) % 3];
            ctx.fillRect(sx(gx2 * TILE) + tilePx * (0.2 + gf * 0.28),
                         sy(gy2 * TILE) + tilePx * (0.3 + ((gx2 + gf) % 3) * 0.22),
                         Math.max(1.8, tilePx * 0.07),
                         Math.max(1.8, tilePx * 0.07));
          }
          ctx.fillStyle = 'rgba(120,84,44,0.9)';
          [[0.06,0.06],[0.9,0.06],[0.06,0.9],[0.9,0.9]].forEach(function (c2) {
            ctx.fillRect(sx(gx2 * TILE) + tilePx * c2[0],
                         sy(gy2 * TILE) + tilePx * c2[1],
                         Math.max(1.5, tilePx * 0.08),
                         Math.max(1.5, tilePx * 0.08));
          });
        });
        // Door paths: worn dirt from each front door, two tiles south.
        SC.buildings.list(state, vi).forEach(function (b) {
          if (b.type === 'farm') return;
          var doorX = b.x + Math.floor(b.w / 2);
          for (var step = 0; step < 2 * (SC.scaleOf(state)); step++) {
            var dty = b.y + b.h + step;
            if (doorX < x0 || doorX > x1 || dty < y0 || dty > y1) continue;
            var di2 = dty * m.w + doorX;
            if (!state.explored[di2] || m.terrain[di2] === T.WATER) continue;
            ctx.fillStyle = 'rgba(201,168,106,' + (step === 0 ? 0.85 : 0.45) + ')';
            ctx.beginPath();
            ctx.ellipse(sx((doorX + 0.5) * TILE), sy((dty + 0.5) * TILE),
                        tilePx * 0.42, tilePx * 0.30, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        });
        // v1.6 plaza dressing: banner poles + lamps at plaza
        // corners, market stalls/crates when a market stands.
        if (tilePx > 15) {
          if (!layout._plazaBounds) {
            var pb = { minX: 1e9, minY: 1e9, maxX: -1, maxY: -1 };
            Object.keys(layout.plaza).forEach(function (k) {
              var pp = k.split(',');
              pb.minX = Math.min(pb.minX, +pp[0]);
              pb.maxX = Math.max(pb.maxX, +pp[0]);
              pb.minY = Math.min(pb.minY, +pp[1]);
              pb.maxY = Math.max(pb.maxY, +pp[1]);
            });
            layout._plazaBounds = pb;
          }
          var minX = layout._plazaBounds.minX,
              minY = layout._plazaBounds.minY,
              maxX = layout._plazaBounds.maxX,
              maxY = layout._plazaBounds.maxY;
          if (maxX >= 0 && maxX >= x0 - 2 && minX <= x1 + 2 &&
              maxY >= y0 - 2 && minY <= y1 + 2) {
            var bannerCol = vi === 0 ? '#ffd34d'
              : ((state.rivals[vi - 1] || {}).color || '#c9403d');
            [[minX, minY], [maxX, minY], [minX, maxY], [maxX, maxY]]
            .forEach(function (c3, ci2) {
              if (c3[0] < x0 || c3[0] > x1 || c3[1] < y0 || c3[1] > y1)
                return;
              if (!state.explored[c3[1] * m.w + c3[0]]) return;
              var lx = sx((c3[0] + 0.5) * TILE), ly = sy((c3[1] + 1) * TILE);
              ctx.strokeStyle = '#5a4028';
              ctx.lineWidth = Math.max(2, tilePx * 0.06);
              ctx.beginPath(); ctx.moveTo(lx, ly);
              ctx.lineTo(lx, ly - tilePx * 1.9); ctx.stroke();
              // pennant, waving
              var wave = Math.sin(animClock * 3 + ci2 * 1.7) * tilePx * 0.06;
              ctx.fillStyle = bannerCol;
              ctx.beginPath();
              ctx.moveTo(lx, ly - tilePx * 1.9);
              ctx.lineTo(lx + tilePx * 0.72, ly - tilePx * 1.72 + wave);
              ctx.lineTo(lx, ly - tilePx * 1.52);
              ctx.closePath(); ctx.fill();
              // lamp glow at night
              if (nightFrac > 0.25) {
                var lg = ctx.createRadialGradient(
                  lx, ly - tilePx * 1.35, 2, lx, ly - tilePx * 1.35,
                  tilePx * 1.5);
                lg.addColorStop(0, 'rgba(255,190,90,' +
                  (0.5 * nightFrac).toFixed(2) + ')');
                lg.addColorStop(1, 'rgba(255,190,90,0)');
                ctx.fillStyle = lg;
                ctx.beginPath();
                ctx.arc(lx, ly - tilePx * 1.35, tilePx * 1.5, 0,
                        Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#ffdf9a';
                ctx.beginPath();
                ctx.arc(lx, ly - tilePx * 1.35,
                        Math.max(2, tilePx * 0.09), 0, Math.PI * 2);
                ctx.fill();
              }
            });
            if (SC.buildings.has(state, vi, 'market')) {
              // two stalls with striped canopies + crates
              [[minX + 1, maxY], [maxX - 1, maxY]].forEach(
              function (st, si2) {
                if (st[0] < x0 || st[0] > x1 || st[1] < y0 || st[1] > y1)
                  return;
                if (!state.explored[st[1] * m.w + st[0]]) return;
                var stx = sx((st[0] + 0.5) * TILE),
                    sty = sy((st[1] + 1) * TILE);
                ctx.fillStyle = '#7a5a34';
                ctx.fillRect(stx - tilePx * 0.62, sty - tilePx * 0.55,
                             tilePx * 1.24, tilePx * 0.55);
                for (var stripe = 0; stripe < 4; stripe++) {
                  ctx.fillStyle = stripe % 2 ? '#f3ead8'
                    : (si2 ? '#3d6fc9' : '#c9403d');
                  ctx.beginPath();
                  ctx.moveTo(stx - tilePx * 0.78 + stripe * tilePx * 0.39,
                             sty - tilePx * 0.95);
                  ctx.lineTo(stx - tilePx * 0.39 + stripe * tilePx * 0.39,
                             sty - tilePx * 0.95);
                  ctx.lineTo(stx - tilePx * 0.30 + stripe * tilePx * 0.39,
                             sty - tilePx * 0.58);
                  ctx.lineTo(stx - tilePx * 0.69 + stripe * tilePx * 0.39,
                             sty - tilePx * 0.58);
                  ctx.closePath(); ctx.fill();
                }
                ctx.fillStyle = '#e8a33d';
                ctx.fillRect(stx - tilePx * 0.45, sty - tilePx * 0.72,
                             tilePx * 0.22, tilePx * 0.18);
                ctx.fillStyle = '#8fce62';
                ctx.fillRect(stx + tilePx * 0.18, sty - tilePx * 0.72,
                             tilePx * 0.22, tilePx * 0.18);
                ctx.fillStyle = '#9a743f';
                ctx.fillRect(stx + tilePx * 0.72, sty - tilePx * 0.34,
                             tilePx * 0.34, tilePx * 0.34);
              });
            }
          }
        }
      }
    }

    // Nodes being worked right now (tree shake / rock jitter).
    var workedNodes = {};
    state.peasants.forEach(function (p) {
      if (p.task && p.task.phase === 'work' && p.task.type === 'gather')
        workedNodes[p.task.tx + ',' + p.task.ty] = p.task.res;
    });

    // ---- world objects, sorted by base Y (painter's algorithm) ----
    var drawables = [];
    for (var ny = y0; !lowZoom && ny <= y1; ny++)
    for (var nx = x0; nx <= x1; nx++) {
      var ni = ny * m.w + nx;
      if (!state.explored[ni] || m.node[ni] === N.NONE) continue;
      var name = m.node[ni] === N.TREE ? (m.variant[ni] % 3 === 0 ? 'tree2' : 'tree')
               : m.node[ni] === N.PINE ? 'pine'
               : m.node[ni] === N.STONE ? 'rock' : m.node[ni] === N.IRON ? 'iron' : 'gold';
      drawables.push({ kind: 'node', name: name, tx: nx, ty: ny,
                       baseY: (ny + 0.92) * TILE });
    }
    state.buildings.forEach(function (b) {
      drawables.push({ kind: 'building', b: b, baseY: (b.y + b.h) * TILE });
    });
    // Stage 5: rival villages (only where the fog has lifted), their
    // villagers, and marching caravans / raiders / armies.
    (state.rivalBuildings || []).forEach(function (b) {
      var ci = (b.y + 1) * m.w + (b.x + 1);
      if (!state.explored[ci]) return;
      drawables.push({ kind: 'building', b: b, baseY: (b.y + b.h) * TILE });
    });
    (state.rivals || []).forEach(function (r) {
      if (!r.discovered) return;
      r.agents.forEach(function (a) {
        var ai = Math.floor(a.y / TILE) * m.w + Math.floor(a.x / TILE);
        if (!state.explored[ai]) return;
        drawables.push({ kind: 'person', p: a, baseY: a.y + 6, rivalAgent: r });
      });
    });
    if (state.diplomacy) state.diplomacy.parties.forEach(function (party) {
      if (party.kind === 'caravan' && images.wagon &&
          images.wagon.naturalWidth) {
        var wi = Math.floor(party.y / TILE) * m.w +
          Math.floor(party.x / TILE);
        if (state.explored[wi] || party.phase === 'battling') {
          drawables.push({ kind: 'wagon', party: party,
                           baseY: party.y + 10 });
          if (party.guards && party.units[1])
            drawables.push({ kind: 'person', p: party.units[1],
                             baseY: party.units[1].y + 6, party: party });
          return;
        }
      }
      party.units.forEach(function (u) {
        var ui = Math.floor(u.y / TILE) * m.w + Math.floor(u.x / TILE);
        if (!state.explored[ui] && party.phase !== 'battling') return;
        drawables.push({ kind: 'person', p: u, baseY: u.y + 6, party: party });
      });
    });
    // v1.5 animals (LOD: skipped at very low zoom).
    if (state.living && state.living.animals && tilePx >= 11) {
      state.living.animals.forEach(function (a) {
        var ax = Math.floor(a.x / TILE), ay = Math.floor(a.y / TILE);
        if (ax < x0 - 2 || ax > x1 + 2 || ay < y0 - 2 || ay > y1 + 2)
          return;
        if (!state.explored[ay * m.w + ax]) return;
        drawables.push({ kind: 'animal', a: a, baseY: a.y + 4 });
      });
    }
    // v1.4 wall segments, painter-sorted with everything else:
    // people behind the wall are occluded, in front drawn over.
    if (SC.walls && state.walls) {
      for (var wvi = 0; wvi <= (state.rivals || []).length; wvi++) {
        if (wvi > 0 && !state.rivals[wvi - 1].discovered) continue;
        var wv = SC.walls.of(state, wvi);
        var wsegs = wv.pending
          ? wv.segments.concat(wv.pending.segments) : wv.segments;
        wsegs.forEach(function (sg) {
          if (sg.water) return;
          if (sg.x < x0 - 1 || sg.x > x1 + 1 ||
              sg.y < y0 - 2 || sg.y > y1 + 1) return;
          if (!state.explored[sg.y * m.w + sg.x]) return;
          drawables.push({ kind: 'wall', seg: sg, owner: wvi,
                           baseY: (sg.y + 1) * TILE });
        });
      }
    }
    (state.graves || []).forEach(function (g) {
      drawables.push({ kind: 'grave', g: g, baseY: (g.y + 0.85) * TILE });
    });
    state.peasants.concat([state.king]).forEach(function (p) {
      drawables.push({ kind: 'person', p: p, baseY: p.y + 6 });
    });
    drawables.sort(function (a, b) { return a.baseY - b.baseY; });

    drawables.forEach(function (d) {
      if (d.kind === 'node') {
        var cx = sx((d.tx + 0.5) * TILE), baseY = sy(d.baseY);
        if (workedNodes[d.tx + ',' + d.ty] && animDt > 0)
          cx += Math.sin(animClock * 26 + d.tx) * tilePx * 0.022;
        shadow(ctx, cx, baseY - tilePx * 0.06, tilePx * 0.55 * drawScale);
        drawSprite(ctx, d.name, cx, baseY, tilePx);
        // v1.6 seasons: autumn canopy tint, winter snow caps,
        // spring blossom — cheap overlays, no new sprites.
        if (tilePx > 14 && (d.name === 'tree' || d.name === 'tree2' ||
                            d.name === 'pine')) {
          if (season === 'Autumn' && d.name !== 'pine') {
            ctx.fillStyle = 'rgba(216,116,32,0.38)';
            ctx.beginPath();
            ctx.ellipse(cx, baseY - tilePx * 2.05, tilePx * 0.72,
                        tilePx * 0.62, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(190,60,30,0.30)';
            ctx.beginPath();
            ctx.ellipse(cx - tilePx * 0.3, baseY - tilePx * 1.8,
                        tilePx * 0.42, tilePx * 0.36, 0, 0, Math.PI * 2);
            ctx.fill();
          } else if (season === 'Winter') {
            ctx.fillStyle = 'rgba(240,248,255,0.85)';
            ctx.beginPath();
            ctx.ellipse(cx, baseY - tilePx * 2.45, tilePx * 0.5,
                        tilePx * 0.22, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(cx - tilePx * 0.25, baseY - tilePx * 2.05,
                        tilePx * 0.38, tilePx * 0.17, 0, 0, Math.PI * 2);
            ctx.fill();
          } else if (season === 'Spring' && (d.tx + d.ty) % 3 === 0) {
            ctx.fillStyle = 'rgba(255,182,213,0.8)';
            for (var bl2 = 0; bl2 < 4; bl2++)
              ctx.fillRect(cx + ((d.tx * 7 + bl2 * 13) % 17 - 8) / 17 *
                             tilePx * 0.8,
                           baseY - tilePx * (1.7 + (bl2 % 3) * 0.3),
                           Math.max(2, tilePx * 0.08),
                           Math.max(2, tilePx * 0.08));
          }
        }
      } else if (d.kind === 'wall') {
        var sg = d.seg;
        var wcx = sx((sg.x + 0.5) * TILE), wbase = sy((sg.y + 1) * TILE) + tilePx * 0.04;
        shadow(ctx, wcx, wbase - tilePx * 0.05, tilePx * 0.5);
        var stone = sg.tier >= 2;
        var threatened = d.owner === 0 && SC.walls &&
          (SC.walls.of(state, 0).siegeGate ||
           state.time < SC.walls.of(state, 0).manUntil);
        var sprite = sg.kind === 'gate'
          ? (stone ? 'stonegate_' : 'gate_') + sg.orient +
            (threatened ? '' : '_open')
          : sg.kind === 'corner'
          ? (stone ? 'stonewall_corner' : 'palisade_corner')
          : (stone ? 'stonewall_' : 'palisade_') + sg.orient;
        if (!images[sprite] || !images[sprite].naturalWidth)
          sprite = sprite.replace('_open', '');
        var breachedSeg = sg.done && sg.hp <= 0;
        if (breachedSeg) {
          // Rubble in the gap: broken stubs, no wall.
          ctx.fillStyle = stone ? '#6d7278' : '#5a4028';
          ctx.fillRect(wcx - tilePx * 0.42, wbase - tilePx * 0.34,
                       tilePx * 0.3, tilePx * 0.34);
          ctx.fillRect(wcx + tilePx * 0.14, wbase - tilePx * 0.22,
                       tilePx * 0.28, tilePx * 0.22);
          ctx.fillStyle = 'rgba(40,30,20,0.75)';
          ctx.fillRect(wcx - tilePx * 0.12, wbase - tilePx * 0.12,
                       tilePx * 0.24, tilePx * 0.12);
          if (tilePx >= 16) {
            ctx.font = Math.round(tilePx * 0.55) + 'px system-ui, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.fillText('💥', wcx, wbase - tilePx * 0.5);
          }
        } else if (!sg.done) {
          // Ghost + scaffold + progress, like buildings.
          ctx.save(); ctx.globalAlpha = 0.4;
          drawSprite(ctx, sprite, wcx, wbase, tilePx);
          ctx.restore();
          ctx.strokeStyle = 'rgba(120,84,44,0.9)';
          ctx.lineWidth = Math.max(1.5, tilePx * 0.06);
          ctx.strokeRect(sx(sg.x * TILE) + 2, sy(sg.y * TILE) + 2,
                         tilePx - 4, tilePx - 4);
          var wfrac = Math.min(1, sg.progress /
            (SC.walls ? SC.walls.WALL.BUILD_SECONDS[sg.kind] : 7));
          if (sg.progress > 0) {
            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            ctx.fillRect(wcx - tilePx * 0.4, wbase + 3, tilePx * 0.8, 6);
            ctx.fillStyle = '#ffd34d';
            ctx.fillRect(wcx - tilePx * 0.4 + 1, wbase + 4,
                         (tilePx * 0.8 - 2) * wfrac, 4);
          }
        } else if (sg.kind === 'corner') {
          // Corner post sits at ~80% (palisade) / 74% (stone) of
          // sprite width; anchor that point on the tile centre and
          // flip for east-side corners.
          var frac = stone ? 0.74 : 0.80;
          var drawW = (SPRITE_DRAW[sprite] || 1) * tilePx * drawScale;
          var ringC = SC.walls && SC.walls.of(state, d.owner).ring;
          var east = ringC && sg.x > (ringC.x0 + ringC.x1) / 2;
          ctx.save();
          if (east) {
            ctx.translate(wcx, 0); ctx.scale(-1, 1); ctx.translate(-wcx, 0);
          }
          drawSprite(ctx, sprite, wcx + (0.5 - frac) * drawW, wbase, tilePx);
          ctx.restore();
        } else {
          drawSprite(ctx, sprite, wcx, wbase, tilePx);
          if (sg.kind === 'gate' && tilePx >= 15) {
            // gate banners in the owner's colour
            var gcol = d.owner === 0 ? '#ffd34d'
              : ((state.rivals[d.owner - 1] || {}).color || '#c9403d');
            ctx.fillStyle = gcol;
            [-0.34, 0.34].forEach(function (off) {
              var bx3 = wcx + tilePx * off;
              var sway = Math.sin(animClock * 2.6 + sg.x) * tilePx * 0.03;
              ctx.beginPath();
              ctx.moveTo(bx3, wbase - tilePx * 1.95);
              ctx.lineTo(bx3 + tilePx * 0.3 + sway, wbase - tilePx * 1.82);
              ctx.lineTo(bx3, wbase - tilePx * 1.68);
              ctx.closePath(); ctx.fill();
            });
          }
          // Damaged: cracks + scorch so battered segments read.
          if (sg.hp < sg.maxHp * 0.62 && tilePx >= 13) {
            ctx.strokeStyle = 'rgba(25,18,12,0.85)';
            ctx.lineWidth = Math.max(1.2, tilePx * 0.045);
            ctx.beginPath();
            var topY2 = wbase - tilePx * (stone ? 2.1 : 1.7);
            ctx.moveTo(wcx - tilePx * 0.18, topY2);
            ctx.lineTo(wcx - tilePx * 0.05, topY2 + tilePx * 0.55);
            ctx.lineTo(wcx - tilePx * 0.22, topY2 + tilePx * 1.05);
            ctx.moveTo(wcx + tilePx * 0.24, topY2 + tilePx * 0.2);
            ctx.lineTo(wcx + tilePx * 0.1, topY2 + tilePx * 0.8);
            ctx.stroke();
            if (sg.hp < sg.maxHp * 0.32) {
              ctx.fillStyle = 'rgba(20,14,10,0.4)';
              ctx.fillRect(wcx - tilePx * 0.45, wbase - tilePx * 1.15,
                           tilePx * 0.9, tilePx * 1.1);
            }
          }
          // Upgrade/repair in progress on a standing segment.
          if (sg.progress > 0 && sg.builderId !== null && tilePx >= 13) {
            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            ctx.fillRect(wcx - tilePx * 0.4, wbase + 3, tilePx * 0.8, 6);
            ctx.fillStyle = '#8ad8a8';
            ctx.fillRect(wcx - tilePx * 0.4 + 1, wbase + 4,
                         (tilePx * 0.8 - 2) * 0.6, 4);
          }
        }
      } else if (d.kind === 'animal') {
        drawAnimal(ctx, d.a, tilePx, sx, sy);
      } else if (d.kind === 'wagon') {
        var wp = d.party;
        var wx2 = sx(wp.x), wy2 = sy(wp.y + 10);
        shadow(ctx, wx2, wy2 - tilePx * 0.08, tilePx * 1.45);
        if (animDt > 0 && tilePx > 13 && wp.phase !== 'battling')
          spawnParticles('walk', wp.x - (wp.facing || 1) * 26, wp.y + 12,
                         animDt, 1.6);
        ctx.save();
        if ((wp.facing || 1) < 0) {
          ctx.translate(wx2, 0); ctx.scale(-1, 1); ctx.translate(-wx2, 0);
        }
        drawSprite(ctx, 'wagon', wx2, wy2, tilePx);
        ctx.restore();
        // Origin banner pennant + cargo label.
        ctx.fillStyle = wp.color || '#ffd34d';
        ctx.beginPath();
        ctx.moveTo(wx2 - tilePx * 0.55, wy2 - tilePx * 2.05);
        ctx.lineTo(wx2 - tilePx * 0.12, wy2 - tilePx * 1.92);
        ctx.lineTo(wx2 - tilePx * 0.55, wy2 - tilePx * 1.78);
        ctx.closePath(); ctx.fill();
        if (tilePx >= 20 && wp.cargo) {
          ctx.font = 'bold ' + Math.round(tilePx * 0.42) +
            'px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          var label = '🐴 ' + wp.cargo.amt + ' ' + wp.cargo.res;
          var tw = ctx.measureText(label).width;
          ctx.fillRect(wx2 - tw / 2 - 4, wy2 - tilePx * 2.62, tw + 8,
                       tilePx * 0.58);
          ctx.fillStyle = '#ffe9b0';
          ctx.fillText(label, wx2, wy2 - tilePx * 2.06);
        }
      } else if (d.kind === 'grave') {
        var gx = sx((d.g.x + 0.5) * TILE), gy = sy((d.g.y + 0.85) * TILE);
        shadow(ctx, gx, gy, tilePx * 0.18);
        ctx.fillStyle = '#aeb6c2';
        ctx.fillRect(gx - 3, gy - tilePx * 0.62, 6, tilePx * 0.62);
        ctx.fillRect(gx - tilePx * 0.2, gy - tilePx * 0.5, tilePx * 0.4, 5);
        ctx.fillStyle = 'rgba(90,70,50,0.8)';
        ctx.beginPath();
        ctx.ellipse(gx, gy - 1, tilePx * 0.2, tilePx * 0.07, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'building') {
        var b = d.b;
        var bcx = sx((b.x + b.w / 2) * TILE), bbase = sy((b.y + b.h) * TILE) + tilePx * 0.12;
        shadow(ctx, bcx, bbase - tilePx * 0.10, tilePx * b.w * 0.42);
        if (!b.done) {
          // construction ghost + scaffold + progress
          ctx.save();
          ctx.globalAlpha = 0.45;
          drawSprite(ctx, b.type, bcx, bbase, tilePx);
          ctx.restore();
          var bx = sx(b.x * TILE), by = sy(b.y * TILE);
          ctx.strokeStyle = 'rgba(120,84,44,0.95)';
          ctx.lineWidth = Math.max(2, tilePx * 0.07);
          ctx.strokeRect(bx + 2, by + 2, b.w * tilePx - 4, b.h * tilePx - 4);
          ctx.beginPath();
          ctx.moveTo(bx + 2, by + b.h * tilePx - 2); ctx.lineTo(bx + b.w * tilePx - 2, by + 2);
          ctx.moveTo(bx + 2, by + 2); ctx.lineTo(bx + b.w * tilePx - 2, by + b.h * tilePx - 2);
          ctx.stroke();
          var pw = b.w * tilePx * 0.8, frac = Math.min(1, b.progress / b.buildSeconds);
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          ctx.fillRect(bcx - pw / 2, bbase + 4, pw, 7);
          ctx.fillStyle = '#ffd34d';
          ctx.fillRect(bcx - pw / 2 + 1, bbase + 5, (pw - 2) * frac, 5);
        } else {
          // Stage 3: the shrine glows while the king prays there.
          if (b.type === 'shrine' && state.prayer &&
              state.prayer.phase !== 'none') {
            var pulse = 0.55 + 0.25 * Math.sin((nowMs || 0) / 280);
            var grad = ctx.createRadialGradient(bcx, bbase - tilePx * 1.6, 4,
                                                bcx, bbase - tilePx * 1.6,
                                                tilePx * 3.2);
            grad.addColorStop(0, 'rgba(255,220,120,' + pulse.toFixed(2) + ')');
            grad.addColorStop(1, 'rgba(255,220,120,0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(bcx, bbase - tilePx * 1.6, tilePx * 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
          var bSprite = b.type === 'house' && ((b.x * 3 + b.y) % 2 === 0)
            ? 'house2' : b.type;
          drawSprite(ctx, bSprite, bcx, bbase, tilePx);
          // v1.6 chimney smoke (houses/tavern/smithy/town hall):
          // three deterministic puffs rising on the anim clock.
          if (tilePx > 15 && (b.type === 'house' || b.type === 'tavern' ||
              b.type === 'smithy' || b.type === 'townhall')) {
            var chimX = bcx + tilePx * (b.type === 'townhall' ? 1.5 : 0.9) *
                        drawScale;
            var chimY = bbase - tilePx * (b.type === 'townhall' ? 4.4
                        : b.type === 'smithy' ? 3.1 : 3.3) * drawScale;
            for (var puff = 0; puff < 3; puff++) {
              var pt = (animClock * 0.22 + puff / 3 +
                        ((b.x * 7 + b.y * 3) % 10) / 10) % 1;
              ctx.fillStyle = 'rgba(235,238,242,' +
                (0.34 * (1 - pt)).toFixed(2) + ')';
              ctx.beginPath();
              ctx.arc(chimX + pt * tilePx * 0.55,
                      chimY - pt * tilePx * 1.15,
                      tilePx * (0.10 + pt * 0.20), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          // Night window glow so the village reads alive after dark.
          if (nightFrac > 0.3 && tilePx > 15 &&
              (b.type === 'house' || b.type === 'tavern' ||
               b.type === 'townhall' || b.type === 'library')) {
            ctx.fillStyle = 'rgba(255,205,105,' +
              (0.55 * nightFrac).toFixed(2) + ')';
            [[-0.7, 1.15], [0.1, 1.3], [0.75, 1.1]].forEach(function (wo) {
              ctx.fillRect(bcx + tilePx * wo[0] * drawScale,
                           bbase - tilePx * wo[1] * drawScale,
                           Math.max(2.5, tilePx * 0.16),
                           Math.max(3, tilePx * 0.2));
            });
          }
          if (b.type === 'farm' && tilePx > 14) {
            // crop rows along the field front
            ctx.strokeStyle = season === 'Winter'
              ? 'rgba(240,248,255,0.5)' : 'rgba(120,84,36,0.55)';
            ctx.lineWidth = Math.max(1.2, tilePx * 0.05);
            ctx.beginPath();
            for (var fr = 0; fr < 4; fr++) {
              var fry = bbase - tilePx * (0.12 + fr * 0.22);
              ctx.moveTo(bcx - tilePx * 2.9, fry);
              ctx.lineTo(bcx + tilePx * 2.9, fry - tilePx * 0.1);
            }
            ctx.stroke();
          }
          if (b.type === 'farm' && b.done && tilePx > 14) {
            // crop sway: gold-green strokes breathing over the field
            ctx.strokeStyle = 'rgba(232,195,61,0.55)';
            ctx.lineWidth = Math.max(1, tilePx * 0.04);
            ctx.beginPath();
            for (var cr = 0; cr < 7; cr++) {
              var crx = bcx + (cr - 3) * tilePx * 0.75 +
                        Math.sin(animClock * 2.2 + cr * 1.3 + b.x) * tilePx * 0.03;
              var cry = bbase - tilePx * (0.4 + (cr % 3) * 0.3);
              ctx.moveTo(crx, cry);
              ctx.lineTo(crx + Math.sin(animClock * 2.2 + cr) * 2,
                         cry - tilePx * 0.2);
            }
            ctx.stroke();
          }
          if (b.burningUntil && state.time < b.burningUntil) {
            // Stage 4 fire: glow + flames.
            var flick = 0.6 + 0.4 * Math.sin((nowMs || 0) / 90);
            var fgrad = ctx.createRadialGradient(bcx, bbase - tilePx * 1.4, 4,
                                                 bcx, bbase - tilePx * 1.4,
                                                 tilePx * 2.8);
            fgrad.addColorStop(0, 'rgba(255,150,50,' + (0.55 * flick).toFixed(2) + ')');
            fgrad.addColorStop(1, 'rgba(255,80,20,0)');
            ctx.fillStyle = fgrad;
            ctx.beginPath();
            ctx.arc(bcx, bbase - tilePx * 1.4, tilePx * 2.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.font = Math.round(tilePx * 0.8) + 'px system-ui, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.fillText('🔥', bcx, bbase - tilePx * 2.2);
          } else if (b.hp !== undefined && b.hp < 70) {
            ctx.font = '14px system-ui, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.fillText('💔', bcx + tilePx * 0.8, bbase - tilePx * 2.4);
          }
        }
        if (b.owner) {
          // Banner pole in the village colour — neighbours read at a glance.
          var poleX = bcx + tilePx * b.w * 0.34;
          var poleTop = bbase - tilePx * (b.type === 'townhall' ? 5.1 : 3.7) * drawScale;
          ctx.strokeStyle = '#5a4028'; ctx.lineWidth = Math.max(2, tilePx * 0.06);
          ctx.beginPath(); ctx.moveTo(poleX, bbase - tilePx * 0.1);
          ctx.lineTo(poleX, poleTop); ctx.stroke();
          ctx.fillStyle = b.color || '#c9403d';
          ctx.beginPath();
          ctx.moveTo(poleX, poleTop);
          ctx.lineTo(poleX + tilePx * 1.0, poleTop + tilePx * 0.24);
          ctx.lineTo(poleX, poleTop + tilePx * 0.5);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1; ctx.stroke();
          if (b.type === 'townhall' && tilePx >= 10) { // village names survive zoom-out
            var rv = (state.rivals || [])[b.owner - 1];
            if (rv && rv.discovered) {
              ctx.font = 'bold 12px system-ui, sans-serif';
              ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
              var tw2 = ctx.measureText(rv.name).width;
              ctx.fillStyle = 'rgba(0,0,0,0.6)';
              ctx.fillRect(bcx - tw2 / 2 - 5, poleTop - 19, tw2 + 10, 16);
              ctx.fillStyle = rv.color;
              ctx.fillRect(bcx - tw2 / 2 - 5, poleTop - 19, 4, 16);
              ctx.fillStyle = '#ffffff';
              ctx.fillText(rv.name, bcx + 2, poleTop - 3);
            }
          }
        }
        if (!b.owner && b.type === 'townhall' && tilePx < 26) {
          ctx.font = 'bold 12px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          var tw3 = ctx.measureText('Your village').width;
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(bcx - tw3 / 2 - 5, bbase - tilePx * 5.2 * drawScale - 16, tw3 + 10, 16);
          ctx.fillStyle = '#ffd34d';
          ctx.fillText('Your village', bcx, bbase - tilePx * 5.2 * drawScale);
        }
        if (CFG.NEW_BUILDINGS.indexOf(b.type) >= 0 && tilePx >= 24) {
          // v1.2 buildings carry a small name chip so their purpose
          // reads at phone zoom without tapping each one.
          var blabel = CFG.BUILDINGS[b.type].icon + ' ' + b.name;
          ctx.font = 'bold 11px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          var btw = ctx.measureText(blabel).width;
          var bly = bbase - tilePx * (b.type === 'well' ? 2.6 : 4.1) * drawScale;
          if (labelFree(bcx - btw / 2 - 5, bly - 15, btw + 10, 16, false)) {
            ctx.fillStyle = 'rgba(0,0,0,0.62)';
            ctx.fillRect(bcx - btw / 2 - 5, bly - 15, btw + 10, 16);
            ctx.fillStyle = '#ffe9a8';
            ctx.fillText(blabel, bcx, bly);
          }
        }
        if (selected && selected.kind === 'building' && selected.id === b.id) {
          ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2.5;
          ctx.strokeRect(sx(b.x * TILE) + 1, sy(b.y * TILE) + 1,
                         b.w * tilePx - 2, b.h * tilePx - 2);
        }
      } else {
        var p = d.p;
        var pcx = sx(p.x), pbase = sy(p.y + 8);
        var isChild = !p.isKing && p.age !== undefined && p.age < CFG.PEOPLE.ADULT_AGE;
        var personTile = isChild ? tilePx * 0.66 : tilePx;
        // One ground point: feet anchor AND shadow derive from
        // pbase (see PERSON_SHADOW). Do not add separate offsets.
        var pshadow = personShadow(pbase, personTile);
        shadow(ctx, pcx, pshadow.cy, pshadow.rx, PERSON_SHADOW.ryRatio);
        if (selected && selected.kind === 'person' && selected.id === p.id) {
          ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(pcx, pshadow.cy, personTile * 0.44,
                      personTile * 0.44 * PERSON_SHADOW.ryRatio,
                      0, 0, Math.PI * 2);
          ctx.stroke();
        }
        // Facing: movement direction, or toward the work target.
        var flip = p.facing < 0 ? -1 : 1;
        if (p.task && p.task.phase === 'work') {
          var targetX = null;
          if (p.task.type === 'gather') targetX = (p.task.tx + 0.5) * TILE;
          else if (p.task.buildingId) {
            var wb = state.buildings.concat(state.rivalBuildings || [])
              .filter(function (bb) { return bb.id === p.task.buildingId; })[0];
            if (wb) targetX = (wb.x + wb.w / 2) * TILE;
          }
          if (targetX !== null && Math.abs(targetX - p.x) > 4)
            flip = targetX < p.x ? -1 : 1;
        }
        var played = drawPerson(ctx, p, d, pcx, pbase,
                                personTile, animClock, flip);
        // Work feedback particles at the tool / feet.
        if (animDt > 0 && tilePx > 13) {
          var rateMul = state.peasants.length > 22 ? 0.55 : 1;
          if (played.anim === 'chop' || played.anim === 'mine' ||
              played.anim === 'harvest' || played.anim === 'build' ||
              played.anim === 'fight')
            spawnParticles(played.anim, p.x + flip * 18, p.y - 8, animDt, rateMul);
          else if ((played.anim === 'walk' || played.anim === 'carry') && p.moving)
            spawnParticles(played.anim, p.x, p.y + 8, animDt, rateMul);
        }
        var topY = pbase - personTile * (p.isKing || p.isRuler ? 1.30 : 1.16);
        // Crown glint: a brief sparkle every few seconds.
        if ((p.isKing || p.isRuler) && tilePx >= 18 &&
            (animClock + (p.id || 0)) % 4.5 < 0.35) {
          ctx.fillStyle = 'rgba(255,240,170,0.95)';
          var gx3 = pcx + tilePx * 0.16, gy3 = topY + tilePx * 0.22;
          var gs = tilePx * 0.16;
          ctx.beginPath();
          ctx.moveTo(gx3, gy3 - gs); ctx.lineTo(gx3 + gs * 0.28, gy3 - gs * 0.28);
          ctx.lineTo(gx3 + gs, gy3); ctx.lineTo(gx3 + gs * 0.28, gy3 + gs * 0.28);
          ctx.lineTo(gx3, gy3 + gs); ctx.lineTo(gx3 - gs * 0.28, gy3 + gs * 0.28);
          ctx.lineTo(gx3 - gs, gy3); ctx.lineTo(gx3 - gs * 0.28, gy3 - gs * 0.28);
          ctx.closePath(); ctx.fill();
        }
        // Stage 2 state icons: praying king, resting/celebrating peasants.
        var stateIcon = d.party ? (d.party.kind === 'caravan' ? '🐴' : '⚔️')
          : d.rivalAgent && p.isRuler ? '👑'
          : p.militia ? '⚔️'
          : p.isKing && p.action === 'shrine' && p.actionPhase === 'wait' ? '🙏'
          : !p.isKing && p.sick ? '🤒'
          : !p.isKing && (p.status === 'refusing' || p.status === 'marching') ? '✊'
          : !p.isKing && p.status === 'plotting' ? '🤫'
          : !p.isKing && p.status === 'complaining' ? '💬'
          : !p.isKing && p.leaving ? '🧳'
          : !p.isKing && p.job === 'Celebrating' ? '🎉'
          : !p.isKing && p.job === 'Resting' ? '💤'
          : p.isKing && p.job === 'Napping' ? '💤' : null;
        if (stateIcon && tilePx >= 20) {
          ctx.font = '15px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText(stateIcon, pcx + tilePx * 0.42, topY + 4);
        }
        if (d.party || d.rivalAgent) {
          // Coloured pennant so banners read in a crowd/battle.
          ctx.fillStyle = d.party ? d.party.color : d.rivalAgent.color;
          ctx.beginPath();
          ctx.moveTo(pcx + tilePx * 0.18, topY - 2);
          ctx.lineTo(pcx + tilePx * 0.52, topY + 3);
          ctx.lineTo(pcx + tilePx * 0.18, topY + 9);
          ctx.closePath(); ctx.fill();
          if (d.party && (d.party.phase === 'battling' ||
                          d.party.phase === 'sieging')) {
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.fillRect(pcx - 13, topY - 9, 26, 5);
            ctx.fillStyle = p.hp > 35 ? '#7dd87d' : '#e05a4e';
            ctx.fillRect(pcx - 12, topY - 8, 24 * Math.max(0, p.hp) / 100, 3);
          }
        }
        if (p.carry) {
          var colors = { food: '#e8a33d', wood: '#8a5a2b', stone: '#9aa0a8',
                         iron: '#6b7c8c', gold: '#e8c33d' };
          var letters = { food: 'F', wood: 'W', stone: 'S', iron: 'Fe', gold: 'Au' };
          ctx.fillStyle = colors[p.carry.res];
          ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(pcx + tilePx * 0.34, topY + 8, 9, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(letters[p.carry.res], pcx + tilePx * 0.34, topY + 8.5);
        }
        if (p.name && !d.party && tilePx >= 10 &&
            ((tilePx >= 28 && !isChild) || tilePx >= 40 || p.isKing ||
             (d.rivalAgent && p.isRuler) ||
             (selected && selected.kind === 'person' && selected.id === p.id))) {
          ctx.font = (p.isKing ? 'bold ' : '') + '11px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          var label = p.isKing || (d.rivalAgent && p.isRuler)
            ? '👑 ' + p.name.replace(/^King /, '') : p.name;
          var tw = ctx.measureText(label).width;
          if (labelFree(pcx - tw / 2 - 4, topY - 15, tw + 8, 15,
                        p.isKing || (d.rivalAgent && p.isRuler))) {
            ctx.fillRect(pcx - tw / 2 - 4, topY - 15, tw + 8, 15);
            ctx.fillStyle = p.isKing ? '#ffd34d' : '#ffffff';
            ctx.fillText(label, pcx, topY);
          }
        }
      }
    });

    stepParticles(ctx, sx, sy, zoom, animDt);

    // ---- fog (single-path fills so overlapping edges don't stack alpha) ----
    if (!lowZoom) {
    ctx.fillStyle = 'rgba(8,14,26,0.40)';
    ctx.beginPath();
    for (var fy = y0; fy <= y1; fy++) for (var fx = x0; fx <= x1; fx++) {
      var fi = fy * m.w + fx;
      if (state.explored[fi] && !state.visible[fi])
        ctx.rect(sx(fx * TILE), sy(fy * TILE), tilePx + 0.6, tilePx + 0.6);
    }
    ctx.fill();
    ctx.fillStyle = '#0d1420';
    ctx.beginPath();
    for (var fy2 = y0; fy2 <= y1; fy2++) for (var fx2 = x0; fx2 <= x1; fx2++) {
      if (!state.explored[fy2 * m.w + fx2])
        ctx.rect(sx(fx2 * TILE), sy(fy2 * TILE), tilePx + 0.6, tilePx + 0.6);
    }
    ctx.fill();
    ctx.fillStyle = 'rgba(160,190,255,0.35)';
    for (var fy3 = y0; fy3 <= y1; fy3++) for (var fx3 = x0; fx3 <= x1; fx3++) {
      var fi3 = fy3 * m.w + fx3;
      if (!state.explored[fi3] && m.variant[fi3] % 11 === 0)
        ctx.fillRect(sx(fx3 * TILE) + tilePx * 0.4, sy(fy3 * TILE) + tilePx * 0.35, 1.6, 1.6);
    }
    }

    // ---- day / night tint (subtle) ----
    var frac = state.dayFrac;
    var night = frac < 0.22 ? (0.22 - frac) / 0.22
              : frac > 0.78 ? (frac - 0.78) / 0.22 : 0;
    if (night > 0) {
      ctx.fillStyle = 'rgba(16,24,64,' + (night * 0.22).toFixed(3) + ')';
      ctx.fillRect(0, 0, view.w, view.h);
    }
    var harshWinter = state.events && state.events.active.some(function (e) {
      return e.kind === 'winter';
    });
    if (harshWinter || state.season === 'Winter') {
      ctx.fillStyle = harshWinter ? 'rgba(210,230,255,0.20)'
                                  : 'rgba(210,230,255,0.10)';
      ctx.fillRect(0, 0, view.w, view.h);
    }
    if (frac > 0.68 && frac <= 0.82) { // dusk warmth
      ctx.fillStyle = 'rgba(255,140,50,0.07)';
      ctx.fillRect(0, 0, view.w, view.h);
    }
    // v1.6 weather: rain streaks in flood weather, falling snow
    // in winter, birds circling the village by day. All capped,
    // deterministic from the clock, skipped at region zoom.
    if (!lowZoom && tilePx > 11) {
      var activeKinds = state.events && state.events.active
        ? state.events.active.map(function (e) { return e.kind; }) : [];
      var raining = activeKinds.indexOf('flood') >= 0 ||
                    activeKinds.indexOf('great_flood') >= 0;
      if (raining) {
        ctx.strokeStyle = 'rgba(170,205,255,0.55)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (var rd = 0; rd < 90; rd++) {
          var rx = ((rd * 137.5 + time * 260) % (view.w + 60)) - 30;
          var ry = ((rd * 89.3 + time * 620) % (view.h + 40)) - 20;
          ctx.moveTo(rx, ry); ctx.lineTo(rx - 5, ry + 15);
        }
        ctx.stroke();
      } else if (season === 'Winter') {
        ctx.fillStyle = 'rgba(245,250,255,0.85)';
        for (var sf = 0; sf < 70; sf++) {
          var fx4 = ((sf * 113.7 + time * 34 +
                      Math.sin(time + sf) * 14) % (view.w + 20)) - 10;
          var fy4 = ((sf * 71.9 + time * 74) % (view.h + 20)) - 10;
          ctx.beginPath();
          ctx.arc(fx4, fy4, 1.4 + (sf % 3) * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (nightFrac < 0.4 && season !== 'Winter') {
        // birds: five specks wheeling over the village centre
        var bcx2 = sx((m.start.x + 0.5) * TILE),
            bcy2 = sy((m.start.y + 0.5) * TILE) - tilePx * 6;
        if (bcx2 > -80 && bcx2 < view.w + 80 &&
            bcy2 > -80 && bcy2 < view.h + 80) {
          ctx.strokeStyle = 'rgba(30,36,48,0.75)';
          ctx.lineWidth = Math.max(1.4, tilePx * 0.045);
          for (var bd = 0; bd < 5; bd++) {
            var ba = animClock * 0.16 + bd * 1.26;
            var bx4 = bcx2 + Math.cos(ba) * tilePx * (3.4 + bd * 0.7);
            var by4 = bcy2 + Math.sin(ba) * tilePx * 1.5 +
                      Math.sin(animClock * 2 + bd * 2.1) * 3;
            var flap = Math.sin(animClock * 9 + bd * 1.9) * tilePx * 0.14;
            var bw2 = Math.max(5, tilePx * 0.3);
            ctx.beginPath();
            ctx.moveTo(bx4 - bw2, by4 - flap);
            ctx.quadraticCurveTo(bx4 - bw2 * 0.4, by4 + 2, bx4, by4);
            ctx.quadraticCurveTo(bx4 + bw2 * 0.4, by4 + 2,
                                 bx4 + bw2, by4 - flap);
            ctx.stroke();
          }
        }
      }
    }
  }

  var MM_COLORS = ['#5da244', '#4c8a38', '#3574b8', '#d9c284'];
  function renderMinimap(ctx, size, state, cam, view) {
    var m = state.map, cell = size / m.w;
    ctx.fillStyle = '#0d1420';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(baseMap(state, Date.now()), 0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    // v1.4 wall rings on the minimap (player + discovered rivals)
    if (SC.walls && state.walls) {
      for (var mvi = 0; mvi <= (state.rivals || []).length; mvi++) {
        if (mvi > 0 && !state.rivals[mvi - 1].discovered) continue;
        var mring = SC.walls.of(state, mvi).ring;
        if (!mring) continue;
        ctx.strokeStyle = mvi === 0 ? '#ffd34d'
          : state.rivals[mvi - 1].color;
        ctx.lineWidth = 1.4;
        ctx.strokeRect(mring.x0 * cell, mring.y0 * cell,
                       (mring.x1 - mring.x0) * cell,
                       (mring.y1 - mring.y0) * cell);
      }
    }
    // village + people
    var s = m.start;
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath(); ctx.arc((s.x + 0.5) * cell, (s.y + 0.5) * cell, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1; ctx.stroke();
    (state.rivals || []).forEach(function (r) {
      if (!r.discovered) return;
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc((r.x + 0.5) * cell, (r.y + 0.5) * cell, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 1; ctx.stroke();
    });
    if (state.diplomacy) state.diplomacy.parties.forEach(function (party) {
      ctx.fillStyle = party.kind === 'caravan' ? '#ffffff' : '#ff5a4e';
      ctx.beginPath();
      ctx.arc(party.x / CFG.TILE * cell, party.y / CFG.TILE * cell,
              party.kind === 'caravan' ? 1.8 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = '#ffffff';
    state.peasants.concat([state.king]).forEach(function (p) {
      ctx.fillRect(p.x / CFG.TILE * cell - 1, p.y / CFG.TILE * cell - 1, 2, 2);
    });
    if (state.ping && state.time <= state.ping.until) {
      var pr = 4 + 3 * Math.sin((Date.now() % 700) / 700 * Math.PI * 2);
      ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc((state.ping.x + 0.5) * cell, (state.ping.y + 0.5) * cell,
              Math.max(2, pr), 0, Math.PI * 2);
      ctx.stroke();
    }
    // viewport rectangle
    var vw = view.w / cam.zoom / CFG.TILE * cell, vh = view.h / cam.zoom / CFG.TILE * cell;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.2;
    ctx.strokeRect(cam.x / CFG.TILE * cell - vw / 2, cam.y / CFG.TILE * cell - vh / 2, vw, vh);
  }

  SC.render = { loadSprites: loadSprites, render: render,
                renderMinimap: renderMinimap, animFor: animFor,
                frameIndex: frameIndex, SHEETS: SHEETS, ANIM_FPS: ANIM_FPS,
                BASELINES: BASELINES, baselineFor: baselineFor,
                PERSON_SHADOW: PERSON_SHADOW,
                personShadow: personShadow,
                SPRITE_DRAW: SPRITE_DRAW, ANIMAL_SIZE: ANIMAL_SIZE,
                PERSON_DRAW: PERSON_DRAW,
                KING_DRAW: KING_DRAW };
})();
