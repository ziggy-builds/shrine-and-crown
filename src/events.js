/* SHRINE & CROWN — events.js  (Stage 4: random events)
   Droughts, harsh winters, disease, fires, bandits, good harvests,
   travelers and resource discoveries. Weighted, with a cooldown so
   life is eventful but not constant disaster (~one notable event every
   1.5-3 days from day 3). Major events send the king to pray, with
   event-specific counsel whose effects are real (see counselOptions /
   applyCounselEffect, consumed by prayer.js).
   Pure logic: browser + Node. Loaded after prayer.js, before economy.js;
   state is created in economy.createGame via initState. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};
  var CFG = SC.CFG;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function log(state, msg, kind) { SC.economy.log(state, msg, kind || 'event'); }
  function hasKing(state, id) { return SC.king.has(state.king, id); }

  var EVENT_DEFS = {
    drought:   { title: 'Drought', icon: '☀️', major: true, days: 2.6 },
    winter:    { title: 'Harsh winter', icon: '❄️', major: true, days: 3 },
    disease:   { title: 'Disease', icon: '🤒', major: true, days: 3 },
    fire:      { title: 'Fire!', icon: '🔥', major: true, days: 0.35 },
    bandits:   { title: 'Bandits!', icon: '🏴‍☠️', major: true, days: 1.1 },
    harvest:   { title: 'Good harvest', icon: '🌻', major: false, days: 0 },
    travelers: { title: 'Travelers', icon: '🧭', major: false, days: 0 },
    discovery: { title: 'Resource discovery', icon: '💎', major: false, days: 0 }
  };
  var EVENT_KINDS = Object.keys(EVENT_DEFS);

  function initState(state) {
    state.events = {
      active: [], history: [], seq: 0, lastKind: null,
      nextAt: CFG.DAY_SECONDS * CFG.EVENTS.FIRST_AT_DAY *
              state.rng.range(0.9, 1.25),
      checkT: 2, pendingPrayer: null
    };
    return state.events;
  }
  function hasActive(state, kind) {
    return !!(state.events && state.events.active.some(function (e) {
      return e.kind === kind;
    }));
  }
  function activeOf(state, kind) {
    return state.events ? state.events.active.filter(function (e) {
      return e.kind === kind;
    })[0] || null : null;
  }
  function banner(state, text, kind) {
    if (SC.people) SC.people.setBanner(state, text, kind || 'event', 16);
  }
  function record(state, ev, detail) {
    state.events.history.push({ kind: ev.kind, title: ev.title, day: state.day,
                                detail: detail || '' });
    if (state.events.history.length > 40) state.events.history.shift();
    state.stats.events++;
  }
  function startActive(state, kind, data) {
    var def = EVENT_DEFS[kind];
    var ev = { id: ++state.events.seq, kind: kind, title: def.title,
               icon: def.icon, startedAt: state.time,
               endsAt: state.time + def.days * CFG.DAY_SECONDS,
               data: data || {} };
    state.events.active.push(ev);
    state.events.lastKind = kind;
    if (SC.sound) SC.sound.play('event');
    return ev;
  }
  function endActive(state, ev, msg) {
    var i = state.events.active.indexOf(ev);
    if (i >= 0) state.events.active.splice(i, 1);
    if (msg) log(state, msg, 'event');
  }
  function requestEventPrayer(state, kind) {
    if (!SC.prayer || !SC.prayer.requestPrayer) return;
    // Crises (bandits/fire/disease) may break the prayer cooldown.
    var crisis = kind === 'bandits' || kind === 'fire' || kind === 'disease';
    if (!SC.prayer.requestPrayer(state, 'event_' + kind, crisis))
      state.events.pendingPrayer = 'event_' + kind;
  }

  // ---------- individual events ----------
  function evDrought(state) {
    var ev = startActive(state, 'drought', {});
    log(state, '☀️ DROUGHT: the rains fail. Crops wither and forage ' +
      'thins for days — yields are halved.', 'event');
    banner(state, '☀️ Drought — farm and forage yields halved');
    record(state, ev, 'yields halved');
    requestEventPrayer(state, 'drought');
    return ev;
  }
  function evWinter(state) {
    var ev = startActive(state, 'winter', {});
    log(state, '❄️ HARSH WINTER: bitter cold grips the village. People ' +
      'eat more, work slower, and huddle by their hearths.', 'event');
    banner(state, '❄️ Harsh winter — more food eaten, work slows');
    record(state, ev, 'cold snap');
    requestEventPrayer(state, 'winter');
    return ev;
  }
  function infect(state, p, quiet) {
    if (p.sick || p.isKing) return false;
    var resist = SC.people.traitMod(p, 'resist', 1);
    // Stage 6 herbalism: harder to catch, quicker to shake off.
    var herb = SC.research && SC.research.has(state, 'herbalism');
    var wellMul = SC.buildings.effects(state, 0).diseaseMul; // v1.2 well
    if (!quiet && !state.rng.chance(clamp(0.85 * resist *
        (herb ? 0.55 : 1) * wellMul, 0.05, 1))) return false;
    p.sick = true;
    p.sickT = CFG.DAY_SECONDS * state.rng.range(1.2, 2.4) * resist *
      (herb ? 0.55 : 1) * (wellMul < 1 ? 0.8 : 1);
    p.task = null; p.carry = null; p.job = 'Sick';
    p.idleReason = 'sick in bed';
    return true;
  }
  function evDisease(state) {
    var adults = state.peasants.filter(function (p) { return !p.sick; });
    var n = Math.min(adults.length, state.rng.int(1, 3));
    var names = [];
    for (var i = 0; i < n && adults.length; i++) {
      var p = adults.splice(state.rng.int(0, adults.length - 1), 1)[0];
      if (infect(state, p, true)) names.push(p.name);
    }
    var ev = startActive(state, 'disease', { quarantine: false, spreadT: 20 });
    log(state, '🤒 DISEASE: a sickness spreads through the village — ' +
      (names.join(', ') || 'someone') + ' taken ill. Rest and care ' +
      'will matter.', 'event');
    banner(state, '🤒 Disease in the village — ' + names.join(', ') + ' ill');
    state.village.trauma = clamp(state.village.trauma + 8, 0, 45);
    record(state, ev, names.join(', ') + ' ill');
    requestEventPrayer(state, 'disease');
    return ev;
  }
  function evFire(state) {
    var candidates = state.buildings.filter(function (b) {
      return b.done && b.type !== 'townhall' && b.type !== 'shrine' &&
             b.type !== 'well'; // stone well does not burn
    });
    if (!candidates.length) return evHarvest(state);
    var b = state.rng.pick(candidates);
    // Water nearby helps the bucket line.
    var waterNear = false, m = state.map;
    for (var y = b.y - 8; y <= b.y + b.h + 7 && !waterNear; y++)
      for (var x = b.x - 8; x <= b.x + b.w + 7; x++)
        if (x >= 0 && y >= 0 && x < m.w && y < m.h &&
            m.terrain[y * m.w + x] === SC.T.WATER) waterNear = true;
    b.hp = (waterNear ? 55 : 32) +
      (SC.buildings.has(state, 0, 'well') ? 18 : 0); // bucket line
    b.burningUntil = state.time + 20;
    var ev = startActive(state, 'fire',
      { buildingId: b.id, buildingType: b.type, waterNear: waterNear });
    ev.endsAt = state.time + 20;
    log(state, '🔥 FIRE! The ' + b.name.toLowerCase() + ' is ablaze' +
      (waterNear ? ' — but water is near, and the bucket line forms fast.'
                 : ' — and water is far. It may not survive.'), 'event');
    banner(state, '🔥 Fire! The ' + b.name.toLowerCase() + ' is burning');
    state.village.trauma = clamp(state.village.trauma + 14, 0, 45);
    state.peasants.forEach(function (p) {
      if (Math.hypot(p.x - (b.x + b.w / 2) * CFG.TILE, p.y - (b.y + b.h / 2) * CFG.TILE) < CFG.TILE * 8)
        p.fleeUntil = state.time + 12;
    });
    record(state, ev, b.name + ' burning');
    requestEventPrayer(state, 'fire');
    return ev;
  }
  function resolveFire(state, ev) {
    var b = state.buildings.filter(function (x) {
      return x.id === ev.data.buildingId;
    })[0];
    if (!b) { endActive(state, ev); return; }
    b.burningUntil = 0;
    var savedChance = (ev.data.waterNear ? 0.72 : 0.34) +
                      (ev.data.helped ? 0.25 : 0) +
                      SC.buildings.effects(state, 0).fireSaveBonus;
    // v1.4: flames lick the palisade if it stands near (stone
    // walls are immune).
    if (SC.walls) {
      var wv = SC.walls.of(state, 0);
      wv.segments.forEach(function (sg) {
        if (sg.done && !sg.water && sg.tier === 1 &&
            Math.abs(sg.x - (b.x + b.w / 2)) <= 4 &&
            Math.abs(sg.y - (b.y + b.h / 2)) <= 4)
          SC.walls.damageSegment(state, 0, sg, 26, 'fire');
      });
    }
    if (state.rng.chance(savedChance)) {
      b.hp = 72;
      log(state, '🧯 The fire is beaten back! The ' + b.name.toLowerCase() +
        ' stands, scorched but whole.', 'event');
      state.village.morale = clamp(state.village.morale + 4, -25, 25);
    } else {
      var i = state.buildings.indexOf(b);
      if (i >= 0) state.buildings.splice(i, 1);
      SC.economy.rebuildBlocked(state);
      SC.people.assignHomes(state);
      log(state, '🔥 The ' + b.name.toLowerCase() + ' burns to the ground. ' +
        'Ashes and grief remain.', 'event');
      state.village.morale = clamp(state.village.morale - 8, -25, 25);
      state.village.loyaltyMod -= 3;
      ev.data.destroyed = b.type;
    }
    endActive(state, ev);
  }
  function evBandits(state) {
    var towers = state.buildings.filter(function (b) {
      return b.type === 'watchtower' && b.done;
    }).length;
    var militiaN = state.peasants.filter(function (q) { return q.militia; }).length;
    var defence = towers * 0.22 + Math.min(0.24, militiaN * 0.05) +
                  (hasKing(state, 'warlike') ? 0.18 : 0) +
                  (hasKing(state, 'paranoid') ? 0.10 : 0);
    var frac = clamp(state.rng.range(0.16, 0.30) - defence, 0.04, 0.32);
    // v1.4: an intact ring keeps bandits outside the stores.
    var walled = SC.walls && SC.walls.isIntact(state, 0);
    if (walled) frac *= SC.walls.info(state, 0).tier >= 2 ? 0.22 : 0.38;
    var stolenFood = Math.floor(state.stock.food * frac);
    var stolenWood = Math.floor(state.stock.wood * frac * 0.7);
    state.stock.food -= stolenFood;
    state.stock.wood -= stolenWood;
    var ev = startActive(state, 'bandits',
      { stolenFood: stolenFood, stolenWood: stolenWood, towers: towers });
    log(state, '🏴‍☠️ BANDITS ' + (walled
      ? 'prowl outside the walls! The gates hold; they snatch only ' +
        stolenFood + ' food and ' + stolenWood + ' wood from the fields.'
      : 'raid the stores! They make off with ' +
        stolenFood + ' food and ' + stolenWood + ' wood' +
        (towers ? ' — the watchtower limited the damage.' :
                  ' — no watchtower warned the village.')) +
      ' They linger nearby, demanding more.', 'event');
    if (SC.walls) SC.walls.noteThreat(state, 0);
    banner(state, '🏴‍☠️ Bandits raid the stores — ' + stolenFood +
      ' food, ' + stolenWood + ' wood stolen');
    state.village.trauma = clamp(state.village.trauma +
      (walled ? 10 : 22), 0, 45);
    state.village.morale = clamp(state.village.morale -
      (walled ? 3 : 7), -25, 25);
    state.peasants.forEach(function (p) { p.fleeUntil = state.time + 10; });
    record(state, ev, 'stole ' + stolenFood + ' food, ' + stolenWood + ' wood');
    requestEventPrayer(state, 'bandits');
    return ev;
  }
  function evHarvest(state) {
    var pop = SC.economy.population(state);
    var amt = Math.round(state.rng.range(38, 62) + pop * 2.2);
    state.stock.food += amt;
    state.village.morale = clamp(state.village.morale + 8, -25, 25);
    var ev = { kind: 'harvest', title: EVENT_DEFS.harvest.title };
    log(state, '🌻 GOOD HARVEST: the fields give generously — +' + amt +
      ' food to the stores. The village feasts a little.', 'event');
    banner(state, '🌻 Good harvest — +' + amt + ' food');
    record(state, ev, '+' + amt + ' food');
    state.events.lastKind = 'harvest';
    return ev;
  }
  function evTravelers(state) {
    var pop = SC.economy.population(state);
    var housing = SC.economy.housingCap(state);
    var ev = { kind: 'travelers', title: EVENT_DEFS.travelers.title };
    var tavern = SC.buildings.has(state, 0, 'tavern');
    if (housing - pop >= 1 && state.stock.food > (tavern ? 40 : 55) &&
        pop < CFG.PEOPLE.POP_CAP) {
      var n = housing - pop >= 2 &&
        state.rng.chance(tavern ? 0.7 : 0.45) ? 2 : 1;
      var names = [];
      for (var i = 0; i < n; i++) names.push(SC.people.addTraveler(state).name);
      log(state, '🧭 TRAVELERS arrive seeking a home. ' + names.join(' and ') +
        ' join the village — roofs and food enough to welcome them.', 'event');
      banner(state, '🧭 Travelers join the village: ' + names.join(', '));
      state.village.morale = clamp(state.village.morale + 4, -25, 25);
      record(state, ev, names.join(', ') + ' joined');
    } else if (state.stock.wood >= 30) {
      var food = state.rng.int(26, 44);
      state.stock.wood -= 25; state.stock.food += food;
      log(state, '🧭 TRAVELERS pass through and trade fairly: 25 wood ' +
        'for ' + food + ' food, then move on.', 'event');
      banner(state, '🧭 Travelers trade 25 wood for ' + food + ' food');
      record(state, ev, 'traded for ' + food + ' food');
    } else {
      state.stock.food += 16;
      log(state, '🧭 TRAVELERS share a meal and leave 16 food in thanks ' +
        'for the shrine\'s shelter.', 'event');
      banner(state, '🧭 Travelers leave 16 food in thanks');
      record(state, ev, 'gift of 16 food');
    }
    state.events.lastKind = 'travelers';
    return ev;
  }
  function evDiscovery(state) {
    var m = state.map, best = null;
    var kinds = [SC.N.GOLD, SC.N.IRON, SC.N.STONE, SC.N.TREE];
    for (var k = 0; k < kinds.length && !best; k++) {
      var cands = [];
      for (var y = 2; y < m.h - 2; y++) for (var x = 2; x < m.w - 2; x++) {
        var i = y * m.w + x;
        if (m.node[i] === kinds[k] && !state.explored[i]) cands.push({ x: x, y: y });
      }
      if (cands.length) best = state.rng.pick(cands);
    }
    if (!best) best = { x: m.start.x + 32, y: m.start.y - 20 };
    var revealed = 0;
    for (var yy = best.y - 11; yy <= best.y + 11; yy++)
      for (var xx = best.x - 11; xx <= best.x + 11; xx++) {
        if (xx < 0 || yy < 0 || xx >= m.w || yy >= m.h) continue;
        if (Math.hypot(xx - best.x, yy - best.y) > 11) continue;
        var ii = yy * m.w + xx;
        if (!state.explored[ii]) {
          state.explored[ii] = 1; revealed++;
          state.exploredCount = (state.exploredCount || 0) + 1;
        }
      }
    var nodeKind = m.node[best.y * m.w + best.x];
    var what = nodeKind === SC.N.GOLD ? 'a rich gold vein'
             : nodeKind === SC.N.IRON ? 'a rich iron seam'
             : nodeKind === SC.N.STONE ? 'fine building stone'
             : 'a lush grove';
    state.ping = { x: best.x, y: best.y, until: state.time + CFG.DAY_SECONDS * 1.5 };
    var ev = { kind: 'discovery', title: EVENT_DEFS.discovery.title };
    log(state, '💎 DISCOVERY: word reaches the village of ' + what +
      ' out in the wilds (' + revealed + ' new tiles mapped). ' +
      'It glows on your minimap.', 'event');
    banner(state, '💎 Discovery: ' + what + ' revealed on the minimap');
    record(state, ev, what + ', ' + revealed + ' tiles');
    state.events.lastKind = 'discovery';
    return ev;
  }
  var STARTERS = { drought: evDrought, winter: evWinter, disease: evDisease,
                   fire: evFire, bandits: evBandits, harvest: evHarvest,
                   travelers: evTravelers, discovery: evDiscovery };
  function forceEvent(state, kind) {
    if (!state.events) initState(state);
    if (!STARTERS[kind]) return null;
    var ev = STARTERS[kind](state);
    refreshMods(state);
    return ev;
  }

  // ---------- scheduling ----------
  function pickKind(state) {
    var season = SC.people.seasonOf(state);
    var pop = SC.economy.population(state);
    var weights = {
      harvest: hasActive(state, 'drought') ? 0 : 16,
      travelers: 14, discovery: 12,
      drought: hasActive(state, 'drought') ? 0 : (season === 'Summer' ? 17 : 10),
      winter: hasActive(state, 'winter') ? 0
            : season === 'Winter' ? 22 : season === 'Autumn' ? 11 : 3,
      disease: hasActive(state, 'disease') ? 0 : (pop >= 8 ? 13 : 9),
      fire: hasActive(state, 'fire') ? 0 : 8,
      bandits: hasActive(state, 'bandits') ? 0 : (state.stock.food > 70 ? 13 : 8)
    };
    if (state.events.lastKind) weights[state.events.lastKind] *= 0.25;
    var total = 0;
    EVENT_KINDS.forEach(function (k) { total += weights[k]; });
    var roll = state.rng.next() * total;
    for (var i = 0; i < EVENT_KINDS.length; i++) {
      roll -= weights[EVENT_KINDS[i]];
      if (roll <= 0) return EVENT_KINDS[i];
    }
    return 'harvest';
  }
  function scheduleNext(state) {
    state.events.nextAt = state.time + CFG.DAY_SECONDS *
      state.rng.range(CFG.EVENTS.MIN_GAP_DAYS, CFG.EVENTS.MAX_GAP_DAYS);
  }

  // ---------- counsel options for event / unrest prayers ----------
  // Consumed by prayer.js templates(): each option forces a real decree
  // AND carries an effect applied on follow/partly (applyCounselEffect).
  function counselOptions(state, kind) {
    var f = SC.prayer.facts(state);
    switch (kind) {
      case 'unrest': return [
        { leaning: 'mercy', decree: 'rest', metric: 'unrest', effect: 'feast',
          label: 'Hold a feast and rest day — bread and mercy, at royal expense (25 food).' },
        { leaning: 'growth', decree: 'build_house', metric: 'housing', effect: null,
          label: 'Build roofs and room — give families a future here.' },
        { leaning: 'war', decree: 'fortify', metric: 'unrest', effect: 'crackdown',
          label: 'Crack down. Guards, curfew, obedience — quiet streets, cold hearts.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'happiness', effect: 'blessing',
          label: 'Bring them to the shrine. Let prayer cool what anger heated.' }
      ];
      case 'event_bandits': return [
        { leaning: 'war', decree: 'fortify', metric: 'safety', effect: 'fight_bandits',
          label: 'Fight them off — drive the bandits from your lands.' },
        { leaning: 'wealth', decree: 'stockpile_wood', metric: 'safety', effect: 'pay_bandits',
          label: 'Pay them off — tribute is cheaper than blood (30 food, 15 wood).' },
        { leaning: 'defence', decree: 'stockpile_stone', metric: 'safety', effect: 'hide_stores',
          label: 'Hide the stores and post watches — deny them a second raid.' },
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'comfort',
          label: 'Comfort the frightened first — people before property.' }
      ];
      case 'event_disease': return [
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'quarantine',
          label: 'Quarantine and rest — the sick apart, the well cared for.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Pray at the shrine — let faith carry what medicine cannot.' },
        { leaning: 'growth', decree: 'stockpile_food', metric: 'food', effect: null,
          label: 'Feed the sick well — full stores are the best physic.' },
        { leaning: 'war', decree: 'fortify', metric: 'safety', effect: 'expel_sick',
          label: 'Drive the sick beyond the palisade. Cruel, but the village lives.' }
      ];
      case 'event_drought': return [
        { leaning: 'mercy', decree: 'stockpile_food', metric: 'food', effect: 'ration',
          label: 'Ration wisely and forage far — stretch every loaf.' },
        { leaning: 'exploration', decree: 'scout', metric: 'explored', effect: null,
          label: 'Scout for water and green land beyond the dry hills.' },
        { leaning: 'growth', decree: 'build_farm', metric: 'buildings', effect: null,
          label: 'Dig in — more fields, so the next drought bites less.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Pray for rain, and let them see you pray.' }
      ];
      case 'event_fire': return [
        { leaning: 'growth', decree: 'build_house', metric: 'housing', effect: null,
          label: 'Rebuild at once — ashes today, roofs tomorrow.' },
        { leaning: 'defence', decree: 'stockpile_stone', metric: 'stone', effect: 'firewatch',
          label: 'Stone, watches and water barrels — never again.' },
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'comfort',
          label: 'Comfort those who lost their home before all else.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Give thanks at the shrine that no lives were lost.' }
      ];
      case 'event_winter': return [
        { leaning: 'mercy', decree: 'stockpile_food', metric: 'food', effect: 'ration',
          label: 'Ration the stores — winter is long, hunger longer.' },
        { leaning: 'wealth', decree: 'stockpile_wood', metric: 'wood', effect: null,
          label: 'Firewood is life — fill the woodpile before the deep cold.' },
        { leaning: 'growth', decree: 'build_house', metric: 'housing', effect: null,
          label: 'More roofs, thicker walls — no one sleeps in the snow.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Keep the shrine fire lit. Hope is also warmth.' }
      ];
      default: return null;
    }
  }
  // Returns a sentence appended to the outcome text.
  function applyCounselEffect(state, option, outcome) {
    var full = outcome === 'follow';
    var scale = full ? 1 : 0.5;
    var v = state.village;
    v.unrestFloor = 0; v.unrestFloorUntil = 0;
    switch (option.effect) {
      case 'feast': {
        var cost = Math.min(state.stock.food, Math.round(25 * scale) || 12);
        state.stock.food -= cost;
        v.feastUntil = state.time + CFG.DAY_SECONDS * (full ? 1.6 : 0.8);
        v.morale = clamp(v.morale + 12 * scale, -25, 25);
        v.loyaltyMod += 7 * scale;
        v.unrest = clamp(v.unrest - 17 * scale, 0, 100);
        return 'A feast is held (' + cost + ' food) — bellies and hearts fill.';
      }
      case 'crackdown': {
        v.crackdownUntil = state.time + CFG.DAY_SECONDS * (full ? 2 : 1);
        v.unrest = clamp(v.unrest - 21 * scale, 0, 100);
        v.loyaltyMod -= 11 * scale;
        v.morale = clamp(v.morale - 8 * scale, -25, 25);
        return 'Crackdown: guards patrol and streets go quiet — but loyalty curdles.';
      }
      case 'blessing': {
        state.king.faith = clamp(state.king.faith + 5 * scale, 0, 100);
        v.morale = clamp(v.morale + 7 * scale, -25, 25);
        v.unrest = clamp(v.unrest - 7 * scale, 0, 100);
        return 'Prayer steadies the village; the devout take heart.';
      }
      case 'comfort': {
        v.morale = clamp(v.morale + 9 * scale, -25, 25);
        v.loyaltyMod += 5 * scale;
        v.unrest = clamp(v.unrest - 9 * scale, 0, 100);
        v.trauma = Math.max(0, v.trauma - 8 * scale);
        return 'The frightened are comforted; fear loosens its grip.';
      }
      case 'ration': {
        var ev = activeOf(state, 'drought') || activeOf(state, 'winter');
        if (ev) ev.data.ration = true;
        state.rationUntil = state.time + CFG.DAY_SECONDS * (full ? 2.2 : 1.1);
        v.morale = clamp(v.morale - 3 * scale, -25, 25);
        return 'Rations are set — stores will stretch further.';
      }
      case 'quarantine': {
        var dis = activeOf(state, 'disease');
        if (dis) { dis.data.quarantine = true;
                   dis.endsAt -= CFG.DAY_SECONDS * 0.8 * scale; }
        state.peasants.forEach(function (p) {
          if (p.sick) p.sickT *= full ? 0.72 : 0.86;
        });
        v.morale = clamp(v.morale + 4 * scale, -25, 25);
        return 'The sick are tended apart; the sickness weakens.';
      }
      case 'expel_sick': {
        var dis2 = activeOf(state, 'disease');
        if (dis2) dis2.endsAt = Math.min(dis2.endsAt,
                                         state.time + CFG.DAY_SECONDS * 0.4);
        v.loyaltyMod -= 13 * scale;
        v.morale = clamp(v.morale - 10 * scale, -25, 25);
        v.unrest = clamp(v.unrest + 8 * scale, 0, 100);
        return 'The sick are driven out. The village is safer — and colder-hearted.';
      }
      case 'fight_bandits': {
        var towers = state.buildings.filter(function (b) {
          return b.type === 'watchtower' && b.done;
        }).length;
        var militiaC = state.peasants.filter(function (q) { return q.militia; }).length;
        var chance = 0.42 + towers * 0.16 + Math.min(0.3, militiaC * 0.07) +
                     (hasKing(state, 'warlike') ? 0.18 : 0) +
                     (SC.walls && SC.walls.isIntact(state, 0) ? 0.2 : 0) +
                     (full ? 0.12 : 0);
        var ban = activeOf(state, 'bandits');
        if (state.rng.chance(chance)) {
          if (ban) endActive(state, ban,
            '⚔️ The militia drives the bandits off! The village cheers its king.');
          v.morale = clamp(v.morale + 11 * scale, -25, 25);
          v.loyaltyMod += 6 * scale;
          v.trauma = Math.max(0, v.trauma - 14);
          return 'The bandits are driven off — pride swells.';
        }
        var hurt = state.peasants.filter(function (p) {
          return SC.people.isAdult(p) && !p.sick;
        })[0];
        if (hurt) { hurt.health = clamp(hurt.health - 26, 5, 100); }
        v.trauma = clamp(v.trauma + 8, 0, 45);
        v.morale = clamp(v.morale - 6 * scale, -25, 25);
        return 'The fight goes badly' +
          (hurt ? ' — ' + hurt.name + ' is wounded' : '') +
          ', and the bandits linger.';
      }
      case 'pay_bandits': {
        var fCost = Math.min(state.stock.food, Math.round(30 * scale) || 15);
        var wCost = Math.min(state.stock.wood, Math.round(15 * scale) || 8);
        state.stock.food -= fCost; state.stock.wood -= wCost;
        var ban2 = activeOf(state, 'bandits');
        if (ban2) endActive(state, ban2,
          '🪙 Tribute is paid (' + fCost + ' food, ' + wCost +
          ' wood) and the bandits melt into the wilds.');
        v.trauma = Math.max(0, v.trauma - 12);
        v.loyaltyMod -= 3 * scale;
        return 'Tribute buys peace — for now.';
      }
      case 'hide_stores': {
        var ban3 = activeOf(state, 'bandits');
        if (ban3) { ban3.data.hidden = true;
                    ban3.endsAt -= CFG.DAY_SECONDS * 0.5 * scale; }
        v.trauma = Math.max(0, v.trauma - 7 * scale);
        return 'Stores are hidden and watches posted; a second raid finds little.';
      }
      case 'firewatch': {
        var fire = activeOf(state, 'fire');
        if (fire) fire.data.helped = true;
        v.trauma = Math.max(0, v.trauma - 6 * scale);
        return 'Bucket lines and fire-watches are organised.';
      }
      default: return '';
    }
  }

  // ---------- tick ----------
  function refreshMods(state) {
    var season = SC.people.seasonOf(state);
    state.season = season;
    var yieldMul = hasActive(state, 'drought') ? 0.45 : 1;
    var paceMul = hasActive(state, 'winter') ? 0.82
                : season === 'Winter' ? 0.94 : 1;
    var foodUseMul = hasActive(state, 'winter') ? 1.45
                   : season === 'Winter' ? 1.15 : 1;
    if (state.rationUntil && state.time < state.rationUntil) foodUseMul *= 0.66;
    state.eventMods = { yieldMul: yieldMul, paceMul: paceMul,
                        foodUseMul: foodUseMul };
  }
  function tick(state, dt) {
    if (!state.events) return;
    var evs = state.events;
    refreshMods(state);
    // Active event progression.
    for (var i = evs.active.length - 1; i >= 0; i--) {
      var ev = evs.active[i];
      if (ev.kind === 'disease') {
        ev.data.spreadT -= dt;
        if (ev.data.spreadT <= 0) {
          ev.data.spreadT = CFG.DAY_SECONDS * 0.55;
          var sickCount = state.peasants.filter(function (p) { return p.sick; }).length;
          var spreadChance = (ev.data.quarantine ? 0.10 : 0.34) *
                             Math.min(1, sickCount / 2) *
                             (SC.research &&
                              SC.research.has(state, 'herbalism') ? 0.5 : 1) *
                             SC.buildings.effects(state, 0).diseaseMul;
          if (sickCount > 0 && state.rng.chance(spreadChance)) {
            var healthy = state.peasants.filter(function (p) { return !p.sick; });
            if (healthy.length) {
              var victim = state.rng.pick(healthy);
              if (infect(state, victim, false))
                log(state, '🤒 The sickness spreads — ' + victim.name +
                  ' has taken ill.', 'event');
            }
          }
        }
      }
      if (state.time >= ev.endsAt) {
        if (ev.kind === 'fire') resolveFire(state, ev);
        else if (ev.kind === 'bandits') {
          if (!ev.data.hidden && state.rng.chance(0.55)) {
            var f2 = Math.floor(state.stock.food * 0.08);
            state.stock.food -= f2;
            endActive(state, ev, '🏴‍☠️ The bandits snatch ' + f2 +
              ' more food on their way out, then vanish into the wilds.');
          } else {
            endActive(state, ev,
              '🏴‍☠️ The bandits drift away. The village breathes again.');
          }
          state.village.morale = clamp(state.village.morale + 3, -25, 25);
        }
        else if (ev.kind === 'drought')
          endActive(state, ev, '🌧️ Rain at last — the drought breaks.');
        else if (ev.kind === 'winter')
          endActive(state, ev, '🌤️ The bitter cold loosens its grip.');
        else if (ev.kind === 'disease') {
          state.peasants.forEach(function (p) { p.sick = false; p.sickT = 0; });
          endActive(state, ev, '💚 The sickness passes. The village recovers.');
        }
        else endActive(state, ev);
      }
    }
    // Queued event prayer (king was busy praying when it struck).
    if (evs.pendingPrayer && state.prayer && state.prayer.phase === 'none' &&
        SC.prayer.requestPrayer) {
      var kind = evs.pendingPrayer;
      if (SC.prayer.requestPrayer(state, kind, true)) evs.pendingPrayer = null;
    }
    // Scheduling: nothing before day ~3, then one event every 1.5-3 days.
    // A rebellion in progress postpones fate's next blow.
    evs.checkT -= dt;
    if (evs.checkT <= 0) {
      evs.checkT = 2;
      if (state.time >= evs.nextAt && !state.village.rebellion &&
          (!state.prayer || state.prayer.phase === 'none')) {
        forceEvent(state, pickKind(state));
        scheduleNext(state);
      }
    }
    refreshMods(state);
  }

  SC.events = {
    EVENT_DEFS: EVENT_DEFS, EVENT_KINDS: EVENT_KINDS,
    initState: initState, tick: tick, forceEvent: forceEvent,
    hasActive: hasActive, activeOf: activeOf,
    counselOptions: counselOptions, applyCounselEffect: applyCounselEffect,
    refreshMods: refreshMods
  };
})();
