/* SHRINE & CROWN — ai.js
   Village planner + peasant task AI + placeholder king wandering + fog.
   Stage 1 decision-making is goal/need scoring against stock targets.
   Stage 2 seam: the king's traits will weight these same scores.
   Stage 5 seam: rival villages will run this same planner on their state.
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
    var speed = p.speed * (hungry ? 0.6 : 1);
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
          log(state, 'Scouts have spotted iron ore in the wilds. (Mining it comes in a later stage.)', 'discover');
        }
        if (nd === N.GOLD && !state.discovered.gold) {
          state.discovered.gold = true;
          log(state, 'Scouts have spotted gold glinting in a rock face! (Mining it comes in a later stage.)', 'discover');
        }
      });
    }
    state.buildings.forEach(function (b) {
      reveal(b.x + Math.floor(b.w / 2), b.y + Math.floor(b.h / 2),
             b.type === 'townhall' ? 8 : CFG.SIGHT_BUILDING);
    });
    state.peasants.concat([state.king]).forEach(function (p) {
      var t = tileOf(p);
      reveal(t.x, t.y, p.isKing ? CFG.SIGHT_KING : CFG.SIGHT_PEASANT);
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
    payCost(state, def.cost);
    var b = SC.economy.addBuilding(state, type, site.x, site.y, false);
    log(state, 'The village begins building a ' + def.name.toLowerCase() +
      ' (' + costText(def.cost) + '). ' + reason, 'build');
    var nearest = null, nd = 1e9;
    state.peasants.forEach(function (p) {
      if (p.carry) return;
      var d = Math.hypot(p.x - (site.x + def.w / 2) * CFG.TILE,
                         p.y - (site.y + def.h / 2) * CFG.TILE);
      if (d < nd) { nd = d; nearest = p; }
    });
    if (nearest) { nearest.task = null; nearest.waitT = 0; }
    return b;
  }
  function planner(state) {
    var under = state.buildings.some(function (b) { return !b.done; });
    if (under) return;
    var farms = state.buildings.filter(function (b) { return b.type === 'farm'; }).length;
    var houses = state.buildings.filter(function (b) { return b.type === 'house'; }).length;
    var cap = SC.economy.housingCap(state), pop = SC.economy.population(state);
    // 1) First farm, as early as possible — food security.
    if (farms < 1 && canAfford(state, CFG.BUILDINGS.farm.cost)) {
      if (startConstruction(state, 'farm', 'A farm means steady food instead of foraging.')) return;
    }
    // 2) Housing when it gets tight.
    if (cap - pop <= 2 && houses < CFG.PLANNER.maxHouses &&
        canAfford(state, CFG.BUILDINGS.house.cost)) {
      if (startConstruction(state, 'house',
        'Housing is tight (' + pop + ' people, room for ' + cap + ').')) return;
    }
    // 3) More farms while food is not comfortable.
    if (farms >= 1 && farms < CFG.PLANNER.maxFarms && state.stock.food < 150 &&
        canAfford(state, CFG.BUILDINGS.farm.cost)) {
      if (startConstruction(state, 'farm', 'More mouths will need more food.')) return;
    }
    // 4) Grow housing ahead of need when rich in wood (capped in Stage 1:
    //    population does not grow yet, so a building spree would be silly).
    if (houses < CFG.PLANNER.maxHouses && state.stock.wood >= 95 &&
        canAfford(state, CFG.BUILDINGS.house.cost)) {
      startConstruction(state, 'house', 'Timber is plentiful, so the village grows.');
    }
  }

  // ---------- peasant decisions ----------
  var JOB_FOR = { wood: 'Woodcutter', stone: 'Stone miner', food: 'Forager', farm: 'Farmer' };
  function needScore(state, res) {
    var target = CFG.STOCK_TARGETS[res];
    return Math.max(0, (target - state.stock[res]) / target);
  }
  function decide(state, p) {
    var t = tileOf(p);
    // 1) Construction needs a builder (one per site).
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
    // 2) Score gathering jobs by need, shared between workers.
    var counts = { wood: 0, stone: 0, food: 0, farm: 0 };
    state.peasants.forEach(function (q) {
      if (q !== p && q.task && counts[q.task.res] !== undefined) counts[q.task.res]++;
      if (q !== p && q.task && q.task.type === 'farm') counts.farm++;
    });
    var farms = state.buildings.filter(function (b) { return b.type === 'farm' && b.done; });
    var options = [
      { res: 'wood', score: needScore(state, 'wood') * 1.0 },
      { res: 'stone', score: needScore(state, 'stone') * 0.8 },
      { res: 'food', score: needScore(state, 'food') * 1.15 }
    ];
    options.forEach(function (o) { o.score = o.score / (1 + counts[o.res] * 0.9); });
    options.sort(function (a, b) { return b.score - a.score; });

    // A farmer beats foraging once a farm exists and food is wanted.
    if (farms.length && counts.farm < farms.length && needScore(state, 'food') > 0.08) {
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
      else target = nearestFertile(state, t);
      if (!target) continue;
      p.job = JOB_FOR[res];
      p.task = { type: 'gather', phase: 'go', res: res, tx: target.x, ty: target.y,
                 label: res === 'wood' ? 'Heading to the trees'
                      : res === 'stone' ? 'Heading to the stone' : 'Foraging for food' };
      var path = res === 'food'
        ? findPath(state, t.x, t.y, target.x, target.y)
        : findPathAdjacent(state, t.x, t.y, target.x, target.y);
      if (setPath(state, p, path)) { maybeLogSwitch(state, p, res); return; }
      p.task = null;
    }
    // 3) Nothing needed / nothing known: scout the fog, else rest at home.
    if (scout(state, p)) return;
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
                  food: 'Food is running low' }[res];
      log(state, why + ', so ' + p.name + ' switched to ' +
        JOB_FOR[res].toLowerCase() + ' work.', 'work');
    }
  }
  function scout(state, p) {
    var m = state.map, t = tileOf(p);
    var best = null, bestD = 1e9;
    for (var tries = 0; tries < 140; tries++) {
      var a = state.rng.range(0, Math.PI * 2), d = state.rng.range(10, 34);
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
          p.workT = task.type === 'farm' ? CFG.FARM_WORK_SECONDS : CFG.WORK_SECONDS;
          task.label = task.type === 'farm' ? 'Tending the crops'
            : task.res === 'wood' ? 'Chopping wood'
            : task.res === 'stone' ? 'Mining stone' : 'Gathering food';
        } else if (task.type === 'build') {
          task.phase = 'work'; task.label = 'Building the ' +
            (buildingOf(state, task.buildingId) || {}).name;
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
        b.progress += dt;
        if (b.progress >= b.buildSeconds) {
          b.done = true; b.builderId = null; state.stats.built++;
          SC.economy.rebuildBlocked(state);
          log(state, p.name + ' finished the ' + b.name.toLowerCase() + '. ' +
            (b.type === 'farm' ? 'Food will grow here now.'
             : b.type === 'house' ? 'Room for ' + SC.economy.housingCap(state) + ' people now.'
             : ''), 'build');
          p.task = null;
        }
        return;
      }
      p.workT -= dt;
      if (p.workT > 0) return;
      if (task.type === 'farm') {
        p.carry = { res: 'food', amt: CFG.CARRY.farmFood };
        haulHome(state, p);
        return;
      }
      // gather
      var amt = CFG.CARRY[task.res];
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

  // ---------- king (Stage 1 placeholder: wanders & observes) ----------
  function tickKing(state, dt) {
    var k = state.king, m = state.map;
    k.mood = SC.economy.kingMood(state);
    if (k.path && k.pathI < k.path.length) {
      if (followPath(state, k, dt)) k.waitT = state.rng.range(2, 6);
      return;
    }
    k.moving = false;
    k.waitT -= dt;
    if (k.waitT > 0) return;
    // Visit the shrine now and then; otherwise stroll the village.
    var shrine = state.buildings.filter(function (b) { return b.type === 'shrine'; })[0];
    var t = tileOf(k), path = null;
    if (shrine && state.rng.chance(0.18)) {
      path = findPathToBuilding(state, t.x, t.y, shrine);
      if (path) {
        k.shrineVisits++;
        if (k.shrineVisits === 1)
          log(state, k.name + ' stands at your shrine, thinking. ' +
            '(He will pray — and you will answer — in Stage 3.)', 'god');
      }
    }
    if (!path) {
      for (var tries = 0; tries < 12 && !path; tries++) {
        var x = m.start.x + state.rng.int(-6, 6), y = m.start.y + state.rng.int(-5, 5);
        if (walkable(state, x, y)) path = findPath(state, t.x, t.y, x, y);
      }
    }
    if (path && path.length) setPath(state, k, path);
    else k.waitT = 2;
  }

  // ---------- main tick ----------
  function tick(state, dt) {
    SC.economy.tickEconomy(state, dt);
    state.plannerT -= dt;
    if (state.plannerT <= 0) { state.plannerT = CFG.PLANNER.tickSeconds; planner(state); }
    state.peasants.forEach(function (p) { tickPeasant(state, p, dt); });
    tickKing(state, dt);
    state.fogT -= dt;
    if (state.fogT <= 0) { state.fogT = 0.25; updateFog(state); }
  }
  function fastForward(state, seconds) {
    var step = 0.1, n = Math.round(seconds / step);
    for (var i = 0; i < n; i++) tick(state, step);
    updateFog(state);
    return state;
  }

  SC.ai = {
    tick: tick, fastForward: fastForward, updateFog: updateFog,
    findPath: findPath, planner: planner, decide: decide, tileOf: tileOf
  };
})();
