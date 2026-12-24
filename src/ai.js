/* SHRINE & CROWN — ai.js
   King decree execution + peasant task AI + king movement + fog.
   Stage 2: the king's brain (king.js) issues decrees; this module makes
   the village obey them — job weights, construction, scouting, rest —
   and walks the king around his realm (shrine, patrol, naps).
   Stage 5 seam: rival villages will run this same machinery on their state.
   Pure logic: browser + Node (no DOM, no rendering). */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};
  var CFG = SC.CFG, T = SC.T, N = SC.N;
  var log = function (s, m, k) { SC.economy.log(s, m, k); };

  // ---------- grid helpers ----------
  function idx(state, x, y) { return y * state.map.w + x; }
  function tileOf(p) {
    return { x: Math.floor(p.x / CFG.TILE), y: Math.floor(p.y / CFG.TILE) };
  }
  function walkable(state, x, y) {
    var m = state.map;
    return x >= 0 && y >= 0 && x < m.w && y < m.h && !state.blocked[y * m.w + x];
  }

  // A* over the tile grid (4-directional, uniform cost), v1.3:
  // the 288x288 map makes full-map BFS per peasant untenable, so
  // search is heuristic-guided toward the goal set and reuses
  // stamped typed arrays (no per-call allocation of 83k grids).
  // Goal is a Set of tile indices; returns path tiles excluding
  // the start, including a goal tile, or null.
  var astar = null;
  function findPathTo(state, sx, sy, goals) {
    var m = state.map, W = m.w, H = m.h, n = W * H;
    if (!astar || astar.n !== n)
      astar = { n: n, parent: new Int32Array(n), g: new Int32Array(n),
                stamp: new Int32Array(n), cur: 0,
                heap: new Int32Array(n), heapF: new Int32Array(n) };
    var A = astar; A.cur++;
    if (A.cur >= 2000000000) { A.stamp.fill(0); A.cur = 1; }
    var start = sy * W + sx;
    if (goals.has(start)) return [];
    // Heuristic: Manhattan distance to the nearest goal tile.
    var goalList = [];
    goals.forEach(function (g) { goalList.push(g); });
    function heur(x, y) {
      var best = 1e9;
      for (var i = 0; i < goalList.length; i++) {
        var gx = goalList[i] % W, gy = (goalList[i] / W) | 0;
        var d = Math.abs(gx - x) + Math.abs(gy - y);
        if (d < best) best = d;
      }
      return best;
    }
    var heapLen = 0;
    function push(node, f) {
      var i = heapLen++;
      A.heap[i] = node; A.heapF[i] = f;
      while (i > 0) {
        var par = (i - 1) >> 1;
        if (A.heapF[par] <= A.heapF[i]) break;
        var tn = A.heap[par]; A.heap[par] = A.heap[i]; A.heap[i] = tn;
        var tf = A.heapF[par]; A.heapF[par] = A.heapF[i]; A.heapF[i] = tf;
        i = par;
      }
    }
    function pop() {
      var top = A.heap[0];
      heapLen--;
      if (heapLen > 0) {
        A.heap[0] = A.heap[heapLen]; A.heapF[0] = A.heapF[heapLen];
        var i = 0;
        for (;;) {
          var l = i * 2 + 1, r = l + 1, smallest = i;
          if (l < heapLen && A.heapF[l] < A.heapF[smallest]) smallest = l;
          if (r < heapLen && A.heapF[r] < A.heapF[smallest]) smallest = r;
          if (smallest === i) break;
          var tn = A.heap[smallest]; A.heap[smallest] = A.heap[i];
          A.heap[i] = tn;
          var tf = A.heapF[smallest]; A.heapF[smallest] = A.heapF[i];
          A.heapF[i] = tf;
          i = smallest;
        }
      }
      return top;
    }
    A.stamp[start] = A.cur; A.g[start] = 0; A.parent[start] = -1;
    push(start, heur(sx, sy));
    var found = -1, guard = 0;
    while (heapLen > 0 && guard++ < n * 2) {
      var cur = pop();
      if (goals.has(cur)) { found = cur; break; }
      var cx = cur % W, cy = (cur / W) | 0, cg = A.g[cur] + 1;
      for (var d = 0; d < 4; d++) {
        var nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0);
        var ny = cy + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        var ni = ny * W + nx;
        if (state.blocked[ni] && !goals.has(ni)) continue;
        if (A.stamp[ni] === A.cur && A.g[ni] <= cg) continue;
        A.stamp[ni] = A.cur; A.g[ni] = cg; A.parent[ni] = cur;
        push(ni, cg + heur(nx, ny));
      }
    }
    if (found < 0) return null;
    var path = [], node = found;
    while (node !== -1 && node !== start) {
      path.unshift({ x: node % W, y: (node / W) | 0 });
      node = A.parent[node];
    }
    return path;
  }
  function findPath(state, sx, sy, tx, ty) {
    if (sx === tx && sy === ty) return [];
    if (!walkable(state, tx, ty)) return null;
    return findPathTo(state, sx, sy, new Set([ty * state.map.w + tx]));
  }
  // Path to any walkable tile adjacent to (tx,ty) — nodes & buildings.
  function findPathAdjacent(state, sx, sy, tx, ty) {
    var goals = new Set();
    [[tx+1,ty],[tx-1,ty],[tx,ty+1],[tx,ty-1],[tx+1,ty+1],[tx-1,ty-1],
     [tx+1,ty-1],[tx-1,ty+1]].forEach(function (c) {
      if (walkable(state, c[0], c[1])) goals.add(c[1] * state.map.w + c[0]);
    });
    if (!goals.size) return null;
    return findPathTo(state, sx, sy, goals);
  }
  function findPathToBuilding(state, sx, sy, b) {
    var goals = new Set();
    for (var y = b.y - 1; y <= b.y + b.h; y++)
      for (var x = b.x - 1; x <= b.x + b.w; x++) {
        var inside = x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
        if (inside && b.type !== 'farm') continue;
        if (walkable(state, x, y)) goals.add(y * state.map.w + x);
      }
    if (!goals.size) return null;
    return findPathTo(state, sx, sy, goals);
  }

  function setPath(state, p, path) {
    p.path = path; p.pathI = 0;
    return !!path;
  }
  // Move along path; returns true when arrived.
  function followPath(state, p, dt) {
    if (!p.path || p.pathI >= p.path.length) { p.moving = false; return true; }
    var hungry = state.stock.food <= 0 && !p.isKing;
    var pace = p.isKing ? 1 : state.king.mods.pace; // cruel drives, lazy drifts
    if (!p.isKing) {
      pace *= p.paceMul || 1;                       // personal traits
      if (p.sick) pace *= 0.55;
      else if (p.status === 'complaining') pace *= 0.82;
      if (state.eventMods) pace *= state.eventMods.paceMul; // winter cold
    }
    var speed = p.speed * pace * (hungry ? 0.6 : 1);
    if (!p.isKing && p.task && p.task.type === 'scout' && SC.research &&
        SC.research.has(state, 'cartography')) speed *= 1.25;
    if (!p.isKing && p.task && p.task.type === 'scout')
      speed *= SC.buildings.effects(state, 0).scoutSpeed; // stables horses
    var target = p.path[p.pathI];
    var cx = (target.x + 0.5) * CFG.TILE, cy = (target.y + 0.5) * CFG.TILE;
    var dx = cx - p.x, dy = cy - p.y, dist = Math.hypot(dx, dy);
    var step = speed * dt;
    p.moving = true;
    if (dx < -1) p.facing = -1; else if (dx > 1) p.facing = 1;
    if (dist <= step) {
      p.x = cx; p.y = cy; p.pathI++;
      var ti = idx(state, target.x, target.y);
      state.wear[ti] = Math.min(1, state.wear[ti] + 0.035);
      if (p.pathI >= p.path.length) { p.moving = false; return true; }
    } else {
      p.x += dx / dist * step; p.y += dy / dist * step;
    }
    p.bob += dt * 9;
    return false;
  }

  // ---------- fog of war ----------
  // v1.3: sight radii doubled on the 288x288 map, so stamping uses
  // cached circle offsets (no hypot per tile) and the visible set
  // is cleared via its own tile list instead of filling 83k cells.
  var circleCache = {};
  function circleOffsets(r) {
    if (circleCache[r]) return circleCache[r];
    var offs = [];
    for (var dy = -r; dy <= r; dy++)
      for (var dx = -r; dx <= r; dx++)
        if (dx * dx + dy * dy <= (r + 0.4) * (r + 0.4)) offs.push(dx, dy);
    circleCache[r] = offs;
    return offs;
  }
  function stamp(state, cx, cy, r, arr, onNew) {
    var m = state.map, offs = circleOffsets(r);
    for (var k = 0; k < offs.length; k += 2) {
      var x = cx + offs[k], y = cy + offs[k + 1];
      if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue;
      var i = y * m.w + x;
      if (!arr[i]) { arr[i] = 1; if (onNew) onNew(x, y, i); }
    }
  }
  function updateFog(state) {
    var m = state.map;
    if (state._visList) {
      for (var vi = 0; vi < state._visList.length; vi++)
        state.visible[state._visList[vi]] = 0;
    }
    state._visList = [];
    var carto = SC.research && SC.research.has(state, 'cartography') ? 4 : 0;
    var fort = SC.research && SC.research.has(state, 'fortification') ? 6 : 0;
    function reveal(cx, cy, r) {
      stamp(state, cx, cy, r, state.visible, function (x, y, i) {
        state._visList.push(i);
      });
      stamp(state, cx, cy, r, state.explored, function (x, y, i) {
        state.exploredCount = (state.exploredCount || 0) + 1;
        var nd = m.node[i];
        if (nd === N.IRON && !state.discovered.iron) {
          state.discovered.iron = true;
          log(state, '⛏️ Scouts have spotted iron ore in the wilds. The king can decree it mined — iron makes spears bite.', 'discover');
        } else if (nd === N.GOLD && !state.discovered.gold) {
          state.discovered.gold = true;
          log(state, '🪙 Scouts have spotted gold glinting in a rock face! The king can decree it mined — gold buys peace and trade.', 'discover');
        }
      });
    }
    state.buildings.forEach(function (b) {
      var r = (b.type === 'townhall' ? 16 + carto
             : b.type === 'watchtower' && b.done ? 22 + fort + carto
             : CFG.SIGHT_BUILDING + carto);
      if (SC.scaleOf(state) === 1) r = Math.ceil(r / 2);
      reveal(b.x + Math.floor(b.w / 2), b.y + Math.floor(b.h / 2), r);
    });
    var sightP = SC.scaleOf(state) === 1
      ? Math.ceil(CFG.SIGHT_PEASANT / 2) : CFG.SIGHT_PEASANT;
    var sightK = SC.scaleOf(state) === 1
      ? Math.ceil(CFG.SIGHT_KING / 2) : CFG.SIGHT_KING;
    state.peasants.forEach(function (p) {
      var t = tileOf(p); reveal(t.x, t.y, sightP + carto);
    });
    var kt = tileOf(state.king); reveal(kt.x, kt.y, sightK + carto);
  }

  // ---------- resource search (only what has been scouted) ----------
  // v1.3: spatial buckets (24-tile cells) built once per map, so a
  // job decision never scans all 83k tiles. Entries are re-checked
  // live (explored / amount / farm occupancy), so depletion and
  // fog lifting need no index invalidation.
  var BUCKET = 24;
  function spatialIndex(state) {
    var m = state.map;
    if (state._spatial && state._spatial.map === m) return state._spatial;
    var bw = Math.ceil(m.w / BUCKET), bh = Math.ceil(m.h / BUCKET);
    var cells = new Array(bw * bh);
    for (var i = 0; i < cells.length; i++) cells[i] = [];
    for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) {
      var j = y * m.w + x;
      if (m.node[j] !== N.NONE || m.terrain[j] === T.FERTILE)
        cells[((y / BUCKET) | 0) * bw + ((x / BUCKET) | 0)].push(j);
    }
    state._spatial = { map: m, bw: bw, bh: bh, cells: cells };
    return state._spatial;
  }
  // Expanding-ring bucket search; accept(i,x,y) returns a score
  // penalty or -1 to reject. Stops when no unexplored ring can
  // beat the best score found.
  function bucketSearch(state, from, accept) {
    var m = state.map, idx = spatialIndex(state);
    var bcx = Math.min(idx.bw - 1, Math.max(0, (from.x / BUCKET) | 0));
    var bcy = Math.min(idx.bh - 1, Math.max(0, (from.y / BUCKET) | 0));
    var best = null, bestScore = 1e9;
    var maxRing = Math.max(idx.bw, idx.bh);
    for (var ring = 0; ring <= maxRing; ring++) {
      // Closest possible tile in this ring of buckets.
      var ringMin = ring === 0 ? 0 : (ring - 1) * BUCKET;
      if (ringMin > 96) break; // jobs stay within haul range
      if (best && ringMin > bestScore + 3) break;
      for (var by = bcy - ring; by <= bcy + ring; by++)
        for (var bx = bcx - ring; bx <= bcx + ring; bx++) {
          if (Math.max(Math.abs(bx - bcx), Math.abs(by - bcy)) !== ring)
            continue;
          if (bx < 0 || by < 0 || bx >= idx.bw || by >= idx.bh) continue;
          var cell = idx.cells[by * idx.bw + bx];
          for (var ci = 0; ci < cell.length; ci++) {
            var i = cell[ci], x = i % m.w, y = (i / m.w) | 0;
            var pen = accept(i, x, y);
            if (pen < 0) continue;
            var d = Math.hypot(x - from.x, y - from.y);
            // Deterministic jitter spreads workers over near nodes
            // without consuming the sim RNG stream.
            var score = d + (((x * 73856093) ^ (y * 19349663)) >>> 0) % 100 / 40 + pen;
            if (score < bestScore) {
              bestScore = score;
              best = { x: x, y: y, kind: m.node[i] };
            }
          }
        }
    }
    return best;
  }
  function nearestNode(state, from, kinds) {
    var m = state.map;
    return bucketSearch(state, from, function (i) {
      return state.explored[i] && kinds.indexOf(m.node[i]) >= 0 &&
             m.nodeAmt[i] > 0 ? 0 : -1;
    });
  }
  function nearestFertile(state, from) {
    var m = state.map, farmTiles = {};
    state.buildings.forEach(function (b) {
      if (b.type !== 'farm') return;
      for (var y = b.y; y < b.y + b.h; y++)
        for (var x = b.x; x < b.x + b.w; x++) farmTiles[y * m.w + x] = 1;
    });
    return bucketSearch(state, from, function (i, x, y) {
      if (!state.explored[i] || m.terrain[i] !== T.FERTILE ||
          farmTiles[i] || !walkable(state, x, y)) return -1;
      return Math.hypot(x - from.x, y - from.y) < 6 ? -1 : 0;
    });
  }
  function townHall(state) {
    return state.buildings.filter(function (b) { return b.type === 'townhall'; })[0];
  }
  function buildingOf(state, id) {
    return state.buildings.filter(function (b) { return b.id === id; })[0] || null;
  }

  // ---------- village planner (v1.2) ----------
  // Cat: "realistic logic on where they build, making the village look
  // real instead of a bunch of random building." Zoned, street-fronting
  // placement shared by the player village and every rival:
  //  - town hall + shrine anchor the centre; a plaza is kept clear in
  //    front of the town hall; a main street runs south from the plaza
  //    with an east-west cross street (rendered as dirt streets).
  //  - civic (market/tavern/library/granary) hug the centre/plaza;
  //    houses cluster in a neighbourhood, the well central to them;
  //    farms form contiguous fields on fertile land at the edge;
  //    sawmill at the forest edge; smithy/barracks/watchtower toward
  //    the perimeter. Buildings front onto streets where they can,
  //    keep a 1-tile alley gap, align into blocks, and expansion
  //    grows outward in rings. Existing buildings never move.
  // Ideal centre distance in v1.3 tiles (legacy saves halve these).
  var ZONE_IDEAL = { house: 11, farm: 17, watchtower: 17, granary: 10,
    sawmill: 17, smithy: 15, market: 7.6, tavern: 8.4, barracks: 16,
    well: 10, library: 8, stables: 15, dock: 14, quarry: 18, mine: 18 };
  var CIVIC = { market: 1, tavern: 1, library: 1, granary: 1 };

  function villageLayout(state, idx) {
    // Cached: render asks every frame; layout only changes when a
    // village gains/loses its town hall (never in practice).
    if (!state._layoutCache) state._layoutCache = {};
    var cached = state._layoutCache[idx];
    if (cached) return cached;
    var list = SC.buildings.list(state, idx), th = null;
    list.forEach(function (b) { if (b.type === 'townhall') th = b; });
    var S = SC.scaleOf ? SC.scaleOf(state) : 2;
    var cx, cy;
    if (th) { cx = th.x + Math.floor(th.w / 2); cy = th.y + Math.floor(th.h / 2); }
    else if (idx === 0) { cx = state.map.start.x; cy = state.map.start.y; }
    else { var r = state.rivals[idx - 1]; cx = r ? r.x : 0; cy = r ? r.y : 0; }
    var plaza = {}, street = {}, x, y;
    // Plaza south of the town hall; main street (2*S wide) running
    // north-south through the centre, cross street east-west.
    for (x = cx - 2 * S; x <= cx + 2 * S - 1; x++)
      for (y = cy + S; y <= cy + 2 * S; y++) plaza[x + ',' + y] = 1;
    for (y = cy - 9 * S; y <= cy + 12 * S; y++)
      for (x = cx - (S - 1); x <= cx + (S - 1); x++) street[x + ',' + y] = 1;
    for (x = cx - 8 * S; x <= cx + 8 * S; x++)
      for (y = cy + 5 * S; y <= cy + 5 * S + S; y++) street[x + ',' + y] = 1;
    // v1.5 layout v2: side lanes parallel to the main street and
    // east-west lanes through the housing blocks, plus garden plots
    // behind the residential ring. Streets are a hierarchy now —
    // main street, cross street, lanes — not one dirt cross.
    var lane = {}, garden = {};
    [-7, 7].forEach(function (off) {
      for (y = cy - 6 * S; y <= cy + 11 * S; y++)
        lane[(cx + off * S) + ',' + y] = 1;
    });
    [-3, 9].forEach(function (off) {
      for (x = cx - 8 * S; x <= cx + 8 * S; x++)
        lane[x + ',' + (cy + off * S)] = 1;
    });
    for (x = cx - 9 * S; x <= cx + 9 * S; x++)
      for (y = cy - 7 * S; y <= cy + 12 * S; y++) {
        var gd = Math.hypot(x - cx, y - cy);
        if (gd > 7.5 * S && gd < 13 * S &&
            (((x * 31 + y * 17) >>> 0) % 5 === 0))
          garden[x + ',' + y] = 1;
      }
    var layout = { cx: cx, cy: cy, plaza: plaza, street: street,
                   lane: lane, garden: garden, scale: S };
    state._layoutCache[idx] = layout;
    return layout;
  }

  function planSite(state, idx, type) {
    var m = state.map, def = SC.footprint(state, type);
    var S = SC.scaleOf(state);
    var layout = villageLayout(state, idx), cx = layout.cx, cy = layout.cy;
    var mine = SC.buildings.list(state, idx);
    var all = [];
    for (var vi2 = 0; vi2 <= (state.rivals || []).length; vi2++)
      all = all.concat(SC.buildings.list(state, vi2));
    var occupied = {};
    all.forEach(function (b) {
      for (var y = b.y - S; y < b.y + b.h + S; y++)
        for (var x = b.x - S; x < b.x + b.w + S; x++)
          occupied[x + ',' + y] = 1;
    });
    // v1.4: wall segments are occupied ground; core buildings
    // belong inside the ring, farms/sawmill outside it.
    var wallRing = null;
    if (SC.walls) {
      var wv = SC.walls.of(state, idx);
      wallRing = (wv.pending && wv.pending.ring) || wv.ring;
      for (var vi3 = 0; vi3 <= (state.rivals || []).length; vi3++) {
        var wv3 = SC.walls.of(state, vi3);
        var segs3 = wv3.pending
          ? wv3.segments.concat(wv3.pending.segments) : wv3.segments;
        segs3.forEach(function (sg) {
          occupied[sg.x + ',' + sg.y] = 1;
        });
      }
    }
    function centreOf(b) { return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }
    var houses = mine.filter(function (b) { return b.type === 'house'; });
    var farms = mine.filter(function (b) { return b.type === 'farm'; });
    var defence = mine.filter(function (b) {
      return b.type === 'watchtower' || b.type === 'barracks' || b.type === 'smithy';
    });
    var ideal = ((ZONE_IDEAL[type] || 12) / 2 * S) +
      (type === 'house' ? houses.length * 0.3 * S : mine.length * 0.08 * S);
    // Local tree-density prefix sum (sawmill siting) — O(1) per
    // candidate instead of rescanning a 34x30 window each time.
    var treePS = null, psX0 = 0, psY0 = 0, psW = 0;
    if (type === 'sawmill' || type === 'house') {
      var pad = 6 * S, RR = 20 * S + pad;
      psX0 = Math.max(0, cx - RR); psY0 = Math.max(0, cy - RR);
      var psX1 = Math.min(m.w - 1, cx + RR), psY1 = Math.min(m.h - 1, cy + RR);
      psW = psX1 - psX0 + 2;
      treePS = new Int32Array(psW * (psY1 - psY0 + 2));
      for (var py = psY0; py <= psY1; py++)
        for (var px = psX0; px <= psX1; px++) {
          var nd0 = m.node[py * m.w + px];
          var v = (nd0 === N.TREE || nd0 === N.PINE) ? 1 : 0;
          var a = (py - psY0 + 1) * psW + (px - psX0 + 1);
          treePS[a] = v + treePS[a - 1] + treePS[a - psW] - treePS[a - psW - 1];
        }
    }
    function treesIn(xa, ya, xb, yb) {
      if (!treePS) return 0;
      xa = Math.max(psX0, xa); ya = Math.max(psY0, ya);
      xb = Math.min(psX0 + psW - 2, xb); yb = Math.min(psY0 + treePS.length / psW - 2, yb);
      if (xb < xa || yb < ya) return 0;
      var A = (yb - psY0 + 1) * psW + (xb - psX0 + 1);
      var B = (ya - psY0) * psW + (xb - psX0 + 1);
      var C = (yb - psY0 + 1) * psW + (xa - psX0);
      var D = (ya - psY0) * psW + (xa - psX0);
      return treePS[A] - treePS[B] - treePS[C] + treePS[D];
    }
    var best = null, bestScore = -1e9;
    for (var pass = 0; pass < 2 && !best; pass++) {
      var R = (pass === 0 ? 15 : 20) * S;
      for (var y0 = cy - R; y0 <= cy + R; y0++)
      for (var x0 = cx - R; x0 <= cx + R; x0++) {
        var ok = true, fertile = 0;
        for (var dy = 0; dy < def.h && ok; dy++)
        for (var dx = 0; dx < def.w; dx++) {
          var tx = x0 + dx, ty = y0 + dy;
          if (tx < 1 || ty < 1 || tx >= m.w - 1 || ty >= m.h - 1) { ok = false; break; }
          var i = ty * m.w + tx;
          if (m.terrain[i] === T.WATER || m.terrain[i] === T.SAND) { ok = false; break; }
          if (m.node[i] !== N.NONE) { ok = false; break; }
          if (occupied[tx + ',' + ty]) { ok = false; break; }
          if (layout.plaza[tx + ',' + ty]) { ok = false; break; }
          if (pass === 0 && (layout.street[tx + ',' + ty] ||
              (layout.lane && layout.lane[tx + ',' + ty]))) { ok = false; break; }
          if (m.terrain[i] === T.FERTILE) fertile++;
        }
        if (!ok) continue;
        // v1.6: ring zoning is a hard rule on the first pass —
        // a -160 score penalty still won when every outside
        // candidate was invalid (farm inside ring, 1/8 seeds).
        if (pass === 0 && wallRing) {
          var cIn = SC.walls.insideRing(wallRing,
            Math.round(x0 + def.w / 2), Math.round(y0 + def.h / 2));
          var outsideType = type === 'farm' || type === 'sawmill' ||
            type === 'stables' || type === 'quarry' ||
            type === 'mine' || type === 'dock' ||
            type === 'watchtower';
          if (outsideType && cIn) continue;
          if (!outsideType && !cIn) continue;
        }
        // Door tile (front-centre, south) must stay walkable.
        var doorX = x0 + Math.floor(def.w / 2), doorY = y0 + def.h;
        if (doorY >= m.h - 1) continue;
        var di = doorY * m.w + doorX;
        if (m.terrain[di] === T.WATER || m.node[di] !== N.NONE) continue;
        var doorBlocked = all.some(function (b) {
          return doorX >= b.x && doorX < b.x + b.w && doorY >= b.y && doorY < b.y + b.h;
        });
        if (doorBlocked) continue;
        var frontage = false;
        for (var fy = y0 - 1; fy <= y0 + def.h; fy++)
        for (var fx = x0 - 1; fx <= x0 + def.w; fx++)
          if (layout.street[fx + ',' + fy] || layout.plaza[fx + ',' + fy] ||
              (layout.lane && layout.lane[fx + ',' + fy])) frontage = true;
        var bx = x0 + def.w / 2, by = y0 + def.h / 2;
        var dist = Math.hypot(bx - cx, by - cy);
        var nearStreet = Math.min(Math.abs(bx - (cx - 0.5)), Math.abs(by - (cy + 6 * S)));
        var score = -Math.abs(dist - ideal) * 2.3 / S;
        var ring = (7 + mine.length * 0.55) * S;
        if (dist > ring) score -= (dist - ring) * 1.6 / S;
        if (frontage) score += (CIVIC[type] || type === 'house') ? 9 : 5;
        else if (nearStreet <= 2.5 * S) score += 3;
        if (layout.street[doorX + ',' + doorY] || layout.plaza[doorX + ',' + doorY]) score += 4;
        if (wallRing) {
          var inRing = SC.walls.insideRing(wallRing,
            Math.round(bx), Math.round(by));
          if (type === 'farm' || type === 'sawmill') {
            if (inRing) score -= 160; // fields/forest outside the walls
          } else if (type === 'stables' || type === 'quarry' ||
                     type === 'mine' || type === 'dock') {
            if (inRing) score -= 18; // industrial edge, outside preferred
          } else if (!inRing) {
            score -= 140; // core inside — extend decree handles overflow
          } else if (type === 'watchtower') {
            // Towers hug the ring so they watch gates and corners.
            var edgeD = Math.min(bx - wallRing.x0, wallRing.x1 - bx,
                                 by - wallRing.y0, wallRing.y1 - by);
            score += Math.max(0, 8 - edgeD) * 1.2;
          }
        }
        mine.forEach(function (b) { if (b.x === x0 || b.y === y0) score += 1.1; });
        function nearest(list) {
          var nd = 99;
          list.forEach(function (b) {
            var c = centreOf(b);
            nd = Math.min(nd, Math.hypot(bx - c.x, by - c.y));
          });
          return nd;
        }
        function avgDist(list) {
          if (!list.length) return 99;
          var s = 0;
          list.forEach(function (b) {
            var c = centreOf(b); s += Math.hypot(bx - c.x, by - c.y);
          });
          return s / list.length;
        }
        if (type === 'farm') {
          score += fertile * 9 / (S * S);
          if (fertile < 2 * S * S) score -= 40;
          if (farms.length) score -= Math.abs(nearest(farms) - 3.4 * S) * 1.7 / S;
          if (houses.length && nearest(houses) < 4.5 * S)
            score -= (4.5 * S - nearest(houses)) * 2.2 / S;
          if (frontage) score -= 4;
        } else {
          score -= fertile * (type === 'well' ? 2 : 5) / (S * S);
        }
        if (type === 'house') {
          var hTrees = treesIn(x0 - 4 * S, y0 - 4 * S,
                               x0 + def.w + 4 * S, y0 + def.h + 4 * S);
          score -= Math.max(0, hTrees - 10) * 0.22;
          if (houses.length) {
            score -= Math.abs(nearest(houses) - 3.6 * S) * 2.6 / S;
            score -= Math.max(0, avgDist(houses) - 7 * S) * 1.4 / S;
          }
          if (farms.length && nearest(farms) < 3.5 * S) score -= 3;
        }
        if (type === 'well' && houses.length) score -= avgDist(houses) * 3.2 / S;
        if (CIVIC[type]) score -= dist * (type === 'market' ? 2.0 : 1.3) / S;
        if (type === 'granary' && farms.length)
          score -= Math.abs(nearest(farms) - 4.2 * S) * 1.6 / S;
        if (type === 'sawmill') {
          var trees = treesIn(x0 - 5 * S, y0 - 5 * S,
                              x0 + def.w + 5 * S, y0 + def.h + 5 * S);
          score += Math.min(38, trees * 2.2 / S);
          if (houses.length && nearest(houses) < 4 * S)
            score -= (4 * S - nearest(houses)) * 1.8 / S;
        }
        if (type === 'stables') {
          // Industrial/residential edge: near farms, away from plaza.
          if (farms.length) score -= Math.abs(nearest(farms) - 5 * S) * 1.5 / S;
          if (dist < 6 * S) score -= 6;
        }
        if (type === 'dock') {
          var waterNear = 0;
          for (var wy = y0 - 2; wy <= y0 + def.h + 1; wy++)
            for (var wx = x0 - 2; wx <= x0 + def.w + 1; wx++)
              if (wx >= 0 && wy >= 0 && wx < m.w && wy < m.h &&
                  m.terrain[wy * m.w + wx] === T.WATER) waterNear++;
          score += waterNear * 2.4;
          if (!waterNear) score -= 60;
        }
        if (type === 'smithy' || type === 'barracks' || type === 'watchtower') {
          score += Math.min(dist, 9 * S) * 0.9 / S;
          if (defence.length) score -= Math.abs(nearest(defence) - 4.5 * S) * 1.2 / S;
          if (type === 'smithy' && houses.length && nearest(houses) < 3.5 * S) score -= 3;
        }
        // Deterministic hash jitter (no RNG draws: siting a building
        // must not perturb the sim's random stream).
        score += (((x0 * 73856093) ^ (y0 * 19349663) ^
                   (type.length * 83492791)) >>> 0) % 100 / 100 * 0.8;
        if (score > bestScore) { bestScore = score; best = { x: x0, y: y0, fertile: fertile, score: score }; }
      }
    }
    return best;
  }
  function findSite(state, type) { return planSite(state, 0, type); }
  function effectiveCost(state, type) {
    var cost = CFG.BUILDINGS[type].cost, out = {};
    var mul = SC.research && SC.research.has(state, 'masonry') ? 0.8 : 1;
    Object.keys(cost).forEach(function (k) {
      out[k] = Math.max(1, Math.round(cost[k] * mul));
    });
    return out;
  }
  function canAfford(state, cost) {
    return Object.keys(cost).every(function (k) { return state.stock[k] >= cost[k]; });
  }
  function payCost(state, cost) {
    Object.keys(cost).forEach(function (k) { state.stock[k] -= cost[k]; });
  }
  function costText(cost) {
    return Object.keys(cost).map(function (k) { return cost[k] + ' ' + k; }).join(', ');
  }
  function startConstruction(state, type, reason) {
    var site = null, deposit = null;
    if ((type === 'quarry' || type === 'mine') && SC.living) {
      // v1.5: mines are built OVER a discovered deposit.
      var ress = type === 'quarry' ? ['stone'] : ['iron', 'gold'];
      for (var ri = 0; ri < ress.length && !site; ri++) {
        if (SC.living.hasMine(state, 0, ress[ri]) ||
            SC.living.mineUnderConstruction(state, 0, ress[ri])) continue;
        var ds = SC.living.depositSite(state, 0, ress[ri]);
        if (ds) {
          site = ds;
          deposit = { res: ress[ri], amt: ds.amt, maxAmt: ds.amt,
                      tx: ds.tx, ty: ds.ty };
        }
      }
      if (!site) return false;
    } else {
      site = findSite(state, type);
    }
    if (!site) return false;
    var def = CFG.BUILDINGS[type];
    var cost = effectiveCost(state, type);
    payCost(state, cost);
    var b = SC.economy.addBuilding(state, type, site.x, site.y, false);
    if (deposit) {
      b.deposit = deposit;
      // The seam now lives in the mine's reserve; clear covered
      // deposit tiles so nobody scratches bare rock beside it.
      var mm = state.map;
      for (var dy2 = 0; dy2 < b.h; dy2++)
        for (var dx2 = 0; dx2 < b.w; dx2++) {
          var ii = (b.y + dy2) * mm.w + b.x + dx2;
          if (mm.node[ii] !== N.TREE && mm.node[ii] !== N.PINE) {
            mm.node[ii] = N.NONE; mm.nodeAmt[ii] = 0;
          }
        }
      SC.economy.rebuildBlocked(state);
      state._depositCache = {};
    }
    log(state, 'The village begins building a ' + def.name.toLowerCase() +
      ' (' + costText(cost) + '). ' + reason, 'build');
    var nearest = null, nd = 1e9;
    state.peasants.forEach(function (p) {
      if (p.carry || (SC.people && !SC.people.ableToWork(p))) return;
      var d = Math.hypot(p.x - (site.x + def.w / 2) * CFG.TILE,
                         p.y - (site.y + def.h / 2) * CFG.TILE);
      if (d < nd) { nd = d; nearest = p; }
    });
    if (nearest) { nearest.task = null; nearest.waitT = 0; }
    return b;
  }
  // Stage 2: the Stage 1 planner is gone — the KING decides (king.js).
  // This tick runs his brain, then executes the building part of his
  // current decree when the village can afford it. Job-level obedience
  // (gather weights, scouting, rest) happens in decide() below.
  function planner(state) {
    if (state.village && state.village.rebellion) return; // mob decides now
    SC.king.tickBrain(state);
    SC.king.updateMood(state);
    var decree = state.king.decree;
    if (!decree) return;
    // v1.4: wall decrees start a segment-by-segment project.
    var wallType = (SC.king.DECREES[decree.id] || {}).wall;
    if (wallType && SC.walls) {
      SC.walls.startProject(state, 0, wallType);
      return;
    }
    var buildType = (SC.king.DECREES[decree.id] || {}).build;
    if (!buildType) return;
    if (state.buildings.some(function (b) { return !b.done; })) return;
    var cap = SC.king.caps(state)[buildType];
    var have = state.buildings.filter(function (b) { return b.type === buildType; }).length;
    if (have >= cap) return;
    if (!canAfford(state, effectiveCost(state, buildType))) return; // gather first
    startConstruction(state, buildType, 'By decree of ' + state.king.name + '.');
  }

  // ---------- peasant decisions ----------
  var JOB_FOR = { wood: 'Woodcutter', stone: 'Stone miner', food: 'Forager', farm: 'Farmer', iron: 'Iron miner', gold: 'Gold miner', hunt: 'Hunter', fish: 'Fisherman' };
  function needScore(state, res) {
    // Targets are the KING's: a greedy king is never satisfied, a
    // generous one stops hoarding early (king.js computeMods).
    var target = SC.king.stockTarget(state, res);
    return Math.max(0, (target - state.stock[res]) / target);
  }
  // How hard the current decree pushes each gathering job.
  function decreeJobWeights(state) {
    var w = { wood: 1, stone: 1, food: 1, farm: 1, scout: 0, iron: 1, gold: 1, hunt: 0.8, fish: 0.8 }; // v1.6
    var d = state.king.decree && state.king.decree.id;
    if (d === 'stockpile_food') { w.food = 2.3; w.farm = 2.3; w.hunt = 1.8; w.fish = 1.8; w.wood = 0.55; w.stone = 0.45; }
    else if (d === 'stockpile_wood') { w.wood = 2.4; w.stone = 0.5; w.food = 0.7; }
    else if (d === 'stockpile_stone') { w.stone = 2.6; w.wood = 0.6; w.food = 0.7; }
    else if (d === 'build_farm') { w.wood = 1.9; w.food = 0.9; }
    else if (d === 'build_house') { w.wood = 2.0; w.stone = 1.5; w.food = 0.7; }
    else if (d === 'fortify') { w.stone = 2.4; w.wood = 1.8; w.food = 0.65; }
    else if (d === 'scout') { w.scout = 1; w.food = 0.8; }
    else if (d === 'mine_iron') { w.iron = 2.8; w.wood = 0.6; w.food = 0.7; }
    else if (d === 'mine_gold') { w.gold = 2.8; w.wood = 0.6; w.food = 0.7; }
    else if (d === 'raise_militia') { w.food = 1.15; w.iron = 1.5; }
    else if (d === 'build_quarry') { w.wood = 2.0; w.food = 0.75; }
    else if (d === 'build_mine') { w.wood = 2.0; w.stone = 1.4; w.food = 0.75; }
    else if (d === 'raise_palisade' || d === 'extend_walls') {
      w.wood = 2.5; w.stone = 0.5; w.food = 0.8;
    }
    else if (d === 'upgrade_walls') { w.stone = 2.5; w.wood = 1.4; w.food = 0.8; }
    else if (d === 'repair_walls') { w.wood = 1.8; w.stone = 1.8; w.food = 0.85; }
    else if (d && d.indexOf('build_') === 0) {
      // v1.2: gather whatever the new building costs.
      var bdef = SC.king.DECREES[d];
      var cost = bdef && CFG.BUILDINGS[bdef.build]
        ? CFG.BUILDINGS[bdef.build].cost : {};
      Object.keys(cost).forEach(function (r) {
        if (w[r] !== undefined) w[r] = Math.max(w[r], 2.1);
      });
      w.food = Math.max(w.food, 0.65);
    }
    // v1.4: a wall project starved of its material pulls gatherers
    // off the farm — timber first, or the ring never closes.
    if (SC.walls) {
      var wp = SC.walls.of(state, 0).project;
      if (wp && (wp.type === 'build' || wp.type === 'extend') &&
          state.stock.wood < 25 && state.stock.food > 60) {
        w.wood = Math.max(w.wood, 3.4); w.farm = Math.min(w.farm, 0.35);
      }
      if (wp && wp.type === 'upgrade' && state.stock.stone < 25 &&
          state.stock.food > 60) {
        w.stone = Math.max(w.stone, 3.4); w.farm = Math.min(w.farm, 0.4);
      }
    }
    return w;
  }
  function restTask(state, p, label) {
    var t = tileOf(p);
    p.job = label === 'Celebrating' ? 'Celebrating' : 'Resting';
    p.task = { type: 'rest', phase: 'wait', label: label + ' by the town hall' };
    p.idleReason = 'the king decreed rest';
    p.waitT = state.rng.range(4, 8);
    if (!SC.people || SC.people.isAdult(p)) state.stats.rests++;
    setPath(state, p, findPathToBuilding(state, t.x, t.y, townHall(state)));
  }
  function clampTile(state, x) { return Math.max(1, Math.min(state.map.w - 2, x)); }
  function clampTileY(state, y) { return Math.max(1, Math.min(state.map.h - 2, y)); }
  function goHome(state, p, label, job) {
    var t = tileOf(p);
    var home = SC.people ? SC.people.homeBuilding(state, p) : null;
    p.job = job || p.job;
    p.task = { type: 'home', phase: 'wait', label: label };
    p.idleReason = label.toLowerCase();
    p.waitT = state.rng.range(3, 7);
    setPath(state, p, findPathToBuilding(state, t.x, t.y, home || townHall(state)));
  }
  function decide(state, p) {
    var t = tileOf(p);
    // Stage 4: people first, jobs second.
    if (p.status === 'marching') {
      p.job = 'Rebelling';
      p.task = { type: 'march', phase: 'go', label: 'Marching on the town hall' };
      p.idleReason = 'marching on the town hall';
      setPath(state, p, findPathToBuilding(state, t.x, t.y, townHall(state)));
      return;
    }
    if (p.leaving) {
      var m = state.map;
      var ex = p.x < m.w * CFG.TILE / 2 ? 2 : m.w - 3;
      var ey = Math.max(2, Math.min(m.h - 3, t.y));
      p.job = 'Leaving';
      p.task = { type: 'leave', phase: 'go', label: 'Leaving the village' };
      p.idleReason = 'leaving the village for good';
      if (!setPath(state, p, findPath(state, t.x, t.y, ex, ey)) &&
          !setPath(state, p, findPathAdjacent(state, t.x, t.y, ex, ey))) {
        // No road out (water): they slip away regardless.
        if (SC.people) SC.people.removePerson(state, p, 'left');
      }
      return;
    }
    if (SC.people && SC.people.isChild(p)) {
      var parent = p.parentIds.length
        ? SC.people.personById(state, p.parentIds[0]) : null;
      p.job = 'Child';
      p.task = { type: 'child', phase: 'wait',
                 label: parent ? 'Playing near ' + parent.name : 'Playing near home' };
      p.idleReason = 'playing near home';
      p.waitT = state.rng.range(2.5, 6);
      var dest = parent ? tileOf(parent) : null;
      var homeB = SC.people.homeBuilding(state, p);
      if (dest && state.rng.chance(0.6))
        setPath(state, p, findPath(state, t.x, t.y,
          clampTile(state, dest.x + state.rng.int(-2, 2)),
          clampTileY(state, dest.y + state.rng.int(-2, 2))));
      else if (homeB)
        setPath(state, p, findPathToBuilding(state, t.x, t.y, homeB));
      return;
    }
    if (p.sick) { goHome(state, p, 'Sick in bed', 'Sick'); return; }
    if (p.status === 'refusing' &&
        state.stock.food > state.peasants.length * 3) {
      goHome(state, p, 'Refusing to work', 'Refusing');
      p.idleReason = 'refusing to work until things improve';
      return;
    }
    // Starving refusers still forage/hunt/fish for their own
    // families — hunger breaks a strike before it breaks a village,
    // which keeps a cruel reign recoverable instead of a death spiral.
    if (state.time < (p.fleeUntil || 0)) {
      goHome(state, p, 'Fleeing to safety', 'Fleeing');
      return;
    }
    // Stage 5: militia guard and patrol instead of gathering. They still
    // eat, count in the population, and can fall in battle (rivals.js).
    if (p.militia) {
      p.job = 'Soldier';
      // v1.4: during a siege (or when counsel manned the walls)
      // militia hold the inside of the threatened gate.
      var siegeGate = SC.walls ? SC.walls.of(state, 0).siegeGate : null;
      if (siegeGate) {
        var inside = SC.walls.gateInsideTile(state, 0, siegeGate);
        p.task = { type: 'guard', phase: 'wait',
                   label: '⚔️ Holding the gate' };
        p.idleReason = 'manning the walls';
        p.waitT = state.rng.range(3, 6);
        if (inside) setPath(state, p, findPath(state, t.x, t.y,
          clampTile(state, inside.x + state.rng.int(-2, 2)),
          clampTileY(state, inside.y + state.rng.int(-1, 1))));
        return;
      }
      var towerB = state.buildings.filter(function (b) {
        return b.type === 'watchtower' && b.done;
      })[0];
      var guardB = towerB && state.rng.chance(0.45) ? towerB : townHall(state);
      p.task = { type: 'guard', phase: 'wait',
                 label: '⚔️ Guarding the village' };
      p.idleReason = 'on militia duty';
      p.waitT = state.rng.range(3, 7);
      if (guardB && state.rng.chance(0.75))
        setPath(state, p, findPathToBuilding(state, t.x, t.y, guardB));
      else {
        var gS = SC.scaleOf(state);
        var gx = clampTile(state, state.map.start.x + state.rng.int(-8 * gS, 8 * gS));
        var gy = clampTileY(state, state.map.start.y + state.rng.int(-6 * gS, 8 * gS));
        if (walkable(state, gx, gy)) setPath(state, p, findPath(state, t.x, t.y, gx, gy));
      }
      return;
    }
    // 0b) Stage 6 research decree: one scholar studies at the town
    // hall (theology: at the shrine). Only when food is not critical,
    // so study never starves the village.
    if (state.king.decree && state.king.decree.id === 'research' &&
        SC.research && state.stock.food > 35) {
      var rs = SC.research.ensure(state);
      var scholars = state.peasants.filter(function (q) {
        return q !== p && q.task && q.task.type === 'study';
      }).length;
      if (rs.current && scholars < 1) {
        var studyB = (SC.buildings.has(state, 0, 'library')
          ? buildingByType(state, 'library') : null) ||
          (SC.research.has(state, 'theology')
          ? buildingByType(state, 'shrine') : null) || townHall(state);
        rs.scholarId = p.id;
        p.job = 'Scholar';
        p.task = { type: 'study', phase: 'go',
                   label: 'Studying ' + SC.research.TECHS[rs.current].name };
        if (setPath(state, p, findPathToBuilding(state, t.x, t.y, studyB)))
          return;
        p.task = null; rs.scholarId = null;
      }
    }
    // 1) Construction needs a builder (one per site, able adults only).
    state.buildings.forEach(function (b) {
      if (!b.done && b.builderId !== null && b.builderId !== p.id) {
        var builder = SC.people ? SC.people.personById(state, b.builderId) : null;
        // v1.6: a builder recruited to militia froze construction
        // forever (militia branch returns before building).
        if (!builder || builder.militia || builder.sick ||
            builder.leaving || !SC.people.ableToWork(builder))
          b.builderId = null;
      }
    });
    var site = state.buildings.filter(function (b) {
      return !b.done && (b.builderId === null || b.builderId === p.id);
    })[0];
    if (site) {
      site.builderId = p.id;
      p.job = 'Builder';
      p.task = { type: 'build', phase: 'go', buildingId: site.id,
                 label: 'Building the ' + site.name.toLowerCase() };
      if (!setPath(state, p, findPathToBuilding(state, t.x, t.y, site))) {
        site.builderId = null; p.task = null;
      } else return;
    }
    // 1a) v1.4 wall project: builders hammer segment by segment.
    // A royal project persists across decrees, but starving people
    // gather food first. Builders stand beside the segment (the
    // inside where possible) and gates always let them home, so
    // nobody walls themselves out.
    var wallProj = SC.walls ? SC.walls.of(state, 0).project : null;
    if (SC.walls && wallProj &&
        state.stock.food > (wallProj.type === 'repair' ? 15 : 40)) {
      var wseg = SC.walls.claimWork(state, p);
      if (wseg) {
        p.job = 'Builder';
        var wlabel = SC.walls.of(state, 0).project.type === 'repair'
          ? 'Repairing the walls'
          : SC.walls.of(state, 0).project.type === 'upgrade'
          ? 'Raising stone walls' : 'Raising the palisade';
        p.task = { type: 'wall', phase: 'go',
                   segKey: wseg.x + ',' + wseg.y, label: wlabel };
        if (!setPath(state, p,
              findPathAdjacent(state, t.x, t.y, wseg.x, wseg.y))) {
          wseg.builderId = null; p.task = null;
        } else return;
      }
    }
    // 1b) The king decreed rest & celebration: down tools (unless the
    // stores are truly empty — even a kind king feeds people first).
    if (state.time < state.celebrateUntil && state.stock.food > 35) {
      restTask(state, p, 'Celebrating');
      return;
    }
    var weights = decreeJobWeights(state);
    // 1c) Scout decree: send up to 2-3 scouts even if work is waiting.
    if (weights.scout && state.stock.food > 30) {
      var scouts = state.peasants.filter(function (q) {
        return q !== p && q.task && q.task.type === 'scout';
      }).length;
      var wantScouts = (SC.king.has(state.king, 'ambitious') ||
                        SC.king.has(state.king, 'paranoid')) ? 3 : 2;
      if (state.peasants.length > 12) wantScouts += 1;
      if (scouts < wantScouts && scout(state, p)) return;
    }
    // 2) Score gathering jobs by need x the king's decree, shared out.
    var counts = { wood: 0, stone: 0, food: 0, farm: 0, iron: 0, gold: 0,
                   hunt: 0, fish: 0 };
    state.peasants.forEach(function (q) {
      if (q !== p && q.task && counts[q.task.res] !== undefined) counts[q.task.res]++;
      if (q !== p && q.task && q.task.type === 'farm') counts.farm++;
      if (q !== p && q.task && q.task.type === 'hunt') counts.hunt++;
      if (q !== p && q.task && q.task.type === 'fish') counts.fish++;
    });
    var farms = state.buildings.filter(function (b) { return b.type === 'farm' && b.done; });
    // v1.5: stone/iron/gold come ONLY from a built quarry/mine over
    // the deposit. No mine, no mining — the king must decree one.
    var quarry = SC.living ? SC.living.mineFor(state, 0, 'stone') : null;
    var ironMine = SC.living ? SC.living.mineFor(state, 0, 'iron') : null;
    var goldMine = SC.living ? SC.living.mineFor(state, 0, 'gold') : null;
    var foodNeed = needScore(state, 'food');
    var options = [
      { res: 'wood', score: needScore(state, 'wood') * 1.0 * weights.wood },
      { res: 'food', score: foodNeed * 1.15 * weights.food },
      { res: 'hunt', score: foodNeed * 1.05 * (weights.hunt || 0.8) },
      { res: 'fish', score: foodNeed * 1.0 * (weights.fish || 0.8) }
    ];
    if (quarry)
      options.push({ res: 'stone', mine: quarry,
                     score: needScore(state, 'stone') * 0.95 * weights.stone });
    if (ironMine)
      options.push({ res: 'iron', mine: ironMine,
                     score: needScore(state, 'iron') * 0.95 * weights.iron });
    if (goldMine)
      options.push({ res: 'gold', mine: goldMine,
                     score: needScore(state, 'gold') * 0.9 * weights.gold });
    options.forEach(function (o) {
      o.score = o.score / (1 + (counts[o.res] || 0) * 0.9);
      // Job stickiness: a worker keeps their trade unless need
      // clearly pulls elsewhere (less thrash, shorter trips).
      if (p.lastRes === o.res) o.score *= 1.3;
    });
    options.sort(function (a, b) { return b.score - a.score; });

    // A farmer beats foraging once a farm exists and food is wanted.
    if (farms.length && counts.farm < farms.length &&
        needScore(state, 'food') * weights.farm > 0.08) {
      var farm = farms[counts.farm % farms.length];
      p.job = 'Farmer';
      p.task = { type: 'farm', phase: 'go', buildingId: farm.id, res: 'food',
                 label: 'Working the farm' };
      if (setPath(state, p, findPathToBuilding(state, t.x, t.y, farm))) {
        maybeLogSwitch(state, p, 'food');
        return;
      }
      p.task = null;
    }
    for (var i = 0; i < options.length; i++) {
      var opt = options[i], res = opt.res;
      if (opt.score <= 0.03) break; // stores full: scout/rest instead
      if (res === 'hunt' && SC.living) {
        if (counts.hunt >= 2) continue;
        var prey = SC.living.nearestWild(state, t, 72);
        if (!prey) continue;
        var ptx = Math.floor(prey.x / CFG.TILE), pty = Math.floor(prey.y / CFG.TILE);
        p.job = 'Hunter';
        p.task = { type: 'hunt', phase: 'go', res: 'food', animalId: prey.id,
                   tx: ptx, ty: pty, label: 'Stalking ' + prey.kind };
        if (setPath(state, p, findPathAdjacent(state, t.x, t.y, ptx, pty))) {
          maybeLogSwitch(state, p, 'hunt'); return;
        }
        p.task = null; continue;
      }
      if (res === 'fish' && SC.living) {
        if (counts.fish >= 2) continue;
        var dock = state.buildings.filter(function (b) {
          return b.type === 'dock' && b.done;
        })[0];
        var shore = dock ? { x: dock.x + Math.floor(dock.w / 2), y: dock.y + dock.h }
                         : SC.living.nearestShore(state, t, 52);
        if (!shore) continue;
        p.job = 'Fisherman';
        p.task = { type: 'fish', phase: 'go', res: 'food',
                   tx: shore.x, ty: shore.y, dock: !!dock,
                   label: dock ? 'Heading to the dock' : 'Heading to the shore' };
        var fpath = dock
          ? findPathToBuilding(state, t.x, t.y, dock)
          : findPath(state, t.x, t.y, shore.x, shore.y);
        if (setPath(state, p, fpath)) { maybeLogSwitch(state, p, 'fish'); return; }
        p.task = null; continue;
      }
      if (opt.mine) {
        p.job = JOB_FOR[res];
        p.task = { type: 'mine', phase: 'go', res: res,
                   buildingId: opt.mine.id,
                   label: 'Heading to the ' + opt.mine.name.toLowerCase() };
        if (setPath(state, p, findPathToBuilding(state, t.x, t.y, opt.mine))) {
          maybeLogSwitch(state, p, res); return;
        }
        p.task = null; continue;
      }
      var target = null;
      if (res === 'wood') target = nearestNode(state, t, [N.TREE, N.PINE]);
      else target = nearestFertile(state, t);
      if (!target) continue;
      p.job = JOB_FOR[res];
      p.task = { type: 'gather', phase: 'go', res: res, tx: target.x, ty: target.y,
                 label: res === 'wood' ? 'Heading to the trees'
                      : 'Foraging for food' };
      var path = res === 'food'
        ? findPath(state, t.x, t.y, target.x, target.y)
        : findPathAdjacent(state, t.x, t.y, target.x, target.y);
      if (setPath(state, p, path)) { maybeLogSwitch(state, p, res); return; }
      p.task = null;
    }
    // 3) Nothing needed: scout the fog (how eagerly depends on the king),
    // else rest at home.
    if (state.rng.chance(state.king.mods.idleScout) && scout(state, p)) return;
    p.job = 'Idle';
    p.idleReason = 'stores are full and the near wilds are mapped';
    p.task = { type: 'rest', phase: 'wait', label: 'Resting by the town hall' };
    p.waitT = state.rng.range(2, 5);
    var th = townHall(state);
    setPath(state, p, findPathToBuilding(state, t.x, t.y, th));
  }
  function maybeLogSwitch(state, p, res) {
    if (p.lastRes === res) return;
    var prev = p.lastRes; p.lastRes = res;
    if (!prev || state.time - state.jobLogT < 25) return;
    state.jobLogT = state.time;
    if (needScore(state, res) > 0.35) {
      var why = { wood: 'Wood is running low', stone: 'Stone is running low',
                  food: 'Food is running low', iron: 'The militia needs iron',
                  gold: 'The treasury wants gold', hunt: 'Food is running low',
                  fish: 'Food is running low' }[res];
      log(state, why + ', so ' + p.name + ' switched to ' +
        (JOB_FOR[res] || res).toLowerCase() + ' work.', 'work');
    }
  }
  function scout(state, p) {
    var m = state.map, t = tileOf(p);
    var best = null, bestD = 1e9;
    for (var tries = 0; tries < 140; tries++) {
      var a = state.rng.range(0, Math.PI * 2);
      var range = state.king.mods.scout; // cautious close, ambitious far
      var scoutMul = SC.scaleOf(state) === 2 ? 2.6 : 1;
      var d = state.rng.range(range[0], range[1]) * scoutMul;
      var x = Math.round(m.start.x + Math.cos(a) * d);
      var y = Math.round(m.start.y + Math.sin(a) * d);
      if (x < 2 || y < 2 || x >= m.w - 2 || y >= m.h - 2) continue;
      if (state.explored[y * m.w + x]) continue;
      var dd = Math.hypot(x - t.x, y - t.y);
      if (dd < bestD) { bestD = dd; best = { x: x, y: y }; }
    }
    if (!best) return false;
    // Walk toward the frontier; stop at the nearest reachable tile to it.
    var path = findPath(state, t.x, t.y, best.x, best.y);
    if (!path) {
      path = findPathAdjacent(state, t.x, t.y, best.x, best.y);
    }
    if (!path || !path.length) return false;
    p.job = 'Scout';
    p.task = { type: 'scout', phase: 'go', label: 'Scouting the wilds' };
    return setPath(state, p, path);
  }

  function haulHome(state, p) {
    var t = tileOf(p), th = townHall(state);
    p.task.phase = 'haul';
    p.task.label = 'Hauling ' + p.carry.amt + ' ' + p.carry.res + ' home';
    if (!setPath(state, p, findPathToBuilding(state, t.x, t.y, th))) {
      // Town hall unreachable (should not happen): deposit anyway, stay sane.
      deposit(state, p);
    }
  }
  function deposit(state, p) {
    if (!p.carry) return;
    state.stock[p.carry.res] += p.carry.amt;
    state.stats.gathered[p.carry.res] += p.carry.amt;
    state.stats.trips++;
    p.carry = null;
    p.task = null;
    if ((!SC.people || SC.people.isAdult(p)) &&
        state.rng.chance(state.king.mods.restBreak)) {
      p.waitT = state.rng.range(2, 4.5);
      p.idleReason = 'taking a short rest the king allows';
      state.stats.rests++;
    }
  }

  function tickPeasant(state, p, dt) {
    if (!p.task) {
      if (p.waitT > 0) { p.waitT -= dt; p.idleReason = 'catching their breath'; return; }
      decide(state, p);
      if (!p.task) { p.waitT = 1; p.idleReason = 'no work found'; return; }
    }
    var task = p.task, m = state.map;
    if (task.phase === 'go' || task.phase === 'haul') {
      if (followPath(state, p, dt)) {
        if (task.phase === 'haul') { deposit(state, p); return; }
        if (task.type === 'gather' || task.type === 'farm' ||
            task.type === 'hunt' || task.type === 'fish' ||
            task.type === 'mine') {
          task.phase = 'work';
          p.workT = (task.type === 'farm' ? CFG.FARM_WORK_SECONDS
                     : task.type === 'hunt' ? 3.2
                     : task.type === 'fish' ? 9.0
                     : task.type === 'mine' ? 6.0
                     : CFG.WORK_SECONDS) /
            (state.king.mods.pace * (p.paceMul || 1) *
             (state.eventMods ? state.eventMods.paceMul : 1));
          task.label = task.type === 'farm' ? 'Tending the crops'
            : task.type === 'hunt' ? '🏹 Loosing an arrow'
            : task.type === 'fish' ? '🎣 Fishing'
            : task.type === 'mine' ? (task.res === 'stone'
                ? '⛏️ Quarrying stone' : '⛏️ Mining ' + task.res)
            : task.res === 'wood' ? 'Chopping wood' : 'Gathering food';
        } else if (task.type === 'study') {
          task.phase = 'work';
          var cur = SC.research && SC.research.researchOf(state, 0).current;
          task.label = cur ? 'Studying ' + SC.research.TECHS[cur].name
                           : 'Studying';
          p.workT = 6;
        } else if (task.type === 'build') {
          task.phase = 'work'; task.label = 'Building the ' +
            (buildingOf(state, task.buildingId) || {}).name;
        } else if (task.type === 'wall') {
          task.phase = 'work';
          task.label = SC.walls && SC.walls.of(state, 0).project &&
            SC.walls.of(state, 0).project.type === 'repair'
            ? 'Repairing the walls' : 'Hammering the wall into place';
        } else if (task.type === 'leave') {
          log(state, p.name + ' is gone beyond the wilds. Perhaps ' +
            'another village will treat them better.', 'unrest');
          if (SC.people) SC.people.removePerson(state, p, 'left');
          return;
        } else if (task.type === 'march' || task.type === 'home' ||
                   task.type === 'child') {
          task.phase = 'wait';
          if (!p.waitT || p.waitT <= 0) p.waitT = state.rng.range(2, 5);
        } else { p.task = null; p.waitT = state.rng.range(0.2, 1); }
      }
      return;
    }
    if (task.phase === 'wait') {
      if (p.path && p.pathI < p.path.length) { followPath(state, p, dt); return; }
      p.waitT -= dt;
      if (p.waitT <= 0) p.task = null;
      return;
    }
    if (task.phase === 'work') {
      p.moving = false; p.bob += dt * 7;
      if (task.type === 'build') {
        var b = buildingOf(state, task.buildingId);
        if (!b || b.done) { p.task = null; return; }
        b.progress += dt * state.king.mods.pace * (p.paceMul || 1) *
          (state.eventMods ? state.eventMods.paceMul : 1);
        if (b.progress >= b.buildSeconds) {
          b.done = true; b.builderId = null; state.stats.built++;
          SC.economy.rebuildBlocked(state);
          log(state, p.name + ' finished the ' + b.name.toLowerCase() + '. ' +
            (b.type === 'farm' ? 'Food will grow here now.'
             : b.type === 'house' ? 'Room for ' + SC.economy.housingCap(state) + ' people now.'
             : b.type === 'watchtower' ? 'Its watch pushes back the fog.'
             : (CFG.BUILDINGS[b.type].effect || '')), 'build');
          p.task = null;
          if (SC.people) SC.people.assignHomes(state);
        }
        return;
      }
      if (task.type === 'wall') {
        var seg = SC.walls ? SC.walls.segmentByKey(state, task.segKey) : null;
        var proj = SC.walls ? SC.walls.of(state, 0).project : null;
        if (!seg || !proj) { p.task = null; return; }
        seg.progress += dt * state.king.mods.pace * (p.paceMul || 1) *
          (state.eventMods ? state.eventMods.paceMul : 1);
        if (seg.progress >= SC.walls.workSecondsFor(state, seg)) {
          SC.walls.finishSegment(state, 0, seg);
          p.task = null; p.waitT = 0.2;
        }
        return;
      }
      if (task.type === 'study') {
        // Stay at the books while the decree stands; research.tick
        // does the counting. Re-decide when it changes/completes.
        if (!state.king.decree || state.king.decree.id !== 'research' ||
            !(SC.research && SC.research.researchOf(state, 0).current)) {
          p.task = null; p.waitT = 0.2;
        }
        return;
      }
      p.workT -= dt;
      if (p.workT > 0) return;
      if (task.type === 'hunt') {
        var prey2 = SC.living ? SC.living.ensure(state).animals.filter(
          function (a) { return a.id === task.animalId; })[0] : null;
        if (!prey2) { p.task = null; p.waitT = 0.3; return; }
        if (Math.hypot(prey2.x - p.x, prey2.y - p.y) > CFG.TILE * 6.5) {
          log(state, '🏹 The ' + prey2.kind + ' outran ' + p.name + '.',
            'work');
          p.task = null; p.waitT = 0.4; return;
        }
        var hunt = SC.living.huntResolve(state, p, prey2);
        if (hunt.meat) {
          p.carry = { res: 'food', amt: hunt.meat };
          log(state, '🏹 ' + p.name + ' brought down a ' + hunt.kind +
            ' — ' + hunt.meat + ' food for the stores.', 'work');
          haulHome(state, p);
        } else {
          log(state, '🏹 The ' + prey2.kind + ' bolted from ' + p.name +
            (hunt.wounded ? ', wounded but gone.' : '.'), 'work');
          p.task = null; p.waitT = 0.4;
        }
        return;
      }
      if (task.type === 'fish') {
        var fx2 = SC.buildings.effects(state, 0);
        var catchAmt = Math.round((4 + state.rng.int(0, 4)) * fx2.fishYield *
          (state.eventMods ? state.eventMods.yieldMul : 1));
        state.stats.fished = (state.stats.fished || 0) + catchAmt;
        p.carry = { res: 'food', amt: Math.max(3, catchAmt) };
        haulHome(state, p);
        return;
      }
      if (task.type === 'mine') {
        var mb = buildingOf(state, task.buildingId);
        if (!mb || !mb.deposit || mb.deposit.amt <= 0) {
          p.task = null; return;
        }
        var bfx2 = SC.buildings.effects(state, 0);
        var mamt = Math.round(CFG.CARRY[task.res] * bfx2.mineYield *
          (SC.research && SC.research.has(state, 'ironworking') &&
           task.res !== 'stone' ? 1.2 : 1));
        mamt = Math.min(mamt, Math.ceil(mb.deposit.amt));
        mb.deposit.amt -= mamt;
        if (mb.deposit.amt <= 0) {
          log(state, '⛏️ The ' + mb.name.toLowerCase() + ' is worked out — ' +
            'the ' + task.res + ' seam is exhausted. A new deposit must be found.',
            'warn');
          state._depositCache = {};
        }
        p.carry = { res: task.res, amt: mamt };
        haulHome(state, p);
        return;
      }
      if (task.type === 'farm') {
        var yieldMul = state.eventMods ? state.eventMods.yieldMul : 1;
        if (SC.research && SC.research.has(state, 'crop_rotation'))
          yieldMul *= 1.35;
        p.carry = { res: 'food',
                    amt: Math.max(2, Math.round(CFG.CARRY.farmFood * yieldMul)) };
        haulHome(state, p);
        return;
      }
      // gather (v1.2: sawmill/smithy raise haul sizes)
      var amt = CFG.CARRY[task.res];
      var bfx = SC.buildings.effects(state, 0);
      if (task.res === 'wood') amt = Math.round(amt * bfx.woodYield);
      if (task.res === 'food' && state.eventMods)
        amt = Math.max(2, Math.round(amt * state.eventMods.yieldMul));
      if (task.res !== 'food') {
        var i = idx(state, task.tx, task.ty);
        if (m.nodeAmt[i] <= 0 || m.node[i] === N.NONE) { p.task = null; return; }
        amt = Math.min(amt, Math.ceil(m.nodeAmt[i]));
        m.nodeAmt[i] -= amt;
        if (m.nodeAmt[i] <= 0) {
          var wasTree = m.node[i] === N.TREE || m.node[i] === N.PINE;
          m.node[i] = N.NONE;
          SC.economy.rebuildBlocked(state);
          if (wasTree && state.rng.chance(0.3))
            log(state, p.name + ' felled a tree. The clearing grows.', 'work');
        }
      }
      p.carry = { res: task.res, amt: amt };
      haulHome(state, p);
    }
  }

  // ---------- the king in the world (Stage 2) ----------
  // He walks his realm according to his nature: pious kings kneel at the
  // shrine, warlike/paranoid kings patrol, ambitious kings inspect the
  // building site, lazy kings nap. A shrine decree sends him to pray —
  // but there is no prayer/advice UI yet (Stage 3); the log says so.
  function kingGoTo(state, k, building) {
    var t = tileOf(k);
    var path = findPathToBuilding(state, t.x, t.y, building);
    if (path) { setPath(state, k, path); return true; }
    return false;
  }
  function buildingByType(state, type) {
    return state.buildings.filter(function (b) { return b.type === type; })[0];
  }
  function arriveShrine(state, k) {
    k.shrineVisits++;
    k.lastShrineVisitAt = state.time;
    k.faith = Math.min(100, k.faith + (SC.research &&
      SC.research.has(state, 'theology') ? 3.0 : 1.6));
    k.actionPhase = 'wait'; k.waitT = SC.king.has(k, 'pious') ? 6 : 4;
    k.job = 'Praying at the shrine';
    if (k.shrineVisits === 1 || state.time - k.lastShrineLogAt > 40) {
      k.lastShrineLogAt = state.time;
      log(state, '🙏 ' + k.name + ' kneels at your shrine in prayer. ' +
        'He asks nothing this time — just kneels a while.', 'god');
    }
  }
  function tickKing(state, dt) {
    var k = state.king, m = state.map;
    if (state.village && state.village.rebellion) {
      if (k.path && k.pathI < k.path.length) followPath(state, k, dt);
      else { k.moving = false; k.job = 'Facing the mob'; }
      return;
    }
    // Stage 3: on his way to pray / kneeling — prayer.js drives this.
    if (state.prayer && (state.prayer.phase === 'going' ||
                         state.prayer.phase === 'kneeling' ||
                         state.prayer.phase === 'open')) {
      if (k.path && k.pathI < k.path.length) {
        if (followPath(state, k, dt) && SC.prayer) SC.prayer.arrive(state);
      } else if (state.prayer.phase === 'going' && SC.prayer) {
        SC.prayer.arrive(state); // already beside the shrine
      }
      return;
    }
    if (k.path && k.pathI < k.path.length) {
      if (followPath(state, k, dt)) {
        if (k.action === 'shrine') arriveShrine(state, k);
        else {
          k.actionPhase = 'wait';
          k.waitT = state.rng.range(2, 6) *
            (SC.king.has(k, 'lazy') ? 2.2 : 1);
          if (k.action === 'nap') k.job = 'Napping';
          else if (k.action === 'inspect') k.job = 'Inspecting the works';
          else if (k.action === 'patrol') k.job = 'Patrolling';
          else k.job = 'Ruling';
        }
      }
      return;
    }
    k.moving = false;
    if (k.actionPhase === 'wait') {
      k.waitT -= dt;
      if (k.waitT > 0 && !k.pendingShrine) return;
      k.actionPhase = 'idle'; k.action = 'wander'; k.job = 'Ruling';
    }
    // A shrine decree (or a pious whim) sends him to pray first.
    var shrine = buildingByType(state, 'shrine');
    var shrineCooldown = SC.king.has(k, 'pious') ? 26 : 60;
    if (shrine && (k.pendingShrine ||
        (state.time - k.lastShrineVisitAt > shrineCooldown &&
         state.rng.chance(k.mods.shrine)))) {
      k.pendingShrine = false;
      if (kingGoTo(state, k, shrine)) {
        k.action = 'shrine'; k.actionPhase = 'go'; k.job = 'Going to the shrine';
        return;
      }
    }
    var t = tileOf(k), path = null;
    var site = state.buildings.filter(function (b) { return !b.done; })[0];
    if (site && (SC.king.has(k, 'ambitious') || SC.king.has(k, 'industrious')) &&
        state.rng.chance(0.55)) {
      if (kingGoTo(state, k, site)) {
        k.action = 'inspect'; k.actionPhase = 'go'; k.job = 'Inspecting the works';
        return;
      }
    }
    if (SC.king.has(k, 'lazy') && state.rng.chance(0.45)) {
      var th = townHall(state);
      if (th && kingGoTo(state, k, th)) {
        k.action = 'nap'; k.actionPhase = 'go'; k.job = 'Off for a nap';
        return;
      }
    }
    var patrol = SC.king.has(k, 'warlike') || SC.king.has(k, 'paranoid');
    var tower = buildingByType(state, 'watchtower');
    if (patrol && tower && tower.done && state.rng.chance(0.4)) {
      if (kingGoTo(state, k, tower)) {
        k.action = 'patrol'; k.actionPhase = 'go'; k.job = 'Patrolling';
        return;
      }
    }
    var radius = (patrol ? 10 : 6) * SC.scaleOf(state);
    for (var tries = 0; tries < 12 && !path; tries++) {
      var x = m.start.x + state.rng.int(-radius, radius);
      var y = m.start.y + state.rng.int(-radius + 1, radius - 1);
      if (walkable(state, x, y)) path = findPath(state, t.x, t.y, x, y);
    }
    if (path && path.length) {
      setPath(state, k, path);
      k.action = patrol ? 'patrol' : 'wander'; k.actionPhase = 'go';
      k.job = patrol ? 'Patrolling' : 'Ruling';
    } else { k.waitT = 2; k.actionPhase = 'wait'; }
  }

  // ---------- main tick ----------
  function tick(state, dt) {
    // Stage 3: while the prayer card is open, time holds its breath.
    // (Auto-answer / fast-forward resolve it inside prayer.tick first,
    // so headless sims never deadlock on a card nobody can tap.)
    if (state.prayer && state.prayer.phase === 'open') {
      SC.prayer.tick(state, dt);
      if (state.prayer.phase === 'open') return;
    }
    SC.economy.tickEconomy(state, dt);
    if (SC.events) SC.events.tick(state, dt);
    if (SC.people) SC.people.tick(state, dt);
    if (SC.prayer) SC.prayer.tick(state, dt);
    SC.king.tickFaith(state, dt);
    if (SC.research) SC.research.tick(state, dt);
    if (SC.rivals) SC.rivals.tick(state, dt);
    if (SC.walls) SC.walls.tick(state, dt);
    if (SC.living) SC.living.tick(state, dt);
    state.plannerT -= dt;
    if (state.plannerT <= 0) { state.plannerT = CFG.PLANNER.tickSeconds; planner(state); }
    state.peasants.slice().forEach(function (p) {
      if (state.peasants.indexOf(p) >= 0) tickPeasant(state, p, dt);
    });
    // Unstuck sweep: a building finished against the wall ring can
    // seal a villager in a pocket (or a wall segment can rise under
    // a resting villager). Anyone who cannot path home is walked
    // out through the nearest gap — modelled as a relocation to the
    // town hall door, checked staggered so it costs one A* a second.
    state._unstuckT = (state._unstuckT || 0) - dt;
    if (state._unstuckT <= 0 && state.peasants.length) {
      state._unstuckT = 0.34;
      state._unstuckI = ((state._unstuckI || 0) + 1) %
        state.peasants.length;
      var up = state.peasants[state._unstuckI];
      var uth = townHall(state);
      if (up && uth && !(up.task && up.task.type === 'flee') &&
          !up.moving && !(up.path && up.pathI < up.path.length)) {
        var ut = tileOf(up);
        var doorX = uth.x + 3, doorY = uth.y + uth.h;
        // Standing in water / inside a building is never valid,
        // even if A* can route out of it.
        var stranded =
          state.map.terrain[ut.y * state.map.w + ut.x] === SC.T.WATER ||
          state.blocked[ut.y * state.map.w + ut.x];
        if ((stranded || !findPath(state, ut.x, ut.y, doorX, doorY)) &&
            walkable(state, doorX, doorY)) {
          // v1.6 CRITICAL fix: tile coords were used as pixels,
          // dropping peasants in the sea at tile (3,5) forever.
          up.x = (doorX + 0.5) * CFG.TILE;
          up.y = (doorY + 0.5) * CFG.TILE;
          up.path = null; up.task = null; up.waitT = 0.2;
        }
      }
    }
    tickKing(state, dt);
    state.fogT -= dt;
    if (state.fogT <= 0) { state.fogT = 0.25; updateFog(state); }
  }
  function fastForward(state, seconds) {
    var step = 0.1, n = Math.round(seconds / step);
    state._fastForward = true; // prayers auto-resolve as silence (prayer.js)
    try { for (var i = 0; i < n; i++) tick(state, step); }
    finally { state._fastForward = false; }
    updateFog(state);
    return state;
  }

  SC.ai = {
    tick: tick, fastForward: fastForward, updateFog: updateFog,
    findPath: findPath, findPathAdjacent: findPathAdjacent,
    planner: planner, decide: decide, tileOf: tileOf,
    kingGoToBuilding: kingGoTo, effectiveCost: effectiveCost,
    findSite: findSite, planSite: planSite, villageLayout: villageLayout
  };
})();
