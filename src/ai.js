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

  // Breadth-first search over the tile grid (4-directional, uniform cost).
  // Returns array of {x,y} tiles excluding the start, including the goal.
  function findPath(state, sx, sy, tx, ty) {
    var m = state.map, W = m.w, H = m.h;
    if (sx === tx && sy === ty) return [];
    if (!walkable(state, tx, ty)) return null;
    var parent = new Int32Array(W * H).fill(-2);
    var queue = [sy * W + sx];
    parent[sy * W + sx] = -1;
    var head = 0, goal = ty * W + tx;
    var dirs = [1, -1, W, -W];
    while (head < queue.length) {
      var cur = queue[head++];
      if (cur === goal) break;
      var cx = cur % W, cy = (cur / W) | 0;
      for (var d = 0; d < 4; d++) {
        var nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0);
        var ny = cy + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        var ni = ny * W + nx;
        if (parent[ni] !== -2 || state.blocked[ni]) continue;
        parent[ni] = cur;
        queue.push(ni);
      }
    }
    if (parent[goal] === -2) return null;
    var path = [], n = goal;
    while (n !== -1 && n !== sy * W + sx) {
      path.unshift({ x: n % W, y: (n / W) | 0 });
      n = parent[n];
    }
    return path;
  }

  // Path to any walkable tile adjacent to (tx,ty) — for nodes & buildings.
  function findPathAdjacent(state, sx, sy, tx, ty) {
    var cands = [[tx + 1, ty], [tx - 1, ty], [tx, ty + 1], [tx, ty - 1],
                 [tx + 1, ty + 1], [tx - 1, ty - 1], [tx + 1, ty - 1], [tx - 1, ty + 1]]
      .filter(function (c) { return walkable(state, c[0], c[1]); })
      .sort(function (a, b) {
        return (Math.abs(a[0] - sx) + Math.abs(a[1] - sy)) -
               (Math.abs(b[0] - sx) + Math.abs(b[1] - sy));
      });
    for (var i = 0; i < cands.length; i++) {
      var p = findPath(state, sx, sy, cands[i][0], cands[i][1]);
      if (p) return p;
    }
    return null;
  }
  function findPathToBuilding(state, sx, sy, b) {
    var best = null;
    for (var y = b.y - 1; y <= b.y + b.h; y++)
      for (var x = b.x - 1; x <= b.x + b.w; x++) {
        var inside = x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
        if (inside && b.type !== 'farm') continue;
        if (!walkable(state, x, y)) continue;
        var p = findPath(state, sx, sy, x, y);
        if (p && (!best || p.length < best.length)) best = p;
      }
    return best;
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
  function stamp(state, cx, cy, r, arr, onNew) {
    var m = state.map;
    for (var y = Math.max(0, cy - r); y <= Math.min(m.h - 1, cy + r); y++)
      for (var x = Math.max(0, cx - r); x <= Math.min(m.w - 1, cx + r); x++) {
        if (Math.hypot(x - cx, y - cy) > r + 0.4) continue;
        var i = y * m.w + x;
        if (!arr[i]) { arr[i] = 1; if (onNew) onNew(x, y, i); }
      }
  }
  function updateFog(state, force) {
    state.visible.fill(0);
    var m = state.map;
    function reveal(cx, cy, r) {
      stamp(state, cx, cy, r, state.visible, null);
      stamp(state, cx, cy, r, state.explored, function (x, y, i) {
        var nd = m.node[i];
        if (nd === N.IRON && !state.discovered.iron) {
          state.discovered.iron = true;
          log(state, '⛏️ Scouts have spotted iron ore in the wilds. The king can decree it mined — iron makes spears bite.', 'discover');
        }
        if (nd === N.GOLD && !state.discovered.gold) {
          state.discovered.gold = true;
          log(state, '🪙 Scouts have spotted gold glinting in a rock face! The king can decree it mined — gold buys peace and trade.', 'discover');
        }
      });
    }
    var carto = SC.research && SC.research.has(state, 'cartography') ? 2 : 0;
    var fort = SC.research && SC.research.has(state, 'fortification') ? 3 : 0;
    state.buildings.forEach(function (b) {
      reveal(b.x + Math.floor(b.w / 2), b.y + Math.floor(b.h / 2),
             b.type === 'townhall' ? 8 + carto
             : b.type === 'watchtower' && b.done ? 11 + fort + carto
             : CFG.SIGHT_BUILDING + carto);
    });
    state.peasants.concat([state.king]).forEach(function (p) {
      var t = tileOf(p);
      reveal(t.x, t.y, (p.isKing ? CFG.SIGHT_KING : CFG.SIGHT_PEASANT) + carto);
    });
  }

  // ---------- resource search (only what has been scouted) ----------
  function nearestNode(state, from, kinds) {
    var m = state.map, best = null, bestScore = 1e9;
    for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) {
      var i = y * m.w + x;
      if (!state.explored[i] || kinds.indexOf(m.node[i]) < 0 || m.nodeAmt[i] <= 0) continue;
      var d = Math.hypot(x - from.x, y - from.y);
      var score = d + state.rng.next() * 2.5;
      if (score < bestScore) { bestScore = score; best = { x: x, y: y, kind: m.node[i] }; }
    }
    return best;
  }
  function nearestFertile(state, from) {
    var m = state.map, best = null, bestScore = 1e9;
    var farmTiles = {};
    state.buildings.forEach(function (b) {
      if (b.type !== 'farm') return;
      for (var y = b.y; y < b.y + b.h; y++)
        for (var x = b.x; x < b.x + b.w; x++) farmTiles[y * m.w + x] = 1;
    });
    for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) {
      var i = y * m.w + x;
      if (!state.explored[i] || m.terrain[i] !== T.FERTILE || farmTiles[i]) continue;
      if (!walkable(state, x, y)) continue;
      var d = Math.hypot(x - from.x, y - from.y);
      if (d < 3) continue;
      var score = d + state.rng.next() * 2.5;
      if (score < bestScore) { bestScore = score; best = { x: x, y: y }; }
    }
    return best;
  }
  function townHall(state) {
    return state.buildings.filter(function (b) { return b.type === 'townhall'; })[0];
  }
  function buildingOf(state, id) {
    return state.buildings.filter(function (b) { return b.id === id; })[0] || null;
  }

  // ---------- village planner ----------
  function findSite(state, type) {
    var def = CFG.BUILDINGS[type], m = state.map, s = m.start;
    var occupied = {};
    state.buildings.forEach(function (b) {
      for (var y = b.y - 1; y < b.y + b.h + 1; y++)
        for (var x = b.x - 1; x < b.x + b.w + 1; x++) occupied[y * m.w + x] = 1;
    });
    var best = null, bestScore = -1e9;
    for (var r = 3; r <= 11; r++) {
      for (var y = s.y - r; y <= s.y + r; y++)
        for (var x = s.x - r; x <= s.x + r; x++) {
          if (Math.max(Math.abs(x - s.x), Math.abs(y - s.y)) !== r) continue;
          var ok = true, fertile = 0;
          for (var yy = y; yy < y + def.h && ok; yy++)
            for (var xx = x; xx < x + def.w; xx++) {
              if (xx < 1 || yy < 1 || xx >= m.w - 1 || yy >= m.h - 1) { ok = false; break; }
              var i = yy * m.w + xx;
              if (occupied[i] || m.node[i] !== N.NONE) { ok = false; break; }
              if (m.terrain[i] === T.WATER || m.terrain[i] === T.SAND) { ok = false; break; }
              if (m.terrain[i] === T.FERTILE) fertile++;
            }
          if (!ok) continue;
          var score = -r * 3 + state.rng.next() * 3 +
            (type === 'farm' ? fertile * 6 : (def.w * def.h - fertile) * 1.5);
          if (type === 'farm' && fertile < 2) score -= 40;
          if (score > bestScore) { bestScore = score; best = { x: x, y: y, fertile: fertile }; }
        }
      if (best && type !== 'farm') break;
      if (best && best.fertile >= 4) break;
    }
    return best;
  }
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
    var site = findSite(state, type);
    if (!site) return false;
    var def = CFG.BUILDINGS[type];
    var cost = effectiveCost(state, type);
    payCost(state, cost);
    var b = SC.economy.addBuilding(state, type, site.x, site.y, false);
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
  var JOB_FOR = { wood: 'Woodcutter', stone: 'Stone miner', food: 'Forager', farm: 'Farmer', iron: 'Iron miner', gold: 'Gold miner' };
  function needScore(state, res) {
    // Targets are the KING's: a greedy king is never satisfied, a
    // generous one stops hoarding early (king.js computeMods).
    var target = SC.king.stockTarget(state, res);
    return Math.max(0, (target - state.stock[res]) / target);
  }
  // How hard the current decree pushes each gathering job.
  function decreeJobWeights(state) {
    var w = { wood: 1, stone: 1, food: 1, farm: 1, scout: 0, iron: 0.7, gold: 0.7 };
    var d = state.king.decree && state.king.decree.id;
    if (d === 'stockpile_food') { w.food = 2.3; w.farm = 2.3; w.wood = 0.55; w.stone = 0.45; }
    else if (d === 'stockpile_wood') { w.wood = 2.4; w.stone = 0.5; w.food = 0.7; }
    else if (d === 'stockpile_stone') { w.stone = 2.6; w.wood = 0.6; w.food = 0.7; }
    else if (d === 'build_farm') { w.wood = 1.9; w.food = 0.9; }
    else if (d === 'build_house') { w.wood = 2.0; w.stone = 1.5; w.food = 0.7; }
    else if (d === 'fortify') { w.stone = 2.4; w.wood = 1.8; w.food = 0.65; }
    else if (d === 'scout') { w.scout = 1; w.food = 0.8; }
    else if (d === 'mine_iron') { w.iron = 2.8; w.wood = 0.6; w.food = 0.7; }
    else if (d === 'mine_gold') { w.gold = 2.8; w.wood = 0.6; w.food = 0.7; }
    else if (d === 'raise_militia') { w.food = 1.15; w.iron = 1.5; }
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
          clampTile(state, dest.x + state.rng.int(-1, 1)),
          clampTileY(state, dest.y + state.rng.int(-1, 1))));
      else if (homeB)
        setPath(state, p, findPathToBuilding(state, t.x, t.y, homeB));
      return;
    }
    if (p.sick) { goHome(state, p, 'Sick in bed', 'Sick'); return; }
    if (p.status === 'refusing') {
      goHome(state, p, 'Refusing to work', 'Refusing');
      p.idleReason = 'refusing to work until things improve';
      return;
    }
    if (state.time < (p.fleeUntil || 0)) {
      goHome(state, p, 'Fleeing to safety', 'Fleeing');
      return;
    }
    // Stage 5: militia guard and patrol instead of gathering. They still
    // eat, count in the population, and can fall in battle (rivals.js).
    if (p.militia) {
      p.job = 'Soldier';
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
        var gx = clampTile(state, state.map.start.x + state.rng.int(-8, 8));
        var gy = clampTileY(state, state.map.start.y + state.rng.int(-6, 8));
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
        var studyB = (SC.research.has(state, 'theology')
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
        if (!builder || !SC.people.ableToWork(builder)) b.builderId = null;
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
    var counts = { wood: 0, stone: 0, food: 0, farm: 0, iron: 0, gold: 0 };
    state.peasants.forEach(function (q) {
      if (q !== p && q.task && counts[q.task.res] !== undefined) counts[q.task.res]++;
      if (q !== p && q.task && q.task.type === 'farm') counts.farm++;
    });
    var farms = state.buildings.filter(function (b) { return b.type === 'farm' && b.done; });
    var options = [
      { res: 'wood', score: needScore(state, 'wood') * 1.0 * weights.wood },
      { res: 'stone', score: needScore(state, 'stone') * 0.8 * weights.stone },
      { res: 'food', score: needScore(state, 'food') * 1.15 * weights.food }
    ];
    if (state.discovered.iron)
      options.push({ res: 'iron', score: needScore(state, 'iron') * 0.9 * weights.iron });
    if (state.discovered.gold)
      options.push({ res: 'gold', score: needScore(state, 'gold') * 0.85 * weights.gold });
    options.forEach(function (o) { o.score = o.score / (1 + counts[o.res] * 0.9); });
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
      var res = options[i].res;
      if (options[i].score <= 0.03) break; // stores full: scout/rest instead
      var target = null;
      if (res === 'wood') target = nearestNode(state, t, [N.TREE, N.PINE]);
      else if (res === 'stone') target = nearestNode(state, t, [N.STONE]);
      else if (res === 'iron') target = nearestNode(state, t, [N.IRON]);
      else if (res === 'gold') target = nearestNode(state, t, [N.GOLD]);
      else target = nearestFertile(state, t);
      if (!target) continue;
      p.job = JOB_FOR[res];
      p.task = { type: 'gather', phase: 'go', res: res, tx: target.x, ty: target.y,
                 label: res === 'wood' ? 'Heading to the trees'
                      : res === 'stone' ? 'Heading to the stone'
                      : res === 'iron' ? 'Heading to the iron seam'
                      : res === 'gold' ? 'Heading to the gold seam'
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
                  gold: 'The treasury wants gold' }[res];
      log(state, why + ', so ' + p.name + ' switched to ' +
        JOB_FOR[res].toLowerCase() + ' work.', 'work');
    }
  }
  function scout(state, p) {
    var m = state.map, t = tileOf(p);
    var best = null, bestD = 1e9;
    for (var tries = 0; tries < 140; tries++) {
      var a = state.rng.range(0, Math.PI * 2);
      var range = state.king.mods.scout; // cautious close, ambitious far
      var d = state.rng.range(range[0], range[1]);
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
        if (task.type === 'gather' || task.type === 'farm') {
          task.phase = 'work';
          p.workT = (task.type === 'farm' ? CFG.FARM_WORK_SECONDS : CFG.WORK_SECONDS) /
            (state.king.mods.pace * (p.paceMul || 1) *
             (state.eventMods ? state.eventMods.paceMul : 1));
          task.label = task.type === 'farm' ? 'Tending the crops'
            : task.res === 'wood' ? 'Chopping wood'
            : task.res === 'stone' ? 'Mining stone'
            : task.res === 'iron' ? '⛏️ Mining iron'
            : task.res === 'gold' ? '🪙 Mining gold' : 'Gathering food';
        } else if (task.type === 'study') {
          task.phase = 'work';
          var cur = SC.research && SC.research.researchOf(state, 0).current;
          task.label = cur ? 'Studying ' + SC.research.TECHS[cur].name
                           : 'Studying';
          p.workT = 6;
        } else if (task.type === 'build') {
          task.phase = 'work'; task.label = 'Building the ' +
            (buildingOf(state, task.buildingId) || {}).name;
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
             : ''), 'build');
          p.task = null;
          if (SC.people) SC.people.assignHomes(state);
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
      if (task.type === 'farm') {
        var yieldMul = state.eventMods ? state.eventMods.yieldMul : 1;
        if (SC.research && SC.research.has(state, 'crop_rotation'))
          yieldMul *= 1.35;
        p.carry = { res: 'food',
                    amt: Math.max(2, Math.round(CFG.CARRY.farmFood * yieldMul)) };
        haulHome(state, p);
        return;
      }
      // gather
      var amt = CFG.CARRY[task.res];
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
    var radius = patrol ? 10 : 6;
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
    state.plannerT -= dt;
    if (state.plannerT <= 0) { state.plannerT = CFG.PLANNER.tickSeconds; planner(state); }
    state.peasants.slice().forEach(function (p) {
      if (state.peasants.indexOf(p) >= 0) tickPeasant(state, p, dt);
    });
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
    findPath: findPath, planner: planner, decide: decide, tileOf: tileOf,
    kingGoToBuilding: kingGoTo, effectiveCost: effectiveCost
  };
})();
