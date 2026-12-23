/* SHRINE & CROWN — economy.js
   Game state creation, stockpiles, buildings, eating, day cycle, event log.
   Stage 2+ seams: king traits / faith and peasant happiness / loyalty will
   live on the king/peasant objects created here. Pure logic: browser + Node. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};
  var CFG = SC.CFG;

  function log(state, msg, kind) {
    state.log.push({ t: state.time, day: state.day, msg: msg, kind: kind || 'info' });
    if (state.log.length > 220) state.log.splice(0, state.log.length - 220);
    state.logDirty = true;
  }

  function rebuildBlocked(state) {
    var m = state.map, blocked = new Uint8Array(m.w * m.h);
    for (var i = 0; i < m.w * m.h; i++) {
      // Water and rock deposits block movement; trees do not (villagers
      // weave through the forest — blocking every tree encloses villages).
      if (m.terrain[i] === SC.T.WATER ||
          (m.node[i] !== SC.N.NONE && m.node[i] !== SC.N.TREE && m.node[i] !== SC.N.PINE))
        blocked[i] = 1;
    }
    state.buildings.forEach(function (b) {
      if (b.type === 'farm') return; // farmers walk the furrows
      for (var y = b.y; y < b.y + b.h; y++)
        for (var x = b.x; x < b.x + b.w; x++) blocked[y * m.w + x] = 1;
    });
    state.blocked = blocked;
  }

  function addBuilding(state, type, x, y, done) {
    var def = CFG.BUILDINGS[type];
    var b = {
      id: state.nextId++, type: type, name: def.name, x: x, y: y,
      w: def.w, h: def.h, done: !!done, progress: done ? def.buildSeconds : 0,
      buildSeconds: def.buildSeconds, housing: def.housing, builderId: null
    };
    state.buildings.push(b);
    rebuildBlocked(state);
    return b;
  }

  function housingCap(state) {
    return state.buildings.reduce(function (s, b) {
      return s + (b.done ? b.housing : 0);
    }, 0);
  }
  function population(state) { return state.peasants.length + 1; } // + the king

  function tileCenter(tx, ty) {
    return { x: (tx + 0.5) * CFG.TILE, y: (ty + 0.5) * CFG.TILE };
  }

  function createGame(seed) {
    var rng = SC.rng.make('game:' + seed);
    var map = SC.mapgen.generate(seed);
    var s = map.start;
    var state = {
      seed: String(seed), rng: rng, map: map,
      time: 0, day: 1, dayFrac: 0.32, // start mid-morning
      stock: { food: CFG.START_STOCK.food, wood: CFG.START_STOCK.wood,
               stone: CFG.START_STOCK.stone, iron: 0, gold: 0 },
      buildings: [], peasants: [], king: null, log: [], logDirty: true,
      explored: new Uint8Array(map.w * map.h),
      visible: new Uint8Array(map.w * map.h),
      wear: new Float32Array(map.w * map.h),
      blocked: null, nextId: 1,
      stats: { gathered: { food: 0, wood: 0, stone: 0 }, built: 0, trips: 0 },
      plannerT: 1.5, fogT: 0, eatAcc: 0, warnT: {}, discovered: {},
      jobLogT: 0
    };
    // Starting village layout around the clearing centre.
    addBuilding(state, 'townhall', s.x - 1, s.y - 3, true);
    addBuilding(state, 'shrine', s.x + 3, s.y - 3, true);
    addBuilding(state, 'house', s.x - 5, s.y - 1, true);
    addBuilding(state, 'house', s.x + 4, s.y + 1, true);
    addBuilding(state, 'house', s.x - 4, s.y + 3, true);

    var used = [];
    var spots = [[-2, 0], [0, 0], [2, 0], [-1, 2], [1, 2], [0, -1]];
    for (var i = 0; i < CFG.START_PEASANTS; i++) {
      var name = SC.names.peasant(rng, used); used.push(name);
      var c = tileCenter(s.x + spots[i][0], s.y + spots[i][1]);
      state.peasants.push({
        id: state.nextId++, name: name, isKing: false,
        sprite: 'peasant' + (1 + (i % 3)),
        x: c.x, y: c.y, path: null, pathI: 0, speed: CFG.PEASANT_SPEED * rng.range(0.92, 1.08),
        job: 'Idle', task: null, carry: null, workT: 0, waitT: rng.range(0, 1.5),
        idleReason: 'just arrived', bob: rng.range(0, 6.28), facing: 1, moving: false
        // Stage 4 seams: happiness, loyalty, needs, family.
      });
    }
    var kc = tileCenter(s.x + 1, s.y - 1);
    state.king = {
      id: state.nextId++, name: SC.names.king(rng), isKing: true, sprite: 'king',
      x: kc.x, y: kc.y, path: null, pathI: 0, speed: CFG.KING_SPEED,
      job: 'Ruling', task: null, carry: null, waitT: 2, bob: 0, facing: 1, moving: false,
      mood: 'Content', shrineVisits: 0
      // Stage 2 seams: traits[], faith. Stage 3 seam: prayer state.
    };
    log(state, 'A new village is founded. ' + state.king.name +
      ' rules five peasants, and you watch from above.', 'god');
    log(state, 'You watch. You do not command. (Divine advice arrives in Stage 3.)', 'god');
    if (SC.ai && SC.ai.updateFog) SC.ai.updateFog(state, true);
    return state;
  }

  // Eating + day cycle. Called from ai.tick.
  function tickEconomy(state, dt) {
    var prevDay = state.day;
    state.time += dt;
    var totalDays = state.time / CFG.DAY_SECONDS + 0.32;
    state.day = Math.floor(totalDays) + 1;
    state.dayFrac = totalDays - Math.floor(totalDays);
    if (state.day !== prevDay) {
      log(state, 'Day ' + state.day + ' dawns. Stores: ' + Math.floor(state.stock.food) +
        ' food, ' + Math.floor(state.stock.wood) + ' wood, ' +
        Math.floor(state.stock.stone) + ' stone.', 'day');
    }
    state.eatAcc += dt * population(state) * CFG.EAT_PER_PERSON_DAY / CFG.DAY_SECONDS;
    while (state.eatAcc >= 1) {
      state.eatAcc -= 1;
      if (state.stock.food >= 1) state.stock.food -= 1;
      else if (!state.warnT.food || state.time - state.warnT.food > 30) {
        state.warnT.food = state.time;
        log(state, 'The stores are empty — hungry villagers work slowly. More food is needed!', 'warn');
      }
    }
  }

  function kingMood(state) {
    if (state.stock.food < 25) return 'Worried about food';
    if (housingCap(state) <= population(state)) return 'Worried about housing';
    if (state.stock.wood < 20) return 'Worried about wood';
    return 'Content';
  }

  SC.economy = {
    createGame: createGame, log: log, addBuilding: addBuilding,
    rebuildBlocked: rebuildBlocked, housingCap: housingCap,
    population: population, tickEconomy: tickEconomy, kingMood: kingMood,
    tileCenter: tileCenter
  };
})();
