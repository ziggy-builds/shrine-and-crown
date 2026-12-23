/* SHRINE & CROWN — mapgen.js
   Random tile map from a seed: grass, fertile land, water, sand shores,
   forests, and stone / iron / gold deposits. The starting area is
   guaranteed survivable: a village clearing plus forest, stone, fertile
   land and water within ~28 tiles. v1.3: 288x288 map (3x each
   dimension, 9x area of the old 96x96); biomes, lakes, river,
   forests and rival spacing all scaled. Rival villages sit far
   away on survivable land.
   Pure logic: browser + Node. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};
  var T = SC.T, N = SC.N;

  // Smooth value-noise field from a coarse random grid (bilinear + smoothstep).
  function noiseField(rng, w, h, cell) {
    var gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2;
    var g = new Float32Array(gw * gh);
    for (var i = 0; i < g.length; i++) g[i] = rng.next();
    var out = new Float32Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var fx = x / cell, fy = y / cell;
      var ix = Math.floor(fx), iy = Math.floor(fy);
      var tx = fx - ix, ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      var a = g[iy * gw + ix], b = g[iy * gw + ix + 1];
      var c = g[(iy + 1) * gw + ix], d = g[(iy + 1) * gw + ix + 1];
      out[y * w + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    }
    return out;
  }
  function blend(a, b, t) {
    var o = new Float32Array(a.length);
    for (var i = 0; i < a.length; i++) o[i] = a[i] * (1 - t) + b[i] * t;
    return o;
  }

  function generate(seed) {
    var cfg = SC.CFG, W = cfg.MAP_W, H = cfg.MAP_H;
    var rng = SC.rng.make('map:' + seed);
    var elev = blend(noiseField(rng, W, H, 66), noiseField(rng, W, H, 27), 0.35);
    var moist = blend(noiseField(rng, W, H, 54), noiseField(rng, W, H, 21), 0.4);
    var fert = noiseField(rng, W, H, 39);

    var terrain = new Uint8Array(W * H);
    var node = new Uint8Array(W * H);
    var nodeAmt = new Float32Array(W * H);
    var variant = new Uint8Array(W * H);
    var i, x, y;
    for (i = 0; i < W * H; i++) variant[i] = rng.int(0, 255);

    // Water where elevation is low; a couple of forced lakes so every map
    // has real water even if the noise is unkind.
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      i = y * W + x;
      terrain[i] = elev[i] < 0.27 ? T.WATER : T.GRASS;
    }
    function lake(cx, cy, r) {
      for (y = Math.max(1, cy - r - 2); y < Math.min(H - 1, cy + r + 2); y++)
        for (x = Math.max(1, cx - r - 2); x < Math.min(W - 1, cx + r + 2); x++) {
          var d = Math.hypot(x - cx, y - cy) + (variant[y * W + x] % 3) * 0.5;
          if (d < r) terrain[y * W + x] = T.WATER;
        }
    }
    for (var lk = 0; lk < 7; lk++)
      lake(rng.int(30, W - 31), rng.int(30, H - 31), rng.int(11, 24));
    // A wandering river from one edge.
    var rx = rng.int(30, W - 31), ry = 0, rdir = rng.pick([-1, 1]);
    var riverX = [];
    while (ry < H - 1) {
      riverX[ry] = rx;
      for (var dx = -2; dx <= 1; dx++) {
        var px = rx + dx;
        if (px > 0 && px < W - 1) terrain[ry * W + px] = T.WATER;
      }
      ry++; rx += rng.int(-1, 1) + (rng.chance(0.12) ? rdir : 0);
      rx = Math.max(8, Math.min(W - 9, rx));
    }
    // Fords: shallow sandy crossings every ~45 tiles, so the river
    // is a landmark, not an uncrossable wall splitting the world
    // (v1.3: at 288 wide a sealed river forced 500-tile detours).
    for (var fordY = rng.int(24, 48); fordY < H - 8; fordY += rng.int(38, 56)) {
      for (var fy = fordY; fy < fordY + 3; fy++)
        for (var fx = riverX[fy] - 3; fx <= riverX[fy] + 2; fx++)
          if (fx > 0 && fx < W - 1) terrain[fy * W + fx] = T.SAND;
    }
    // Fertile land in moist lowland patches.
    for (i = 0; i < W * H; i++) {
      if (terrain[i] === T.GRASS && fert[i] > 0.65 && elev[i] < 0.62) terrain[i] = T.FERTILE;
    }
    // Sand shores next to water.
    var shore = [];
    for (y = 1; y < H - 1; y++) for (x = 1; x < W - 1; x++) {
      i = y * W + x;
      if (terrain[i] === T.WATER) continue;
      if (terrain[i - 1] === T.WATER || terrain[i + 1] === T.WATER ||
          terrain[i - W] === T.WATER || terrain[i + W] === T.WATER) shore.push(i);
    }
    shore.forEach(function (j) { if (terrain[j] === T.GRASS) terrain[j] = T.SAND; });

    // Forests where it is moist; pine in the north / high ground.
    for (y = 1; y < H - 1; y++) for (x = 1; x < W - 1; x++) {
      i = y * W + x;
      if (terrain[i] !== T.GRASS && terrain[i] !== T.FERTILE) continue;
      var density = moist[i] > 0.66 ? 0.20 : moist[i] > 0.58 ? 0.085 : moist[i] > 0.52 ? 0.028 : 0.006;
      if (rng.chance(density)) {
        var pine = y < H * 0.35 || elev[i] > 0.72;
        node[i] = pine && rng.chance(0.75) ? N.PINE : N.TREE;
        nodeAmt[i] = cfg.NODE_AMOUNT.tree;
        if (terrain[i] === T.FERTILE) terrain[i] = T.GRASS;
      }
    }
    // Deposits: clustered stone, rarer iron, rare gold. Iron/gold are
    // discoverable in Stage 1 but not yet mined (later stages).
    function deposit(kind, clusters, sizeLo, sizeHi) {
      for (var c = 0; c < clusters; c++) {
        var cx = rng.int(4, W - 5), cy = rng.int(4, H - 5), size = rng.int(sizeLo, sizeHi);
        for (var s = 0; s < size; s++) {
          var px = cx + rng.int(-5, 5), py = cy + rng.int(-5, 5);
          if (px < 1 || py < 1 || px >= W - 1 || py >= H - 1) continue;
          var j = py * W + px;
          if (terrain[j] === T.WATER || terrain[j] === T.SAND) continue;
          node[j] = kind;
          nodeAmt[j] = kind === N.STONE ? cfg.NODE_AMOUNT.stone
                     : kind === N.IRON ? cfg.NODE_AMOUNT.iron : cfg.NODE_AMOUNT.gold;
          if (terrain[j] === T.FERTILE) terrain[j] = T.GRASS;
        }
      }
    }
    deposit(N.STONE, 42, 6, 12);
    deposit(N.IRON, 21, 4, 9);
    deposit(N.GOLD, 12, 3, 7);

    // ---- Starting village clearing + survival guarantee ----
    // Pick a start on open land (not an island / lakeshore trap): score
    // candidates by dry land nearby + flood-fill reachability.
    function landScore(cx, cy) {
      var land = 0, total = 0;
      for (var yy = cy - 30; yy <= cy + 30; yy += 2)
        for (var xx = cx - 30; xx <= cx + 30; xx += 2) {
          if (Math.hypot(xx - cx, yy - cy) > 30) continue;
          total++;
          if (terrain[yy * W + xx] !== T.WATER) land++;
        }
      return land / total;
    }
    var sx = Math.floor(W / 2), sy = Math.floor(H / 2), bestScore = -1;
    for (var cand = 0; cand < 60; cand++) {
      var cx2 = Math.max(44, Math.min(W - 45, Math.floor(W / 2) + rng.int(-48, 48)));
      var cy2 = Math.max(44, Math.min(H - 45, Math.floor(H / 2) + rng.int(-48, 48)));
      var sc2 = landScore(cx2, cy2) - Math.hypot(cx2 - W / 2, cy2 - H / 2) * 0.002;
      if (sc2 > bestScore) { bestScore = sc2; sx = cx2; sy = cy2; }
    }
    for (y = sy - 32; y <= sy + 32; y++) for (x = sx - 32; x <= sx + 32; x++) {
      i = y * W + x;
      var d = Math.hypot(x - sx, y - sy);
      if (d <= 14 || Math.max(Math.abs(x - sx), Math.abs(y - sy)) <= 12) {
        terrain[i] = T.GRASS; node[i] = N.NONE; nodeAmt[i] = 0;
      }
    }
    function countNear(kind, isNode, radius) {
      var n = 0;
      for (var yy = sy - radius; yy <= sy + radius; yy++)
        for (var xx = sx - radius; xx <= sx + radius; xx++) {
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          if (Math.hypot(xx - sx, yy - sy) > radius) continue;
          if ((isNode ? node[yy * W + xx] : terrain[yy * W + xx]) === kind) n++;
        }
      return n;
    }
    function placeBlob(angle, dist, r, fn) {
      var cx = Math.round(sx + Math.cos(angle) * dist);
      var cy = Math.round(sy + Math.sin(angle) * dist);
      for (var yy = cy - r; yy <= cy + r; yy++)
        for (var xx = cx - r; xx <= cx + r; xx++) {
          if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) continue;
          if (Math.hypot(xx - sx, yy - sy) <= 14 ||
              Math.max(Math.abs(xx - sx), Math.abs(yy - sy)) <= 12) continue; // keep clearing clear
          if (Math.hypot(xx - cx, yy - cy) <= r + ((variant[yy * W + xx] % 3) - 1) * 0.4)
            fn(xx, yy, yy * W + xx);
        }
    }
    var baseAngle = rng.range(0, Math.PI * 2);
    function ensure(minCount, countFn, placeFn) {
      for (var attempt = 0; attempt < 8 && countFn() < minCount; attempt++) {
        placeFn(baseAngle + attempt * 0.9, 20 + (attempt % 3) * 2);
      }
    }
    ensure(24, function () { return countNear(T.WATER, false, 28); },
      function (angle, dist) {
        placeBlob(angle, dist, 6, function (xx, yy, j) {
          terrain[j] = T.WATER; node[j] = N.NONE; nodeAmt[j] = 0;
        });
      });
    // sand rim around any new pond
    for (y = sy - 16; y <= sy + 16; y++) for (x = sx - 16; x <= sx + 16; x++) {
      i = y * W + x;
      if (terrain[i] === T.GRASS &&
          (terrain[i - 1] === T.WATER || terrain[i + 1] === T.WATER ||
           terrain[i - W] === T.WATER || terrain[i + W] === T.WATER)) terrain[i] = T.SAND;
    }
    ensure(36, function () { return countNear(N.TREE, true, 28) + countNear(N.PINE, true, 28); },
      function (angle, dist) {
        placeBlob(angle + 2.1, dist, 6, function (xx, yy, j) {
          if (terrain[j] === T.WATER) terrain[j] = T.GRASS;
          terrain[j] = T.GRASS; node[j] = rng.chance(0.8) ? N.TREE : N.PINE;
          nodeAmt[j] = cfg.NODE_AMOUNT.tree;
        });
      });
    ensure(32, function () { return countNear(T.FERTILE, false, 28); },
      function (angle, dist) {
        placeBlob(angle + 4.2, dist - 2, 6, function (xx, yy, j) {
          terrain[j] = T.FERTILE; node[j] = N.NONE; nodeAmt[j] = 0;
        });
      });
    ensure(12, function () { return countNear(N.STONE, true, 28); },
      function (angle, dist) {
        placeBlob(angle + 5.3, dist, 4, function (xx, yy, j) {
          terrain[j] = T.GRASS; node[j] = N.STONE; nodeAmt[j] = cfg.NODE_AMOUNT.stone;
        });
      });
    // A few decorative trees just outside the clearing, always.
    for (var k = 0; k < 60; k++) {
      var a = rng.range(0, Math.PI * 2), dd = rng.range(17, 23);
      var tx2 = Math.round(sx + Math.cos(a) * dd), ty2 = Math.round(sy + Math.sin(a) * dd);
      var j2 = ty2 * W + tx2;
      if (terrain[j2] === T.GRASS && node[j2] === N.NONE && rng.chance(0.55)) {
        node[j2] = rng.chance(0.85) ? N.TREE : N.PINE;
        nodeAmt[j2] = cfg.NODE_AMOUNT.tree;
      }
    }

    // ---- Stage 5: three rival village sites ----
    // Far from the player and each other, on open survivable land.
    // Separation relaxes only if the map's water leaves no better sites;
    // the test suite asserts the normal separation across 30 seeds.
    function landFrac(cx, cy, r) {
      var land = 0, total = 0;
      for (var yy = cy - r; yy <= cy + r; yy++)
        for (var xx = cx - r; xx <= cx + r; xx++) {
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          if (Math.hypot(xx - cx, yy - cy) > r) continue;
          total++;
          if (terrain[yy * W + xx] !== T.WATER) land++;
        }
      return total ? land / total : 0;
    }
    var rivalSites = [];
    var thresholds = [[102, 84], [93, 75], [81, 66], [69, 57]];
    for (var ti = 0; ti < thresholds.length && rivalSites.length < 3; ti++) {
      var cands = [];
      for (var cy3 = 27; cy3 <= H - 28; cy3 += 3)
        for (var cx3 = 27; cx3 <= W - 28; cx3 += 3) {
          if (Math.hypot(cx3 - sx, cy3 - sy) < thresholds[ti][0]) continue;
          var lf = landFrac(cx3, cy3, 26);
          if (lf < 0.70) continue;
          cands.push({ x: cx3, y: cy3,
                       score: lf * 10 + rng.next() * 2.2 -
                              Math.abs(Math.hypot(cx3 - sx, cy3 - sy) - 138) * 0.004 });
        }
      cands.sort(function (a, b) { return b.score - a.score; });
      rivalSites = [];
      for (var ci = 0; ci < cands.length && rivalSites.length < 3; ci++) {
        var c = cands[ci];
        var far = rivalSites.every(function (r) {
          return Math.hypot(c.x - r.x, c.y - r.y) >= thresholds[ti][1];
        });
        if (far) rivalSites.push({ x: c.x, y: c.y });
      }
    }
    // Last-resort corners (still cleared + guaranteed below).
    var corners = [[31, 31], [W - 32, 31], [31, H - 32], [W - 32, H - 32]];
    for (var qi = 0; rivalSites.length < 3 && qi < corners.length; qi++) {
      var q = { x: corners[qi][0], y: corners[qi][1] };
      if (Math.hypot(q.x - sx, q.y - sy) > 60 &&
          rivalSites.every(function (r) {
            return Math.hypot(q.x - r.x, q.y - r.y) > 54;
          })) rivalSites.push(q);
    }
    function countNearSite(site, kind, isNode, radius) {
      var n = 0;
      for (var yy = site.y - radius; yy <= site.y + radius; yy++)
        for (var xx = site.x - radius; xx <= site.x + radius; xx++) {
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          if (Math.hypot(xx - site.x, yy - site.y) > radius) continue;
          if ((isNode ? node[yy * W + xx] : terrain[yy * W + xx]) === kind) n++;
        }
      return n;
    }
    function siteBlob(site, angle, dist, r, fn) {
      var cx = Math.round(site.x + Math.cos(angle) * dist);
      var cy = Math.round(site.y + Math.sin(angle) * dist);
      for (var yy = cy - r; yy <= cy + r; yy++)
        for (var xx = cx - r; xx <= cx + r; xx++) {
          if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) continue;
          // Never eat into any village clearing (player or rival).
          if (Math.max(Math.abs(xx - sx), Math.abs(yy - sy)) <= 12) continue;
          var inClearing = rivalSites.some(function (r2) {
            return Math.max(Math.abs(xx - r2.x), Math.abs(yy - r2.y)) <= 10;
          });
          if (inClearing) continue;
          if (Math.hypot(xx - cx, yy - cy) <= r + ((variant[yy * W + xx] % 3) - 1) * 0.4)
            fn(xx, yy, yy * W + xx);
        }
    }
    rivalSites.forEach(function (site, siteI) {
      for (var y2 = site.y - 14; y2 <= site.y + 14; y2++)
        for (var x2 = site.x - 14; x2 <= site.x + 14; x2++) {
          var j = y2 * W + x2;
          if (Math.hypot(x2 - site.x, y2 - site.y) <= 13 ||
              Math.max(Math.abs(x2 - site.x), Math.abs(y2 - site.y)) <= 10) {
            terrain[j] = T.GRASS; node[j] = N.NONE; nodeAmt[j] = 0;
          }
        }
      var a0 = rng.range(0, Math.PI * 2) + siteI * 2.1;
      function ensureSite(minCount, countFn, placeFn) {
        for (var attempt = 0; attempt < 8 && countFn() < minCount; attempt++)
          placeFn(a0 + attempt * 0.95, 18 + (attempt % 3) * 2);
      }
      ensureSite(20, function () { return countNearSite(site, T.WATER, false, 28); },
        function (angle, dist) {
          siteBlob(site, angle, dist, 6, function (xx, yy, j) {
            terrain[j] = T.WATER; node[j] = N.NONE; nodeAmt[j] = 0;
          });
        });
      ensureSite(32, function () {
        return countNearSite(site, N.TREE, true, 28) +
               countNearSite(site, N.PINE, true, 28);
      }, function (angle, dist) {
        siteBlob(site, angle + 2.0, dist, 6, function (xx, yy, j) {
          terrain[j] = T.GRASS;
          node[j] = rng.chance(0.8) ? N.TREE : N.PINE;
          nodeAmt[j] = cfg.NODE_AMOUNT.tree;
        });
      });
      ensureSite(28, function () { return countNearSite(site, T.FERTILE, false, 28); },
        function (angle, dist) {
          siteBlob(site, angle + 4.1, dist - 2, 6, function (xx, yy, j) {
            terrain[j] = T.FERTILE; node[j] = N.NONE; nodeAmt[j] = 0;
          });
        });
      ensureSite(10, function () { return countNearSite(site, N.STONE, true, 28); },
        function (angle, dist) {
          siteBlob(site, angle + 5.2, dist, 4, function (xx, yy, j) {
            terrain[j] = T.GRASS; node[j] = N.STONE;
            nodeAmt[j] = cfg.NODE_AMOUNT.stone;
          });
        });
    });

    return {
      w: W, h: H, terrain: terrain, node: node, nodeAmt: nodeAmt,
      variant: variant, start: { x: sx, y: sy }, rivalSites: rivalSites
    };
  }

  SC.mapgen = { generate: generate };
})();
