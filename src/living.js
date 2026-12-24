/* SHRINE & CROWN — living.js (v1.5 Living World)
   Wild animals, livestock, hunting/fishing helpers, and mines built
   over deposits. Pure logic: browser + Node. Rendering in render.js.
   Animals are plain data (save-safe); counts are capped and movement
   is simple steering, so a 288x288 world stays cheap. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};
  var CFG = SC.CFG, T = SC.T, N = SC.N;

  var WILD = {
    deer:   { cap: 18, speed: 46, meat: 16, flee: 5.2, hp: 2 },
    rabbit: { cap: 16, speed: 58, meat: 6,  flee: 4.2, hp: 1 },
    boar:   { cap: 10, speed: 42, meat: 20, flee: 3.4, hp: 3, danger: 0.16 },
    wolf:   { cap: 5,  speed: 62, meat: 8,  flee: 2.2, hp: 2, danger: 0.30 }
  };
  var LIVESTOCK = {
    horse:   { speed: 30, foodPerDay: 0,    goldPerDay: 0 },
    cow:     { speed: 16, foodPerDay: 0.38, goldPerDay: 0 },
    sheep:   { speed: 18, foodPerDay: 0.16, goldPerDay: 0.03 },
    chicken: { speed: 22, foodPerDay: 0.13, goldPerDay: 0 }
  };
  var RES_NODE = { stone: N.STONE, iron: N.IRON, gold: N.GOLD };

  function tileCenter(tx, ty) {
    return { x: (tx + 0.5) * CFG.TILE, y: (ty + 0.5) * CFG.TILE };
  }
  function ensure(state) {
    if (!state.living) {
      state.living = { animals: [], seq: 0, spawnT: 2, breedT: 20,
                       trickleAcc: 0, wolfLogT: 0 };
    }
    if (!state.living.animals) state.living.animals = [];
    return state.living;
  }
  function countKind(state, kind, owner) {
    return ensure(state).animals.filter(function (a) {
      return a.kind === kind && (owner === undefined || a.owner === owner);
    }).length;
  }
  function addAnimal(state, kind, tx, ty, owner, anchor) {
    var L = ensure(state), c = tileCenter(tx, ty);
    var a = { id: ++L.seq, kind: kind, x: c.x, y: c.y, tx: c.x, ty: c.y,
              owner: owner === undefined ? -1 : owner,
              anchor: anchor || null, state: 'graze',
              t: state.rng.range(1, 5), facing: 1, moving: false,
              hp: (WILD[kind] || {}).hp || 2, phase: state.rng.range(0, 6.28) };
    L.animals.push(a);
    return a;
  }
  function habitatTile(state, kind) {
    var m = state.map;
    for (var tries = 0; tries < 90; tries++) {
      // Bias toward the player's region so hunting is reachable,
      // with some animals across the wider world.
      var near = state.rng.chance(0.72);
      var cx = near ? m.start.x : state.rng.int(8, m.w - 9);
      var cy = near ? m.start.y : state.rng.int(8, m.h - 9);
      var x = cx + state.rng.int(-52, 52), y = cy + state.rng.int(-52, 52);
      if (x < 2 || y < 2 || x >= m.w - 2 || y >= m.h - 2) continue;
      var i = y * m.w + x;
      if (m.terrain[i] === T.WATER) continue;
      if (state.blocked && state.blocked[i]) continue;
      var trees = 0;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
        var nd = m.node[(y + dy) * m.w + x + dx];
        if (nd === N.TREE || nd === N.PINE) trees++;
      }
      if ((kind === 'deer' || kind === 'boar' || kind === 'wolf') &&
          trees < 2 && state.rng.chance(0.75)) continue;
      if (kind === 'rabbit' && m.terrain[i] !== T.GRASS &&
          m.terrain[i] !== T.FERTILE) continue;
      return { x: x, y: y };
    }
    return null;
  }
  function spawnWild(state, kind) {
    var spot = habitatTile(state, kind);
    if (spot) addAnimal(state, kind, spot.x, spot.y, -1, null);
  }
  function initState(state) {
    ensure(state);
    Object.keys(WILD).forEach(function (kind) {
      var n = Math.round(WILD[kind].cap * 0.8);
      for (var i = 0; i < n; i++) spawnWild(state, kind);
    });
  }

  // ---------- livestock ----------
  function livestockTargets(state) {
    var stables = SC.buildings.working(state, 0, 'stables');
    var farms = SC.buildings.working(state, 0, 'farm');
    var houses = SC.buildings.working(state, 0, 'house');
    return {
      horse: stables ? 4 : 0,
      cow: farms * 2 + (stables ? 2 : 0),
      sheep: farms * 3 + (stables ? 3 : 0),
      chicken: Math.min(10, houses * 2)
    };
  }
  function anchorFor(state, kind) {
    var want = kind === 'horse' ? ['stables', 'farm', 'house']
             : kind === 'chicken' ? ['house', 'farm', 'stables']
             : ['farm', 'stables', 'house'];
    for (var i = 0; i < want.length; i++) {
      var b = state.buildings.filter(function (q) {
        return q.type === want[i] && q.done;
      })[0];
      if (b) return { x: b.x + b.w / 2, y: b.y + b.h + 2 };
    }
    return { x: state.map.start.x, y: state.map.start.y + 6 };
  }
  function syncLivestock(state) {
    var targets = livestockTargets(state), L = ensure(state);
    Object.keys(targets).forEach(function (kind) {
      var have = countKind(state, kind, 0);
      // New animals arrive by breeding/purchase over time, not pop-in
      // en masse: at most one per sync, and only when a home exists.
      if (have < targets[kind] && state.rng.chance(0.5)) {
        var a = anchorFor(state, kind);
        addAnimal(state, kind,
          Math.round(a.x + state.rng.int(-3, 3)),
          Math.round(a.y + state.rng.int(-2, 3)), 0, a);
        if (kind === 'horse' && have === 0)
          SC.economy.log(state, '🐴 Horses now fill the stables — scouts, ' +
            'wagons and cavalry all move faster.', 'build');
      }
      if (have > targets[kind] + 2) {
        var extra = L.animals.filter(function (q) {
          return q.kind === kind && q.owner === 0;
        })[0];
        if (extra) L.animals.splice(L.animals.indexOf(extra), 1);
      }
    });
  }
  function stealLivestock(state, idx, maxTake) {
    var L = ensure(state), taken = [];
    for (var i = L.animals.length - 1; i >= 0 && taken.length < maxTake; i--) {
      var a = L.animals[i];
      if (a.owner === idx && LIVESTOCK[a.kind] && a.kind !== 'chicken') {
        taken.push(a.kind); L.animals.splice(i, 1);
      }
    }
    return taken;
  }

  // ---------- hunting / fishing helpers ----------
  function nearestWild(state, fromTile, maxDist) {
    var best = null, bd = 1e9;
    ensure(state).animals.forEach(function (a) {
      if (a.owner !== -1 || !WILD[a.kind]) return;
      var tx = Math.floor(a.x / CFG.TILE), ty = Math.floor(a.y / CFG.TILE);
      if (!state.explored[ty * state.map.w + tx]) return;
      var d = Math.hypot(tx - fromTile.x, ty - fromTile.y);
      if (d < bd && d <= (maxDist || 70)) { bd = d; best = a; }
    });
    return best;
  }
  function nearestShore(state, fromTile, maxDist) {
    var m = state.map, best = null, bd = 1e9;
    var R = maxDist || 46;
    for (var y = Math.max(1, fromTile.y - R); y <= Math.min(m.h - 2, fromTile.y + R); y++)
      for (var x = Math.max(1, fromTile.x - R); x <= Math.min(m.w - 2, fromTile.x + R); x++) {
        var i = y * m.w + x;
        if (!state.explored[i] || m.terrain[i] === T.WATER) continue;
        if (state.blocked && state.blocked[i]) continue;
        var shore = m.terrain[i - 1] === T.WATER || m.terrain[i + 1] === T.WATER ||
                    m.terrain[i - m.w] === T.WATER || m.terrain[i + m.w] === T.WATER;
        if (!shore) continue;
        var d = Math.hypot(x - fromTile.x, y - fromTile.y);
        if (d < bd) { bd = d; best = { x: x, y: y }; }
      }
    return best;
  }
  // A hunt resolves at the animal: usually meat, sometimes it bolts,
  // boar/wolf can hurt the hunter. Returns {meat} or {escaped} etc.
  function huntResolve(state, p, animal) {
    var L = ensure(state), def = WILD[animal.kind];
    var skill = 0.72 + (p.health || 80) / 500;
    if (animal.kind === 'rabbit') skill += 0.08;
    if (animal.kind === 'wolf') skill -= 0.18;
    if (!state.rng.chance(skill)) {
      animal.state = 'flee'; animal.t = 2.2;
      return { escaped: true };
    }
    animal.hp -= state.rng.chance(0.65) ? 2 : 1;
    if (animal.hp > 0) {
      animal.state = 'flee'; animal.t = 2.2;
      return { wounded: true };
    }
    var i = L.animals.indexOf(animal);
    if (i >= 0) L.animals.splice(i, 1);
    var hurt = def.danger && state.rng.chance(def.danger);
    if (hurt && p.health !== undefined) {
      p.health = Math.max(8, p.health - state.rng.int(6, 16));
      SC.economy.log(state, '🐗 ' + p.name + ' was gored bringing down a ' +
        animal.kind + ' — meat won, blood paid.', 'event');
    }
    state.stats.hunted = (state.stats.hunted || 0) + 1;
    return { meat: def.meat, kind: animal.kind };
  }

  // ---------- mines over deposits ----------
  // Find the best discovered deposit cluster to build over. The
  // building footprint covers the richest part of the seam; the
  // summed node amount becomes the mine's reserve.
  function depositSite(state, idx, res, opts) {
    opts = opts || {};
    var m = state.map, nodeCode = RES_NODE[res];
    if (!nodeCode) return null;
    var type = res === 'stone' ? 'quarry' : 'mine';
    var fp = SC.footprint(state, type);
    var centre = idx === 0 ? m.start
      : { x: state.rivals[idx - 1].x, y: state.rivals[idx - 1].y };
    var taken = {};
    SC.buildings.list(state, idx).forEach(function (b) {
      if (b.deposit) taken[b.deposit.tx + ',' + b.deposit.ty] = 1;
    });
    var best = null;
    // Scan deposit tiles, score a footprint anchored near each.
    var R = opts.maxDist || 60; // v1.6
    var yLo = Math.max(2, Math.floor(centre.y - R)),
        yHi = Math.min(m.h - 3, Math.ceil(centre.y + R));
    var xLo = Math.max(2, Math.floor(centre.x - R)),
        xHi = Math.min(m.w - 3, Math.ceil(centre.x + R));
    for (var y = yLo; y <= yHi; y += 1) {
      for (var x = xLo; x <= xHi; x += 1) {
        var i0 = y * m.w + x;
        if (m.node[i0] !== nodeCode || m.nodeAmt[i0] <= 0) continue;
        if (idx === 0 && !opts.ignoreExplored && !state.explored[i0]) continue;
        if (taken[x + ',' + y]) continue;
        var dist = Math.hypot(x - centre.x, y - centre.y);
        if (dist > (opts.maxDist || 60)) continue;
        // Try footprint placements that cover this tile.
        for (var oy = -fp.h + 1; oy <= 0; oy += 2)
        for (var ox = -fp.w + 1; ox <= 0; ox += 2) {
          var bx = x + ox, by = y + oy, amt = 0, ok = true, tiles = [];
          for (var dy = 0; dy < fp.h && ok; dy++)
          for (var dx = 0; dx < fp.w; dx++) {
            var tx = bx + dx, ty = by + dy;
            if (tx < 1 || ty < 1 || tx >= m.w - 1 || ty >= m.h - 1) { ok = false; break; }
            var i = ty * m.w + tx;
            if (m.terrain[i] === T.WATER) { ok = false; break; }
            if (m.node[i] === nodeCode && m.nodeAmt[i] > 0) {
              amt += m.nodeAmt[i]; tiles.push({ x: tx, y: ty });
            } else if (m.node[i] !== N.NONE && m.node[i] !== N.TREE &&
                       m.node[i] !== N.PINE) { ok = false; break; }
          }
          if (!ok || amt < 60) continue;
          // v1.6 reserve caps so seams deplete and second
          // quarries/mines eventually matter.
          amt = Math.min(amt, res === 'stone' ? 900
                              : res === 'iron' ? 600 : 400);
          // No overlap with existing buildings.
          var clash = SC.buildings.list(state, idx).some(function (b) {
            return bx < b.x + b.w && bx + fp.w > b.x &&
                   by < b.y + b.h && by + fp.h > b.y;
          });
          if (clash) continue;
          var score = Math.min(amt, 600) * 1.2 - dist * 14; // v1.6 nearer wins
          if (!best || score > best.score)
            best = { x: bx, y: by, amt: Math.round(amt), tiles: tiles,
                     tx: x, ty: y, score: score, dist: dist };
        }
      }
    }
    return best;
  }
  function mineFor(state, idx, res) {
    var type = res === 'stone' ? 'quarry' : 'mine';
    var list = SC.buildings.list(state, idx).filter(function (b) {
      return b.type === type && b.done && b.deposit &&
             b.deposit.res === res && b.deposit.amt > 0 &&
             (b.hp === undefined || b.hp > 40);
    });
    return list[0] || null;
  }
  function hasMine(state, idx, res) { return !!mineFor(state, idx, res); }
  function mineUnderConstruction(state, idx, res) {
    var type = res === 'stone' ? 'quarry' : 'mine';
    return SC.buildings.list(state, idx).some(function (b) {
      return b.type === type && !b.done && b.deposit && b.deposit.res === res;
    });
  }

  // ---------- tick ----------
  function tick(state, dt) {
    var L = ensure(state), m = state.map;
    L.spawnT -= dt;
    if (L.spawnT <= 0) {
      L.spawnT = 6;
      Object.keys(WILD).forEach(function (kind) {
        if (countKind(state, kind, -1) < WILD[kind].cap &&
            state.rng.chance(0.55)) spawnWild(state, kind);
      });
      syncLivestock(state);
    }
    // Livestock trickle (milk/eggs/wool), pooled per day.
    var food = 0, gold = 0;
    L.animals.forEach(function (a) {
      if (a.owner === 0 && LIVESTOCK[a.kind]) {
        food += LIVESTOCK[a.kind].foodPerDay;
        gold += LIVESTOCK[a.kind].goldPerDay;
      }
    });
    if (food || gold) {
      state.stock.food += food * dt / CFG.DAY_SECONDS;
      state.stock.gold += gold * dt / CFG.DAY_SECONDS;
      state.stats.livestockFood = (state.stats.livestockFood || 0) +
        food * dt / CFG.DAY_SECONDS;
    }
    var people = state.peasants;
    for (var ai = L.animals.length - 1; ai >= 0; ai--) {
      var a = L.animals[ai];
      var def = WILD[a.kind] || LIVESTOCK[a.kind];
      a.t -= dt;
      // Flee nearby people (wild only); wolves occasionally menace.
      if (a.owner === -1 && a.state !== 'flee') {
        for (var pi = 0; pi < people.length; pi++) {
          var p = people[pi];
          var pd = Math.hypot(p.x - a.x, p.y - a.y) / CFG.TILE;
          if (pd < (WILD[a.kind].flee || 3)) {
            if (a.kind === 'wolf' && pd < 2.4 &&
                state.rng.chance(dt * 0.10)) {
              p.fleeUntil = state.time + 8;
              if (state.time - L.wolfLogT > 120) {
                L.wolfLogT = state.time;
                SC.economy.log(state, '🐺 A wolf menaced ' + p.name +
                  ' in the wilds — they fled for the village!', 'event');
              }
            }
            a.state = 'flee'; a.t = 1.8;
            a.tx = a.x + (a.x - p.x) * 2.2;
            a.ty = a.y + (a.y - p.y) * 2.2;
            break;
          }
        }
      }
      if (a.t <= 0) {
        if (a.state === 'flee') { a.state = 'graze'; a.t = state.rng.range(2, 6); }
        else if (a.state === 'graze') {
          a.state = 'walk'; a.t = state.rng.range(2, 5);
          var base = a.anchor
            ? tileCenter(Math.round(a.anchor.x), Math.round(a.anchor.y))
            : { x: a.x, y: a.y };
          var rad = a.anchor ? 4.5 * CFG.TILE : 7 * CFG.TILE;
          a.tx = base.x + state.rng.range(-rad, rad);
          a.ty = base.y + state.rng.range(-rad, rad);
        } else { a.state = 'graze'; a.t = state.rng.range(2.5, 7); }
      }
      if (a.state === 'walk' || a.state === 'flee') {
        var dx = a.tx - a.x, dy = a.ty - a.y;
        var dist = Math.hypot(dx, dy);
        var speed = def.speed * (a.state === 'flee' ? 2.1 : 1);
        if (dist < 3) { a.moving = false; a.state = 'graze'; a.t = Math.max(a.t, 1.5); }
        else {
          var nx = a.x + dx / dist * speed * dt;
          var ny = a.y + dy / dist * speed * dt;
          var ntx = Math.floor(nx / CFG.TILE), nty = Math.floor(ny / CFG.TILE);
          if (ntx > 0 && nty > 0 && ntx < m.w - 1 && nty < m.h - 1 &&
              m.terrain[nty * m.w + ntx] !== T.WATER &&
              !(state.blocked && state.blocked[nty * m.w + ntx] &&
                a.owner === -1)) {
            a.facing = dx < -1 ? -1 : dx > 1 ? 1 : a.facing;
            a.x = nx; a.y = ny; a.moving = true;
          } else { a.state = 'graze'; a.t = 1.2; a.moving = false; }
        }
      } else a.moving = false;
      a.phase += dt * (a.moving ? 7 : 1.6);
    }
  }

  SC.living = {
    ensure: ensure, initState: initState, tick: tick,
    nearestWild: nearestWild, nearestShore: nearestShore,
    huntResolve: huntResolve, depositSite: depositSite,
    mineFor: mineFor, hasMine: hasMine,
    mineUnderConstruction: mineUnderConstruction,
    countKind: countKind, stealLivestock: stealLivestock,
    livestockTargets: livestockTargets, WILD: WILD, LIVESTOCK: LIVESTOCK
  };
})();
