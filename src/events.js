/* SHRINE & CROWN — events.js  (Stage 4: random events; v1.5 tiered)
   Three tiers on separate timers so life is eventful but not constant
   disaster: MINOR village moments every ~0.7-1.2 days (lost sheep, a
   bard, a stray dog…), MAJOR events every ~1.9-2.9 days (the original
   eight plus wolves, flood, market fair, pilgrims, feud, tax
   collector, mine cave-in), and MEGA events rarely (first no earlier
   than ~day 8, then every ~12-20 days, max one active: Great Plague,
   Great Flood, Earthquake, Comet Omen, Warlord Horde, Royal Envoy,
   Golden Age, Long Winter). Decision/crisis majors and all megas send
   the king to pray with event-specific counsel whose effects are real
   (counselOptions / applyCounselEffect, consumed by prayer.js; every
   decree id is an existing king.js decree). Good-news majors
   (harvest/travelers/discovery) keep their old no-prayer behaviour.
   Counts land on state.eventStats {total,minor,major,mega,byKind}.
   NOTE for prayer.js integration: SITUATIONS + CUSTOM_KINDS need an
   'event_<kind>' entry per major/mega kind below, or requestPrayer
   degrades them to a generic periodic prayer (no crash).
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

  // days = active duration (0 = instant). major kept for compat:
  // true for every major/mega tier kind.
  var EVENT_DEFS = {
    // ---- minor: frequent village moments ----
    lost_sheep:     { title: 'Lost sheep', icon: '🐑', tier: 'minor', days: 0 },
    traveling_bard: { title: 'Traveling bard', icon: '🎻', tier: 'minor', days: 0 },
    broken_cart:    { title: 'Broken cart', icon: '🛒', tier: 'minor', days: 0 },
    bee_swarm:      { title: 'Bee swarm', icon: '🐝', tier: 'minor', days: 0 },
    stray_dog:      { title: 'Stray dog', icon: '🐕', tier: 'minor', days: 0 },
    wedding_feast:  { title: 'Wedding feast', icon: '💐', tier: 'minor', days: 0 },
    good_fishing:   { title: 'Good fishing', icon: '🎣', tier: 'minor', days: 0 },
    misplaced_tools:{ title: 'Misplaced tools', icon: '🔧', tier: 'minor', days: 0 },
    comet_streak:   { title: 'Comet streak', icon: '☄️', tier: 'minor', days: 0 },
    shiny_stone:    { title: 'Shiny stone', icon: '✨', tier: 'minor', days: 0 },
    bumper_berries: { title: 'Bumper berries', icon: '🫐', tier: 'minor', days: 0 },
    wandering_monk: { title: 'Wandering monk', icon: '🧘', tier: 'minor', days: 0 },
    // ---- major: the original eight ----
    drought:   { title: 'Drought', icon: '☀️', tier: 'major', days: 2.6 },
    winter:    { title: 'Harsh winter', icon: '❄️', tier: 'major', days: 3 },
    disease:   { title: 'Disease', icon: '🤒', tier: 'major', days: 3 },
    fire:      { title: 'Fire!', icon: '🔥', tier: 'major', days: 0.35 },
    bandits:   { title: 'Bandits!', icon: '🏴‍☠️', tier: 'major', days: 1.1 },
    harvest:   { title: 'Good harvest', icon: '🌻', tier: 'major', days: 0 },
    travelers: { title: 'Travelers', icon: '🧭', tier: 'major', days: 0 },
    discovery: { title: 'Resource discovery', icon: '💎', tier: 'major', days: 0 },
    // ---- major: v1.5 additions ----
    wolf_pack:    { title: 'Wolf pack', icon: '🐺', tier: 'major', days: 1.2 },
    flood:        { title: 'Flood', icon: '🌊', tier: 'major', days: 2.2 },
    market_fair:  { title: 'Market fair', icon: '🎪', tier: 'major', days: 1 },
    pilgrims:     { title: 'Pilgrims', icon: '🕯️', tier: 'major', days: 0 },
    family_feud:  { title: 'Family feud', icon: '😤', tier: 'major', days: 2 },
    tax_collector:{ title: 'Tax collector', icon: '🧾', tier: 'major', days: 1.5 },
    mine_cavein:  { title: 'Mine cave-in', icon: '⛏️', tier: 'major', days: 0 },
    // ---- mega: rare, one at a time ----
    great_plague: { title: 'The Great Plague', icon: '☠️', tier: 'mega', days: 5 },
    great_flood:  { title: 'The Great Flood', icon: '🌊', tier: 'mega', days: 3.5 },
    earthquake:   { title: 'Earthquake', icon: '🫨', tier: 'mega', days: 1 },
    comet_omen:   { title: 'Comet Omen', icon: '☄️', tier: 'mega', days: 3 },
    warlord_horde:{ title: 'Warlord Horde', icon: '⚔️', tier: 'mega', days: 2 },
    royal_envoy:  { title: 'Royal Envoy', icon: '👑', tier: 'mega', days: 1 },
    golden_age:   { title: 'Golden Age', icon: '🌅', tier: 'mega', days: 4 },
    long_winter:  { title: 'The Long Winter', icon: '🥶', tier: 'mega', days: 6 }
  };
  var EVENT_KINDS = Object.keys(EVENT_DEFS);
  // Dual-shape catalogue: catalogue.minor/major/mega are kind lists
  // (tier -> kinds), and catalogue[kind] is that kind's def.
  var catalogue = { minor: [], major: [], mega: [] };
  EVENT_KINDS.forEach(function (k) {
    EVENT_DEFS[k].major = EVENT_DEFS[k].tier !== 'minor';
    catalogue[EVENT_DEFS[k].tier].push(k);
    catalogue[k] = EVENT_DEFS[k];
  });
  // Kinds that send the king to pray, and which of those may break
  // the prayer cooldown as a crisis.
  var PRAYER_KINDS = { drought: 1, winter: 1, disease: 1, fire: 1,
    bandits: 1, wolf_pack: 1, flood: 1, market_fair: 1, pilgrims: 1,
    family_feud: 1, tax_collector: 1, mine_cavein: 1,
    great_plague: 1, great_flood: 1, earthquake: 1, comet_omen: 1,
    warlord_horde: 1, royal_envoy: 1, golden_age: 1, long_winter: 1 };
  var CRISIS_KINDS = { bandits: 1, fire: 1, disease: 1, wolf_pack: 1,
    flood: 1, mine_cavein: 1, tax_collector: 1, great_plague: 1,
    great_flood: 1, earthquake: 1, warlord_horde: 1, long_winter: 1 };
  function tierOf(kind) {
    return EVENT_DEFS[kind] ? EVENT_DEFS[kind].tier : 'major';
  }

  // Flat tier counts + per-kind counts: eventStats.mega is a number,
  // eventStats.byKind.golden_age counts that kind.
  function freshStats() {
    return { total: 0, minor: 0, major: 0, mega: 0, byKind: {} };
  }
  function initState(state) {
    var majorAt = CFG.DAY_SECONDS * CFG.EVENTS.FIRST_AT_DAY *
                  state.rng.range(0.9, 1.25);
    state.events = {
      active: [], history: [], seq: 0, lastKind: null,
      lastMinorKind: null, lastMajorKind: null, lastMegaKind: null,
      nextAt: majorAt,           // compat alias of nextMajorAt
      nextMajorAt: majorAt,
      nextMinorAt: CFG.DAY_SECONDS * state.rng.range(0.7, 1.3),
      // First mega: ~day 8-14 (never before day ~6); later megas
      // are spaced 12-20 days apart (see scheduleNext).
      nextMegaAt: CFG.DAY_SECONDS * state.rng.range(7.5, 13.5),
      lastMegaAt: -99999, lastMajorAt: -99999,
      checkT: 2, pendingPrayer: null
    };
    state.eventStats = freshStats();
    return state.events;
  }
  // Old saves: fill v1.5 fields in place without resetting timers
  // that already exist. Snapshot-friendly plain data only.
  function ensureState(state) {
    if (!state.events) return initState(state);
    var evs = state.events;
    if (!evs.active) evs.active = [];
    if (!evs.history) evs.history = [];
    if (evs.seq === undefined) evs.seq = 0;
    if (evs.nextMajorAt === undefined)
      evs.nextMajorAt = evs.nextAt !== undefined ? evs.nextAt
        : state.time + CFG.DAY_SECONDS * 2;
    if (evs.nextAt === undefined) evs.nextAt = evs.nextMajorAt;
    if (evs.nextMinorAt === undefined)
      evs.nextMinorAt = state.time + CFG.DAY_SECONDS * 0.9;
    if (evs.nextMegaAt === undefined)
      evs.nextMegaAt = state.time + CFG.DAY_SECONDS *
        Math.max(6, state.rng ? state.rng.range(9, 15) : 12);
    if (evs.lastMegaAt === undefined) evs.lastMegaAt = -99999;
    if (evs.lastMajorAt === undefined) evs.lastMajorAt = -99999;
    if (evs.checkT === undefined) evs.checkT = 2;
    if (evs.pendingPrayer === undefined) evs.pendingPrayer = null;
    if (!state.eventStats) state.eventStats = freshStats();
    ['minor', 'major', 'mega', 'total'].forEach(function (t) {
      if (typeof state.eventStats[t] !== 'number') state.eventStats[t] = 0;
    });
    if (!state.eventStats.byKind) state.eventStats.byKind = {};
    return evs;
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
  // Tier-scaled banner: minor moments never stomp a fresh major/mega
  // or unrest banner; megas linger longest.
  function banner(state, text, kind, tier) {
    if (!SC.people) return;
    tier = tier || 'major';
    if (tier === 'minor' && state.banner &&
        state.banner.until > state.time + 4 &&
        state.banner.kind !== 'minor') return;
    SC.people.setBanner(state, text,
      tier === 'minor' ? 'minor'
        : tier === 'mega' ? 'mega' : (kind || 'event'),
      tier === 'mega' ? 22 : tier === 'minor' ? 9 : 16);
  }
  function record(state, ev, detail) {
    ensureState(state);
    var tier = ev.tier || tierOf(ev.kind);
    state.events.history.push({ kind: ev.kind, title: ev.title, tier: tier,
                                day: state.day, detail: detail || '' });
    if (state.events.history.length > 60) state.events.history.shift();
    state.stats.events++;
    var st = state.eventStats;
    st.total++; st[tier]++;
    st.byKind[ev.kind] = (st.byKind[ev.kind] || 0) + 1;
    state.events.lastKind = ev.kind;
    if (tier === 'minor') state.events.lastMinorKind = ev.kind;
    else if (tier === 'major') {
      state.events.lastMajorKind = ev.kind;
      state.events.lastMajorAt = state.time;
    } else {
      state.events.lastMegaKind = ev.kind;
      state.events.lastMegaAt = state.time;
    }
  }
  function startActive(state, kind, data) {
    ensureState(state);
    var def = EVENT_DEFS[kind];
    var ev = { id: ++state.events.seq, kind: kind, title: def.title,
               icon: def.icon, tier: def.tier, startedAt: state.time,
               endsAt: state.time + def.days * CFG.DAY_SECONDS,
               data: data || {} };
    state.events.active.push(ev);
    state.events.lastKind = kind;
    if (SC.sound) SC.sound.play('event');
    return ev;
  }
  // Instant (non-active) event record with the same shape.
  function instantEv(kind) {
    var def = EVENT_DEFS[kind];
    return { kind: kind, title: def.title, icon: def.icon, tier: def.tier };
  }
  // ---- shared effect helpers (all guarded, stock never negative) ----
  function addStock(state, res, amt) {
    if (state.stock[res] === undefined) state.stock[res] = 0;
    state.stock[res] = Math.max(0, state.stock[res] + amt);
    return state.stock[res];
  }
  function morale(state, amt) {
    state.village.morale = clamp(state.village.morale + amt, -25, 25);
  }
  function loyalty(state, amt) { state.village.loyaltyMod += amt; }
  function shock(state, amt) {
    var v = state.village;
    v.eventShock = clamp((v.eventShock || 0) + amt, 0, 26);
    v.trauma = clamp((v.trauma || 0) + amt * 0.7, 0, 45);
  }
  function faith(state, amt) {
    state.king.faith = clamp(state.king.faith + amt, 0, 100);
  }
  function randomAdult(state) {
    var pool = state.peasants.filter(function (p) {
      return SC.people.isAdult(p) && !p.leaving;
    });
    return pool.length ? state.rng.pick(pool) : null;
  }
  function damageBuilding(state, b, amt) {
    if (!b) return;
    b.hp = Math.max(8, (b.hp === undefined ? 100 : b.hp) - amt);
  }
  function hasBuildingType(state, types) {
    return (state.buildings || []).some(function (b) {
      return b.done && types.indexOf(b.type) >= 0;
    });
  }
  // Occasionally the same fate hits a neighbour. Guarded against
  // missing/partial rival fields; a rumour is logged only when that
  // rival has been discovered.
  function rivalRipple(state, kind, severity) {
    var rivals = (state.rivals || []).filter(function (r) {
      return r && r.stock && typeof r.pop === 'number';
    });
    if (!rivals.length) return null;
    var tier = tierOf(kind);
    var chance = tier === 'mega' ? 0.4 : tier === 'major' ? 0.22 : 0;
    if (!chance || !state.rng.chance(chance)) return null;
    var known = rivals.filter(function (r) { return r.discovered; });
    var r = state.rng.pick(known.length && state.rng.chance(0.75)
      ? known : rivals);
    var s = severity || 1; // >0 bad for them, <0 good for them
    r.stock.food = Math.max(0, (r.stock.food || 0) -
      Math.round(14 * s * (tier === 'mega' ? 2 : 1)));
    r.stock.wood = Math.max(0, (r.stock.wood || 0) -
      Math.round(8 * s * (tier === 'mega' ? 2 : 1)));
    if (typeof r.happiness === 'number')
      r.happiness = clamp(r.happiness - 5 * s, 4, 98);
    if (typeof r.unrest === 'number')
      r.unrest = clamp(r.unrest + 6 * s, 0, 100);
    if (s > 1.4 && r.pop > 5) r.pop = Math.max(4, r.pop - 1);
    if (r.discovered) {
      log(state, '🗞️ Rumour: ' + EVENT_DEFS[kind].title.toLowerCase() +
        (s >= 0 ? ' has also struck ' : ' has also blessed ') +
        (r.name || 'a neighbouring village') + '.', 'event');
    }
    return r;
  }
  function endActive(state, ev, msg) {
    var i = state.events.active.indexOf(ev);
    if (i >= 0) state.events.active.splice(i, 1);
    if (msg) log(state, msg, 'event');
  }
  function requestEventPrayer(state, kind) {
    if (!SC.prayer || !SC.prayer.requestPrayer) return;
    if (!PRAYER_KINDS[kind]) return; // minors/good news: no prayer
    ensureState(state);
    // Crises may break the prayer cooldown; a queued crisis prayer
    // is never overwritten by a lesser one.
    var crisis = !!CRISIS_KINDS[kind];
    if (!SC.prayer.requestPrayer(state, 'event_' + kind, crisis)) {
      var pending = state.events.pendingPrayer;
      var pendingCrisis = pending &&
        CRISIS_KINDS[pending.replace(/^event_/, '')];
      if (!pending || crisis || !pendingCrisis)
        state.events.pendingPrayer = 'event_' + kind;
    }
  }

  // ---------- individual events ----------
  function evDrought(state) {
    var ev = startActive(state, 'drought', {});
    log(state, '☀️ DROUGHT: the rains fail. Crops wither and forage ' +
      'thins for days — yields are halved.', 'event');
    banner(state, '☀️ Drought — farm and forage yields halved');
    shock(state, 3); rivalRipple(state, 'drought', 1);
    record(state, ev, 'yields halved');
    requestEventPrayer(state, 'drought');
    return ev;
  }
  function evWinter(state) {
    var ev = startActive(state, 'winter', {});
    log(state, '❄️ HARSH WINTER: bitter cold grips the village. People ' +
      'eat more, work slower, and huddle by their hearths.', 'event');
    banner(state, '❄️ Harsh winter — more food eaten, work slows');
    shock(state, 3); rivalRipple(state, 'winter', 1);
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
    shock(state, 4); rivalRipple(state, 'disease', 1);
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
    shock(state, 5);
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
    shock(state, walled ? 3 : 6); rivalRipple(state, 'bandits', 0.7);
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
    var ev = instantEv('harvest');
    log(state, '🌻 GOOD HARVEST: the fields give generously — +' + amt +
      ' food to the stores. The village feasts a little.', 'event');
    banner(state, '🌻 Good harvest — +' + amt + ' food');
    rivalRipple(state, 'harvest', -0.8);
    record(state, ev, '+' + amt + ' food');
    return ev;
  }
  function evTravelers(state) {
    var pop = SC.economy.population(state);
    var housing = SC.economy.housingCap(state);
    var ev = instantEv('travelers');
    var tavern = SC.buildings.has(state, 0, 'tavern');
    // v1.5: travelers join more readily (lower food bar, families
    // of 2-3) — roofs remain the hard gate.
    if (housing - pop >= 1 && state.stock.food > (tavern ? 30 : 40) &&
        pop < CFG.PEOPLE.POP_CAP) {
      var n = 1;
      if (housing - pop >= 2 && state.rng.chance(tavern ? 0.7 : 0.5)) n = 2;
      if (housing - pop >= 3 && state.stock.food > 110 &&
          state.rng.chance(0.15)) n = 3;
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
    var ev = instantEv('discovery');
    log(state, '💎 DISCOVERY: word reaches the village of ' + what +
      ' out in the wilds (' + revealed + ' new tiles mapped). ' +
      'It glows on your minimap.', 'event');
    banner(state, '💎 Discovery: ' + what + ' revealed on the minimap');
    record(state, ev, what + ', ' + revealed + ' tiles');
    return ev;
  }
  // ---------- v1.5 minor events (instant, small real effects) ----------
  function minorDone(state, kind, msg, bannerText, detail) {
    var ev = instantEv(kind);
    log(state, msg, 'event');
    banner(state, bannerText, 'event', 'minor');
    record(state, ev, detail || '');
    return ev;
  }
  function evLostSheep(state) {
    if (state.rng.chance(0.72)) {
      var amt = state.rng.int(10, 18);
      addStock(state, 'food', amt); morale(state, 2);
      return minorDone(state, 'lost_sheep',
        '🐑 A lost sheep is found in the thickets, fat and unharmed — +' +
        amt + ' food for the stores.', '🐑 Lost sheep found — +' + amt + ' food',
        '+' + amt + ' food');
    }
    var lost = Math.min(state.stock.food, state.rng.int(5, 9));
    addStock(state, 'food', -lost); morale(state, -2); shock(state, 0.8);
    return minorDone(state, 'lost_sheep',
      '🐑 A sheep has wandered off and no search finds it — ' + lost +
      ' food lost.', '🐑 A sheep is lost — ' + lost + ' food',
      '-' + lost + ' food');
  }
  function evTravelingBard(state) {
    var cost = Math.min(state.stock.food, 4);
    addStock(state, 'food', -cost);
    morale(state, 5); loyalty(state, 2); faith(state, 1);
    return minorDone(state, 'traveling_bard',
      '🎻 A traveling bard sings of the king\'s village by firelight' +
      (cost ? ' for ' + cost + ' food' : '') +
      ' — spirits lift, and the song is kind.',
      '🎻 A bard sings — spirits lift', 'morale up');
  }
  function evBrokenCart(state) {
    var wood = Math.min(state.stock.wood, state.rng.int(6, 12));
    addStock(state, 'wood', -wood); morale(state, -2); shock(state, 1.2);
    var p = randomAdult(state);
    if (p && state.rng.chance(0.4)) p.health = clamp(p.health - 5, 5, 100);
    return minorDone(state, 'broken_cart',
      '🛒 A cart axle snaps on the track — ' + wood +
      ' wood in repairs' + (p ? ', and ' + p.name + ' is bruised' : '') + '.',
      '🛒 Broken cart — ' + wood + ' wood in repairs', '-' + wood + ' wood');
  }
  function evBeeSwarm(state) {
    var honey = state.rng.int(6, 11);
    addStock(state, 'food', honey); morale(state, -2); shock(state, 1.5);
    var stung = [];
    for (var i = 0; i < 2; i++) {
      var p = randomAdult(state);
      if (p && stung.indexOf(p.name) < 0) {
        p.health = clamp(p.health - 6, 5, 100);
        p.fleeUntil = state.time + 8; stung.push(p.name);
      }
    }
    return minorDone(state, 'bee_swarm',
      '🐝 A bee swarm boils out of a hollow tree' +
      (stung.length ? ' — ' + stung.join(' and ') + ' well stung' : '') +
      ', but the honey is salvaged: +' + honey + ' food.',
      '🐝 Bee swarm — stings, but +' + honey + ' honey',
      '+' + honey + ' food, stings');
  }
  function evStrayDog(state) {
    morale(state, 4); loyalty(state, 1.5);
    state.village.trauma = Math.max(0, state.village.trauma - 3);
    return minorDone(state, 'stray_dog',
      '🐕 A stray dog adopts the village, all ribs and loyalty. ' +
      'Children name it on the spot; the watch feels safer.',
      '🐕 A stray dog adopts the village', 'morale up');
  }
  function evWeddingFeast(state) {
    if (SC.people.tryPairing) SC.people.tryPairing(state);
    var cost = Math.min(state.stock.food, 12);
    addStock(state, 'food', -cost);
    morale(state, 7); loyalty(state, 3);
    if (cost >= 6)
      state.village.feastUntil = Math.max(state.village.feastUntil || 0,
        state.time + CFG.DAY_SECONDS * 0.6);
    return minorDone(state, 'wedding_feast',
      '💐 A wedding feast! ' + (cost ? cost + ' food shared, ' : '') +
      'dancing in the plaza, and every heart a little lighter.',
      '💐 Wedding feast — the village dances', 'feast, morale up');
  }
  function evGoodFishing(state) {
    var dock = hasBuildingType(state, ['dock']);
    var amt = Math.round(state.rng.int(14, 26) * (dock ? 1.5 : 1));
    addStock(state, 'food', amt); morale(state, 2);
    return minorDone(state, 'good_fishing',
      '🎣 The nets come up silver and thrashing' +
      (dock ? ' off the fishing dock' : '') + ' — +' + amt + ' food.',
      '🎣 Good fishing — +' + amt + ' food', '+' + amt + ' food');
  }
  function evMisplacedTools(state) {
    var wood = Math.min(state.stock.wood, state.rng.int(4, 8));
    addStock(state, 'wood', -wood); morale(state, -2); shock(state, 1);
    return minorDone(state, 'misplaced_tools',
      '🔧 Tools go missing from the work yard — ' + wood +
      ' wood spent replacing handles and hafts amid much grumbling.',
      '🔧 Misplaced tools — ' + wood + ' wood to replace',
      '-' + wood + ' wood');
  }
  function evCometStreak(state) {
    faith(state, 2.5); morale(state, 2);
    return minorDone(state, 'comet_streak',
      '☄️ A comet streaks the night sky. The devout call it a ' +
      'blessing; the king watches from the shrine steps.',
      '☄️ A comet streaks overhead', 'faith up');
  }
  function evShinyStone(state) {
    if (state.rng.chance(0.5)) {
      var gold = state.rng.int(2, 4);
      addStock(state, 'gold', gold); morale(state, 2);
      return minorDone(state, 'shiny_stone',
        '✨ A child finds a shiny stone that glitters like gold — ' +
        'because it is. +' + gold + ' gold.',
        '✨ Shiny stone — +' + gold + ' gold', '+' + gold + ' gold');
    }
    var stone = state.rng.int(8, 14);
    addStock(state, 'stone', stone); morale(state, 1);
    return minorDone(state, 'shiny_stone',
      '✨ Fine building stone is found in a gully — +' + stone + ' stone.',
      '✨ Shiny stone — +' + stone + ' stone', '+' + stone + ' stone');
  }
  function evBumperBerries(state) {
    var amt = state.rng.int(12, 22);
    addStock(state, 'food', amt); morale(state, 3);
    return minorDone(state, 'bumper_berries',
      '🫐 The berry thickets hang heavy this season — baskets and ' +
      'stained fingers everywhere. +' + amt + ' food.',
      '🫐 Bumper berries — +' + amt + ' food', '+' + amt + ' food');
  }
  function evWanderingMonk(state) {
    var alms = Math.min(state.stock.food, 5);
    addStock(state, 'food', -alms);
    faith(state, 3); morale(state, 3); loyalty(state, 2);
    var sick = state.peasants.filter(function (p) { return p.sick; })[0];
    if (sick) sick.sickT *= 0.6;
    return minorDone(state, 'wandering_monk',
      '🧘 A wandering monk blesses the shrine and shares herb-lore' +
      (sick ? ' — ' + sick.name + ' rests easier' : '') +
      (alms ? ', for ' + alms + ' food in alms' : '') + '.',
      '🧘 A wandering monk blesses the village', 'faith up');
  }

  // ---------- v1.5 major events ----------
  function evWolfPack(state) {
    var towers = state.buildings.filter(function (b) {
      return b.type === 'watchtower' && b.done;
    }).length;
    var loss = Math.round(state.rng.int(8, 16) * (towers ? 0.55 : 1));
    loss = Math.min(state.stock.food, loss);
    addStock(state, 'food', -loss);
    morale(state, -5); shock(state, 6);
    state.peasants.forEach(function (p) { p.fleeUntil = state.time + 9; });
    if (SC.walls) SC.walls.noteThreat(state, 0);
    var ev = startActive(state, 'wolf_pack', { loss: loss });
    log(state, '🐺 WOLF PACK: wolves take ' + loss + ' food in livestock ' +
      'and circle the village by night' +
      (towers ? ' — the watchtower keeps them at bowshot.' :
                ' — no watchtower warns the herders.'), 'event');
    banner(state, '🐺 Wolf pack circling — ' + loss + ' food in livestock lost');
    rivalRipple(state, 'wolf_pack', 0.7);
    record(state, ev, '-' + loss + ' food');
    requestEventPrayer(state, 'wolf_pack');
    return ev;
  }
  function floodDamage(state, scale, kind) {
    var foodLoss = Math.floor(state.stock.food * 0.08 * scale);
    addStock(state, 'food', -foodLoss);
    var cands = state.buildings.filter(function (b) {
      return b.done && b.type !== 'shrine' && b.type !== 'townhall';
    });
    var hit = [];
    var n = Math.min(cands.length, scale > 1.4 ? 3 : 2);
    for (var i = 0; i < n && cands.length; i++) {
      var b = cands.splice(state.rng.int(0, cands.length - 1), 1)[0];
      damageBuilding(state, b, Math.round(16 * scale));
      hit.push(b.name.toLowerCase());
    }
    return { foodLoss: foodLoss, hit: hit };
  }
  function evFlood(state) {
    var d = floodDamage(state, 1, 'flood');
    morale(state, -5); shock(state, 6);
    var ev = startActive(state, 'flood', d);
    log(state, '🌊 FLOOD: the river bursts its banks — ' + d.foodLoss +
      ' food spoiled in store' +
      (d.hit.length ? ', and the ' + d.hit.join(' and ') + ' water-damaged' : '') +
      '. Fields stand drowned; yields suffer.', 'event');
    banner(state, '🌊 Flood — stores spoiled, fields drowned');
    rivalRipple(state, 'flood', 1);
    record(state, ev, '-' + d.foodLoss + ' food');
    requestEventPrayer(state, 'flood');
    return ev;
  }
  function evMarketFair(state) {
    var market = SC.buildings.has(state, 0, 'market');
    var gold = Math.round(state.rng.int(4, 9) * (market ? 1.6 : 1));
    var food = state.rng.int(10, 22);
    addStock(state, 'gold', gold); addStock(state, 'food', food);
    morale(state, 6); loyalty(state, 2);
    var ev = startActive(state, 'market_fair', { gold: gold, food: food });
    log(state, '🎪 MARKET FAIR: stalls, ribbons and haggling — +' + gold +
      ' gold in dues and +' + food + ' food traded in' +
      (market ? ', the market square thronged.' : '.'), 'event');
    banner(state, '🎪 Market fair — +' + gold + ' gold, +' + food + ' food');
    rivalRipple(state, 'market_fair', -0.6);
    record(state, ev, '+' + gold + ' gold');
    requestEventPrayer(state, 'market_fair');
    return ev;
  }
  function evPilgrims(state) {
    var alms = Math.min(state.stock.food, state.rng.int(8, 14));
    addStock(state, 'food', -alms);
    faith(state, 4); morale(state, 4); loyalty(state, 3);
    var joined = null;
    var pop = SC.economy.population(state);
    if (SC.economy.housingCap(state) - pop >= 1 &&
        state.stock.food > 45 && pop < CFG.PEOPLE.POP_CAP &&
        state.rng.chance(0.4))
      joined = SC.people.addTraveler(state).name;
    var ev = instantEv('pilgrims');
    log(state, '🕯️ PILGRIMS arrive at the shrine with candles and songs' +
      (alms ? ', fed for ' + alms + ' food' : '') +
      (joined ? ' — and ' + joined + ' stays to make a home here.' : '.'), 'event');
    banner(state, '🕯️ Pilgrims at the shrine' +
      (joined ? ' — ' + joined + ' joins the village' : ''));
    record(state, ev, joined ? joined + ' joined' : 'blessing');
    requestEventPrayer(state, 'pilgrims');
    return ev;
  }
  function evFamilyFeud(state) {
    var a = randomAdult(state), b = randomAdult(state);
    var names = [];
    [a, b].forEach(function (p) {
      if (p && names.indexOf(p.name) < 0) {
        names.push(p.name);
        p.happiness = clamp(p.happiness - 10, 0, 100);
      }
    });
    morale(state, -6); loyalty(state, -3); shock(state, 7);
    var ev = startActive(state, 'family_feud', { names: names });
    log(state, '😤 FAMILY FEUD: ' + (names.join(' and ') || 'Two families') +
      ' are at each other\'s throats over land and old insults. ' +
      'The whole village takes sides.', 'event');
    banner(state, '😤 Family feud — the village takes sides');
    record(state, ev, names.join(' vs '));
    requestEventPrayer(state, 'family_feud');
    return ev;
  }
  function evTaxCollector(state) {
    var demandGold = state.rng.int(5, 9);
    var demandFood = state.rng.int(28, 44);
    morale(state, -4); shock(state, 5);
    var ev = startActive(state, 'tax_collector',
      { demandGold: demandGold, demandFood: demandFood, settled: false });
    log(state, '🧾 TAX COLLECTOR: a rider with a seal and a ledger ' +
      'demands ' + demandGold + ' gold or ' + demandFood +
      ' food in royal tax. He will wait — but not forever.', 'event');
    banner(state, '🧾 Tax collector demands ' + demandGold + ' gold or ' +
      demandFood + ' food');
    record(state, ev, 'demands ' + demandGold + 'g/' + demandFood + 'f');
    requestEventPrayer(state, 'tax_collector');
    return ev;
  }
  function evMineCavein(state) {
    // Scheduled only when a mine/quarry stands (see pickKind); forced
    // without one, an old digging collapses instead — never a crash.
    var targets = state.buildings.filter(function (b) {
      return b.done && (b.type === 'mine' || b.type === 'quarry');
    });
    var b = targets.length ? state.rng.pick(targets) : null;
    if (b) damageBuilding(state, b, 45);
    var stoneLoss = Math.min(state.stock.stone, state.rng.int(6, 14));
    addStock(state, 'stone', -stoneLoss);
    var hurt = randomAdult(state);
    if (hurt) hurt.health = clamp(hurt.health - 24, 5, 100);
    morale(state, -6); shock(state, 7);
    var ev = instantEv('mine_cavein');
    ev.data = { buildingId: b ? b.id : null, buildingType: b ? b.type : null,
                hurtName: hurt ? hurt.name : null };
    log(state, '⛏️ CAVE-IN: ' + (b
      ? 'the ' + b.name.toLowerCase() + ' collapses in a roar of dust'
      : 'an old digging collapses in a roar of dust') +
      (hurt ? ' — ' + hurt.name + ' is dragged out injured' : '') +
      '. ' + stoneLoss + ' stone buried.', 'event');
    banner(state, '⛏️ Cave-in' + (b ? ' at the ' + b.name.toLowerCase() : '') +
      (hurt ? ' — ' + hurt.name + ' injured' : ''));
    rivalRipple(state, 'mine_cavein', 0.6);
    record(state, ev, (b ? b.type : 'old digging') + ' collapsed');
    requestEventPrayer(state, 'mine_cavein');
    return ev;
  }

  // ---------- v1.5 mega events (rare, one active at a time) ----------
  function infectMany(state, n) {
    var pool = state.peasants.filter(function (p) { return !p.sick; });
    var names = [];
    for (var i = 0; i < n && pool.length; i++) {
      var p = pool.splice(state.rng.int(0, pool.length - 1), 1)[0];
      if (infect(state, p, true)) {
        p.sickT *= 1.35; names.push(p.name);
      }
    }
    return names;
  }
  function evGreatPlague(state) {
    var names = infectMany(state, state.rng.int(3, 5));
    morale(state, -10); loyalty(state, -3); shock(state, 13);
    var ev = startActive(state, 'great_plague',
      { quarantine: false, spreadT: 14 });
    log(state, '☠️ THE GREAT PLAGUE: a black sickness sweeps the ' +
      'village — ' + (names.join(', ') || 'many') +
      ' taken ill at once. Bells toll; doors stay shut.', 'event');
    banner(state, '☠️ THE GREAT PLAGUE — ' + names.length + ' taken ill',
      'event', 'mega');
    rivalRipple(state, 'great_plague', 1.8);
    record(state, ev, names.join(', ') + ' ill');
    requestEventPrayer(state, 'great_plague');
    return ev;
  }
  function evGreatFlood(state) {
    var d = floodDamage(state, 1.9, 'great_flood');
    morale(state, -9); shock(state, 12);
    var ev = startActive(state, 'great_flood', d);
    log(state, '🌊 THE GREAT FLOOD: the river takes the low fields ' +
      'whole — ' + d.foodLoss + ' food ruined' +
      (d.hit.length ? ', the ' + d.hit.join(', ') + ' battered' : '') +
      '. Boats where carts should be.', 'event');
    banner(state, '🌊 THE GREAT FLOOD — fields and stores drowned',
      'event', 'mega');
    rivalRipple(state, 'great_flood', 1.7);
    record(state, ev, '-' + d.foodLoss + ' food');
    requestEventPrayer(state, 'great_flood');
    return ev;
  }
  function evEarthquake(state) {
    var cands = state.buildings.filter(function (b) {
      return b.done && b.type !== 'shrine';
    });
    var hit = [];
    var n = Math.min(cands.length, state.rng.int(2, 4));
    for (var i = 0; i < n && cands.length; i++) {
      var b = cands.splice(state.rng.int(0, cands.length - 1), 1)[0];
      damageBuilding(state, b, state.rng.int(20, 40));
      hit.push(b.name.toLowerCase());
    }
    var rubble = state.rng.int(8, 16);
    addStock(state, 'stone', rubble);
    morale(state, -8); shock(state, 13);
    state.peasants.forEach(function (p) { p.fleeUntil = state.time + 12; });
    var ev = startActive(state, 'earthquake', { hit: hit });
    log(state, '🫨 EARTHQUAKE: the ground rolls like a sea — the ' +
      (hit.join(', ') || 'village') + ' cracked and leaning. ' +
      'Aftershocks rumble; +' + rubble + ' stone in rubble.', 'event');
    banner(state, '🫨 EARTHQUAKE — buildings cracked across the village',
      'event', 'mega');
    rivalRipple(state, 'earthquake', 1.6);
    record(state, ev, hit.join(', ') + ' damaged');
    requestEventPrayer(state, 'earthquake');
    return ev;
  }
  function evCometOmen(state) {
    faith(state, hasKing(state, 'pious') ? 6 : 3);
    morale(state, -3); loyalty(state, -3); shock(state, 6);
    var ev = startActive(state, 'comet_omen', {});
    log(state, '☄️ COMET OMEN: a great comet hangs over the shrine ' +
      'night after night. Prophets and doom-sayers multiply; ' +
      'everyone watches the king for a sign.', 'event');
    banner(state, '☄️ A comet omen hangs over the village', 'event', 'mega');
    rivalRipple(state, 'comet_omen', 0.8);
    record(state, ev, 'omen in the sky');
    requestEventPrayer(state, 'comet_omen');
    return ev;
  }
  function evWarlordHorde(state) {
    var towers = state.buildings.filter(function (b) {
      return b.type === 'watchtower' && b.done;
    }).length;
    var militiaN = state.peasants.filter(function (q) { return q.militia; }).length;
    var defence = towers * 0.16 + Math.min(0.2, militiaN * 0.04) +
                  (hasKing(state, 'warlike') ? 0.12 : 0);
    var frac = clamp(state.rng.range(0.24, 0.38) - defence, 0.08, 0.4);
    var walled = SC.walls && SC.walls.isIntact(state, 0);
    if (walled) frac *= SC.walls.info(state, 0).tier >= 2 ? 0.3 : 0.5;
    var stolenFood = Math.floor(state.stock.food * frac);
    var stolenWood = Math.floor(state.stock.wood * frac * 0.6);
    var stolenGold = Math.floor((state.stock.gold || 0) * frac);
    addStock(state, 'food', -stolenFood);
    addStock(state, 'wood', -stolenWood);
    addStock(state, 'gold', -stolenGold);
    morale(state, -10); loyalty(state, -4); shock(state, 15);
    state.peasants.forEach(function (p) { p.fleeUntil = state.time + 14; });
    if (SC.walls) SC.walls.noteThreat(state, 0);
    var ev = startActive(state, 'warlord_horde',
      { stolenFood: stolenFood, stolenWood: stolenWood,
        stolenGold: stolenGold });
    log(state, '⚔️ WARLORD HORDE: a warlord\'s host descends ' +
      (walled ? 'on the walls and is held at the gates, snatching ' :
                'on the village, seizing ') +
      stolenFood + ' food, ' + stolenWood + ' wood' +
      (stolenGold ? ' and ' + stolenGold + ' gold' : '') +
      '. They camp in sight, demanding tribute.', 'event');
    banner(state, '⚔️ WARLORD HORDE — ' + stolenFood + ' food seized',
      'event', 'mega');
    rivalRipple(state, 'warlord_horde', 1.5);
    record(state, ev, 'seized ' + stolenFood + ' food');
    requestEventPrayer(state, 'warlord_horde');
    return ev;
  }
  function evRoyalEnvoy(state) {
    var gold = state.rng.int(10, 18);
    var food = state.rng.int(24, 40);
    addStock(state, 'gold', gold); addStock(state, 'food', food);
    morale(state, 8); loyalty(state, 5); faith(state, 2);
    // The envoy's road ran past a neighbour too — relations warm.
    var rivals = (state.rivals || []).filter(function (r) { return r; });
    if (rivals.length && state.diplomacy && state.diplomacy.relations &&
        state.diplomacy.relations[0]) {
      var idx = state.rng.pick(rivals).index;
      if (idx && state.diplomacy.relations[0][idx] !== undefined) {
        var rel = clamp(state.diplomacy.relations[0][idx] + 6, -100, 100);
        state.diplomacy.relations[0][idx] = rel;
        if (state.diplomacy.relations[idx])
          state.diplomacy.relations[idx][0] = rel;
      }
    }
    var ev = startActive(state, 'royal_envoy', { gold: gold, food: food });
    log(state, '👑 ROYAL ENVOY: banners, trumpets, and a sealed gift — +' +
      gold + ' gold and +' + food + ' food, with the crown\'s regards ' +
      'for a rising village.', 'event');
    banner(state, '👑 Royal envoy — +' + gold + ' gold, +' + food + ' food',
      'event', 'mega');
    record(state, ev, '+' + gold + ' gold');
    requestEventPrayer(state, 'royal_envoy');
    return ev;
  }
  function evGoldenAge(state) {
    morale(state, 10); loyalty(state, 5); faith(state, 2);
    state.village.eventShock = Math.max(0,
      (state.village.eventShock || 0) - 6);
    var ev = startActive(state, 'golden_age', {});
    log(state, '🌅 GOLDEN AGE: full fields, full cradles, full hearts. ' +
      'Work flies, children multiply, and the village glows.', 'event');
    banner(state, '🌅 GOLDEN AGE — the village flourishes', 'event', 'mega');
    rivalRipple(state, 'golden_age', -1);
    record(state, ev, 'golden days');
    requestEventPrayer(state, 'golden_age');
    return ev;
  }
  function evLongWinter(state) {
    morale(state, -7); shock(state, 9);
    var ev = startActive(state, 'long_winter', {});
    log(state, '🥶 THE LONG WINTER: snow on snow, and no thaw in ' +
      'sight. Stores shrink fast; work crawls; hearths are life.', 'event');
    banner(state, '🥶 THE LONG WINTER — stores shrink, work crawls',
      'event', 'mega');
    rivalRipple(state, 'long_winter', 1.6);
    record(state, ev, 'deep cold');
    requestEventPrayer(state, 'long_winter');
    return ev;
  }

  var STARTERS = { drought: evDrought, winter: evWinter, disease: evDisease,
                   fire: evFire, bandits: evBandits, harvest: evHarvest,
                   travelers: evTravelers, discovery: evDiscovery,
                   lost_sheep: evLostSheep, traveling_bard: evTravelingBard,
                   broken_cart: evBrokenCart, bee_swarm: evBeeSwarm,
                   stray_dog: evStrayDog, wedding_feast: evWeddingFeast,
                   good_fishing: evGoodFishing,
                   misplaced_tools: evMisplacedTools,
                   comet_streak: evCometStreak, shiny_stone: evShinyStone,
                   bumper_berries: evBumperBerries,
                   wandering_monk: evWanderingMonk,
                   wolf_pack: evWolfPack, flood: evFlood,
                   market_fair: evMarketFair, pilgrims: evPilgrims,
                   family_feud: evFamilyFeud,
                   tax_collector: evTaxCollector, mine_cavein: evMineCavein,
                   great_plague: evGreatPlague, great_flood: evGreatFlood,
                   earthquake: evEarthquake, comet_omen: evCometOmen,
                   warlord_horde: evWarlordHorde, royal_envoy: evRoyalEnvoy,
                   golden_age: evGoldenAge, long_winter: evLongWinter };
  var KIND_ALIASES = { good_harvest: 'harvest' };
  function forceEvent(state, kind) {
    ensureState(state);
    kind = KIND_ALIASES[kind] || kind;
    if (!STARTERS[kind]) return null;
    var ev = STARTERS[kind](state);
    refreshMods(state);
    return ev;
  }

  // ---------- scheduling ----------
  // Weighted pick within one tier. Context gates keep events honest:
  // no cave-in without a mine/quarry, no second copy of an active
  // event, seasons bend drought/winter, hunger bends the kind ones.
  function pickKind(state, tier) {
    tier = tier || 'major';
    ensureState(state);
    var season = SC.people.seasonOf(state);
    var pop = SC.economy.population(state);
    var weights = {};
    if (tier === 'minor') {
      weights = {
        lost_sheep: 10, traveling_bard: 9, broken_cart: 8, bee_swarm: 8,
        stray_dog: 8, wedding_feast: pop >= 8 ? 9 : 4,
        good_fishing: 10, misplaced_tools: 8,
        comet_streak: 6, shiny_stone: 8, bumper_berries: 10,
        wandering_monk: 8
      };
      if (state.events.lastMinorKind)
        weights[state.events.lastMinorKind] *= 0.2;
    } else if (tier === 'mega') {
      weights = {
        great_plague: pop >= 9 ? 13 : 6,
        great_flood: hasActive(state, 'flood') ? 3 : 11,
        earthquake: 11, comet_omen: 12,
        warlord_horde: state.stock.food > 90 ? 13 : 8,
        royal_envoy: 12,
        golden_age: state.village.avgHappiness > 55 ? 13 : 7,
        long_winter: season === 'Winter' || season === 'Autumn' ? 15 : 6
      };
      if (state.events.lastMegaKind)
        weights[state.events.lastMegaKind] *= 0.15;
    } else {
      var dry = hasActive(state, 'drought') ||
                hasActive(state, 'long_winter');
      weights = {
        harvest: dry ? 0 : 15,
        travelers: 14, discovery: 11,
        drought: dry ? 0 : (season === 'Summer' ? 15 : 9),
        winter: hasActive(state, 'winter') ||
                hasActive(state, 'long_winter') ? 0
              : season === 'Winter' ? 20 : season === 'Autumn' ? 10 : 3,
        disease: hasActive(state, 'disease') ||
                 hasActive(state, 'great_plague') ? 0 : (pop >= 8 ? 12 : 8),
        fire: hasActive(state, 'fire') ? 0 : 7,
        bandits: hasActive(state, 'bandits') ||
                 hasActive(state, 'warlord_horde') ? 0
               : (state.stock.food > 70 ? 12 : 7),
        wolf_pack: hasActive(state, 'wolf_pack') ? 0 : 10,
        flood: hasActive(state, 'flood') ||
               hasActive(state, 'great_flood') ? 0 : 9,
        market_fair: hasActive(state, 'market_fair') ? 0 : 11,
        pilgrims: 10,
        family_feud: hasActive(state, 'family_feud') ? 0 : 9,
        tax_collector: hasActive(state, 'tax_collector') ? 0
                     : (state.stock.gold > 4 || state.stock.food > 110 ? 9 : 5),
        // Only where miners actually dig (parent adds mine/quarry).
        mine_cavein: hasBuildingType(state, ['mine', 'quarry']) ? 11 : 0
      };
      if (state.events.lastMajorKind && weights[state.events.lastMajorKind])
        weights[state.events.lastMajorKind] *= 0.25;
    }
    var kinds = catalogue[tier];
    var total = 0;
    kinds.forEach(function (k) { total += weights[k] || 0; });
    if (total <= 0) return kinds[0];
    var roll = state.rng.next() * total;
    for (var i = 0; i < kinds.length; i++) {
      roll -= weights[kinds[i]] || 0;
      if (roll <= 0) return kinds[i];
    }
    return kinds[kinds.length - 1];
  }
  function scheduleNext(state, tier) {
    ensureState(state);
    var evs = state.events, D = CFG.DAY_SECONDS;
    if (tier === 'minor') {
      evs.nextMinorAt = state.time + D * state.rng.range(0.7, 1.2);
    } else if (tier === 'mega') {
      evs.nextMegaAt = state.time + D * state.rng.range(12, 20);
    } else {
      var lo = Math.max(1.9, CFG.EVENTS.MIN_GAP_DAYS || 1.9);
      var hi = Math.max(2.9, CFG.EVENTS.MAX_GAP_DAYS || 2.9);
      evs.nextMajorAt = state.time + D * state.rng.range(lo, hi);
      evs.nextAt = evs.nextMajorAt; // compat alias
    }
  }
  function activeCount(state, tier) {
    if (!state.events) return 0;
    return state.events.active.filter(function (e) {
      return (e.tier || tierOf(e.kind)) === tier;
    }).length;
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
        { leaning: 'growth', decree: 'build_house', metric: 'housing', effect: 'build_roofs',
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
        { leaning: 'growth', decree: 'stockpile_food', metric: 'food', effect: 'feed_sick',
          label: 'Feed the sick well — full stores are the best physic.' },
        { leaning: 'war', decree: 'fortify', metric: 'safety', effect: 'expel_sick',
          label: 'Drive the sick beyond the palisade. Cruel, but the village lives.' }
      ];
      case 'event_drought': return [
        { leaning: 'mercy', decree: 'stockpile_food', metric: 'food', effect: 'ration',
          label: 'Ration wisely and forage far — stretch every loaf.' },
        { leaning: 'exploration', decree: 'scout', metric: 'explored', effect: 'scout_water',
          label: 'Scout for water and green land beyond the dry hills.' },
        { leaning: 'growth', decree: 'build_farm', metric: 'buildings', effect: 'dig_fields',
          label: 'Dig in — more fields, so the next drought bites less.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Pray for rain, and let them see you pray.' }
      ];
      case 'event_fire': return [
        { leaning: 'growth', decree: 'build_house', metric: 'housing', effect: 'rebuild_quake',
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
        { leaning: 'wealth', decree: 'stockpile_wood', metric: 'wood', effect: 'winter_wood',
          label: 'Firewood is life — fill the woodpile before the deep cold.' },
        { leaning: 'growth', decree: 'build_house', metric: 'housing', effect: 'winter_shelter',
          label: 'More roofs, thicker walls — no one sleeps in the snow.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Keep the shrine fire lit. Hope is also warmth.' }
      ];
      case 'event_harvest': return [
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'feast',
          label: 'Feast on the plenty — let them taste what their hands grew.' },
        { leaning: 'wealth', decree: 'stockpile_food', metric: 'food', effect: 'store_harvest',
          label: 'Store it deep — plenty today is survival tomorrow.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Give thanks at the shrine for the generous earth.' }
      ];
      case 'event_travelers': return [
        { leaning: 'mercy', decree: 'rest', metric: 'pop', effect: 'welcome_travelers',
          label: 'Welcome them warmly — new hands, new families, new hope.' },
        { leaning: 'wealth', decree: 'stockpile_wood', metric: 'gold', effect: 'traveler_trade',
          label: 'Trade hard but fair — their road-wealth for your timber.' },
        { leaning: 'defence', decree: 'fortify', metric: 'safety', effect: 'watch_travelers',
          label: 'Watch them closely — not every traveler comes in peace.' }
      ];
      case 'event_discovery': return [
        { leaning: 'exploration', decree: 'scout', metric: 'explored', effect: 'survey_discovery',
          label: 'Survey it at once — know exactly what the wilds offer.' },
        { leaning: 'wealth', decree: 'mine_gold', metric: 'gold', effect: 'claim_discovery',
          label: 'Claim it for the village — wealth guarded is wealth kept.' },
        { leaning: 'growth', decree: 'build_house', metric: 'housing', effect: 'comfort',
          label: 'Grow toward it — roofs first, then riches.' }
      ];
      case 'event_wolf_pack': return [
        { leaning: 'war', decree: 'raise_militia', metric: 'safety', effect: 'hunt_wolves',
          label: 'Hunt the pack — spears and torches until the howling stops.' },
        { leaning: 'defence', decree: 'fortify', metric: 'safety', effect: 'wolf_watch',
          label: 'Pen the herds and post watches — deny them easy prey.' },
        { leaning: 'wealth', decree: 'stockpile_food', metric: 'food', effect: 'bait_wolves',
          label: 'Bait them far from the village with offal and old meat (12 food).' },
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'comfort',
          label: 'Comfort the herders first — people before livestock.' }
      ];
      case 'event_flood': case 'event_great_flood': return [
        { leaning: 'defence', decree: 'stockpile_stone', metric: 'safety', effect: 'sandbag',
          label: 'Sandbag and shore up — hold the water back with stone and sweat.' },
        { leaning: 'mercy', decree: 'stockpile_food', metric: 'food', effect: 'ration',
          label: 'Ration what stayed dry — stretch every unspoiled loaf.' },
        { leaning: 'growth', decree: 'build_house', metric: 'buildings', effect: 'rebuild_flood',
          label: 'Rebuild higher and stronger — the river has taught its lesson.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Pray for the waters to fall, and be seen praying.' }
      ];
      case 'event_market_fair': return [
        { leaning: 'wealth', decree: 'build_market', metric: 'gold', effect: 'fair_tolls',
          label: 'Tax the stalls — a fair is a river of coin; dip your cup.' },
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'fair_feast',
          label: 'Let the fair feast freely — joy is also a kind of wealth.' },
        { leaning: 'exploration', decree: 'scout', metric: 'explored', effect: 'fair_news',
          label: 'Buy news with ale — traders know every road and rumour.' },
        { leaning: 'growth', decree: 'build_house', metric: 'pop', effect: 'welcome_travelers',
          label: 'Invite fair-goers to stay — roofs for new families.' }
      ];
      case 'event_pilgrims': return [
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Pray with them — let the shrine shine for all who seek it.' },
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'pilgrim_feast',
          label: 'Feed them at your table — pilgrims carry your name far.' },
        { leaning: 'wealth', decree: 'stockpile_food', metric: 'gold', effect: 'pilgrim_tolls',
          label: 'Charge for lodging and candles — faith, fairly priced.' },
        { leaning: 'growth', decree: 'build_house', metric: 'pop', effect: 'welcome_travelers',
          label: 'Offer roofs to those who would stay — grow the flock.' }
      ];
      case 'event_family_feud': return [
        { leaning: 'mercy', decree: 'rest', metric: 'unrest', effect: 'mediate_feud',
          label: 'Mediate in person — bread, listening, and a king\'s judgement.' },
        { leaning: 'war', decree: 'fortify', metric: 'unrest', effect: 'feud_crackdown',
          label: 'Crack down on both houses — obedience before old insults.' },
        { leaning: 'wealth', decree: 'stockpile_food', metric: 'unrest', effect: 'feud_compensation',
          label: 'Compensate the wronged from the stores (18 food) — buy the peace.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Bring both families to the shrine — let the god shame them gentle.' }
      ];
      case 'event_tax_collector': return [
        { leaning: 'wealth', decree: 'mine_gold', metric: 'gold', effect: 'pay_tax',
          label: 'Pay the tax in full — the crown\'s seal is not argued with.' },
        { leaning: 'war', decree: 'raise_militia', metric: 'safety', effect: 'refuse_tax',
          label: 'Refuse, spears in hand — this village pays no distant ledger.' },
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'negotiate_tax',
          label: 'Feast him and negotiate — half now, goodwill for the rest.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'appeal_tax',
          label: 'Appeal to heaven and the shrine\'s sanctity — delay him with prayer.' }
      ];
      case 'event_mine_cavein': return [
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'rescue_miners',
          label: 'Dig for the injured first — every hand, every hour.' },
        { leaning: 'defence', decree: 'stockpile_stone', metric: 'stone', effect: 'shore_mine',
          label: 'Shore up the timbers — make it safe before another soul descends.' },
        { leaning: 'wealth', decree: 'stockpile_wood', metric: 'wood', effect: 'abandon_mine',
          label: 'Seal it and walk away — no seam is worth a life.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Pray for the trapped and the diggers alike.' }
      ];
      case 'event_great_plague': return [
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'quarantine',
          label: 'Quarantine hard and tend the sick apart — starve the plague of hosts.' },
        { leaning: 'growth', decree: 'stockpile_food', metric: 'food', effect: 'feed_sick',
          label: 'Feed the sick well — full stores are the best physic.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Pray without ceasing — let faith carry what medicine cannot.' },
        { leaning: 'war', decree: 'fortify', metric: 'safety', effect: 'expel_sick',
          label: 'Drive the sick beyond the palisade. Cruel, but the village lives.' }
      ];
      case 'event_earthquake': return [
        { leaning: 'growth', decree: 'build_house', metric: 'buildings', effect: 'rebuild_quake',
          label: 'Rebuild at once — cracked walls mended before fear sets in.' },
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'comfort',
          label: 'Comfort the frightened — the ground itself betrayed them.' },
        { leaning: 'defence', decree: 'stockpile_stone', metric: 'stone', effect: 'quake_watch',
          label: 'Stone, props and watches — ready for the next tremor.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Give thanks at the shrine that the roofs held.' }
      ];
      case 'event_comet_omen': return [
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'interpret_omen',
          label: 'Interpret the omen as blessing — and say so from the shrine steps.' },
        { leaning: 'mercy', decree: 'rest', metric: 'unrest', effect: 'comfort',
          label: 'Calm the fearful — bread and reassurance against the sky.' },
        { leaning: 'war', decree: 'raise_militia', metric: 'safety', effect: 'omen_muster',
          label: 'Muster the militia — if doom comes, it finds spears ready.' },
        { leaning: 'wealth', decree: 'stockpile_food', metric: 'food', effect: 'omen_stockpile',
          label: 'Fill the stores against whatever the omen promises.' }
      ];
      case 'event_warlord_horde': return [
        { leaning: 'war', decree: 'raise_militia', metric: 'safety', effect: 'fight_horde',
          label: 'Fight the horde — every spear, every wall, no tribute.' },
        { leaning: 'wealth', decree: 'mine_gold', metric: 'gold', effect: 'pay_horde',
          label: 'Pay the warlord\'s tribute — gold is cheaper than graves.' },
        { leaning: 'defence', decree: 'stockpile_stone', metric: 'safety', effect: 'hide_stores',
          label: 'Hide the stores and man the walls — deny them a second seizure.' },
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'comfort',
          label: 'Comfort your people first — a king seen is a king believed.' }
      ];
      case 'event_royal_envoy': return [
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'host_envoy',
          label: 'Host him royally — a feast the envoy will report with wonder.' },
        { leaning: 'wealth', decree: 'stockpile_wood', metric: 'gold', effect: 'envoy_trade',
          label: 'Trade with the envoy\'s train — timber for crown gold.' },
        { leaning: 'war', decree: 'raise_militia', metric: 'safety', effect: 'envoy_strength',
          label: 'Show your spears — let the crown see a village that can hold.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Bring him to the shrine — let him carry word of your god.' }
      ];
      case 'event_golden_age': return [
        { leaning: 'mercy', decree: 'rest', metric: 'happiness', effect: 'feast',
          label: 'Celebrate the golden days — feasts they will tell grandchildren of.' },
        { leaning: 'growth', decree: 'build_house', metric: 'housing', effect: 'golden_build',
          label: 'Build while fortune smiles — roofs for the coming cradles.' },
        { leaning: 'wealth', decree: 'stockpile_food', metric: 'food', effect: 'store_harvest',
          label: 'Bank the plenty — golden ages are for preparing lean ones.' },
        { leaning: 'devotion', decree: 'shrine', metric: 'faith', effect: 'blessing',
          label: 'Thank the god loudly — gratitude keeps fortune sweet.' }
      ];
      case 'event_long_winter': return [
        { leaning: 'mercy', decree: 'stockpile_food', metric: 'food', effect: 'ration',
          label: 'Ration hard and early — the Long Winter outlasts pride.' },
        { leaning: 'wealth', decree: 'stockpile_wood', metric: 'wood', effect: 'winter_wood',
          label: 'Firewood is life — every axe to the treeline.' },
        { leaning: 'growth', decree: 'build_house', metric: 'housing', effect: 'winter_shelter',
          label: 'Thicker walls, shared hearths — no one sleeps in the snow.' },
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
        v.eventShock = Math.max(0, (v.eventShock || 0) - 5 * scale);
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
        v.eventShock = Math.max(0, (v.eventShock || 0) - 3 * scale);
        return 'Prayer steadies the village; the devout take heart.';
      }
      case 'comfort': {
        v.morale = clamp(v.morale + 9 * scale, -25, 25);
        v.loyaltyMod += 5 * scale;
        v.unrest = clamp(v.unrest - 9 * scale, 0, 100);
        v.trauma = Math.max(0, v.trauma - 8 * scale);
        v.eventShock = Math.max(0, (v.eventShock || 0) - 4 * scale);
        return 'The frightened are comforted; fear loosens its grip.';
      }
      case 'ration': {
        var ev = activeOf(state, 'drought') || activeOf(state, 'winter') ||
                 activeOf(state, 'long_winter') || activeOf(state, 'flood') ||
                 activeOf(state, 'great_flood');
        if (ev) ev.data.ration = true;
        state.rationUntil = state.time + CFG.DAY_SECONDS *
          (activeOf(state, 'long_winter') ? (full ? 4 : 2) : (full ? 2.2 : 1.1));
        v.morale = clamp(v.morale - 3 * scale, -25, 25);
        return 'Rations are set — stores will stretch further.';
      }
      case 'quarantine': {
        var dis = activeOf(state, 'disease') ||
                  activeOf(state, 'great_plague');
        if (dis) { dis.data.quarantine = true;
                   dis.endsAt -= CFG.DAY_SECONDS *
                     (dis.kind === 'great_plague' ? 1.4 : 0.8) * scale; }
        state.peasants.forEach(function (p) {
          if (p.sick) p.sickT *= full ? 0.72 : 0.86;
        });
        v.morale = clamp(v.morale + 4 * scale, -25, 25);
        return 'The sick are tended apart; the sickness weakens.';
      }
      case 'expel_sick': {
        var dis2 = activeOf(state, 'disease') ||
                   activeOf(state, 'great_plague');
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
        var ban3 = activeOf(state, 'bandits') ||
                   activeOf(state, 'warlord_horde');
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
      case 'store_harvest': {
        v.morale = clamp(v.morale + 3 * scale, -25, 25);
        v.loyaltyMod += 2 * scale;
        return 'The plenty is stored deep — the village feels secure.';
      }
      case 'welcome_travelers': {
        var popW = SC.economy.population(state);
        if (SC.economy.housingCap(state) - popW >= 1 &&
            popW < CFG.PEOPLE.POP_CAP && state.stock.food > 35 &&
            state.rng.chance(full ? 0.65 : 0.4)) {
          var joinedW = SC.people.addTraveler(state);
          v.morale = clamp(v.morale + 4 * scale, -25, 25);
          return joinedW.name + ' settles in the village — a new family begins.';
        }
        v.morale = clamp(v.morale + 4 * scale, -25, 25);
        v.loyaltyMod += 2 * scale;
        return 'Guests are welcomed warmly, though no roof is spare to keep them.';
      }
      case 'traveler_trade': {
        var woodT = Math.min(state.stock.wood, Math.round(20 * scale) || 10);
        var goldT = Math.max(1, Math.round(woodT / 6));
        addStock(state, 'wood', -woodT); addStock(state, 'gold', goldT);
        return 'Fair trade: ' + woodT + ' wood for ' + goldT + ' gold.';
      }
      case 'watch_travelers': {
        v.trauma = Math.max(0, v.trauma - 5 * scale);
        v.eventShock = Math.max(0, (v.eventShock || 0) - 2 * scale);
        return 'Watches are posted; the village sleeps easier.';
      }
      case 'survey_discovery': {
        faith(state, 1 * scale);
        v.morale = clamp(v.morale + 3 * scale, -25, 25);
        return 'Scouts survey the find — its riches are now known and marked.';
      }
      case 'claim_discovery': {
        addStock(state, 'gold', Math.round(3 * scale) || 2);
        v.loyaltyMod -= 1 * scale;
        return 'The find is claimed for the village stores.';
      }
      case 'hunt_wolves': {
        var towersW = state.buildings.filter(function (b) {
          return b.type === 'watchtower' && b.done;
        }).length;
        var militiaW = state.peasants.filter(function (q) { return q.militia; }).length;
        var chanceW = 0.45 + towersW * 0.15 + Math.min(0.25, militiaW * 0.06) +
                      (hasKing(state, 'warlike') ? 0.15 : 0) + (full ? 0.12 : 0);
        var wolves = activeOf(state, 'wolf_pack');
        if (state.rng.chance(chanceW)) {
          if (wolves) endActive(state, wolves,
            '🐺 The hunt succeeds — the pack is scattered and the herds are safe.');
          v.morale = clamp(v.morale + 9 * scale, -25, 25);
          v.loyaltyMod += 5 * scale;
          v.trauma = Math.max(0, v.trauma - 12);
          v.eventShock = Math.max(0, (v.eventShock || 0) - 5);
          return 'The wolf pack is hunted down — pride and relief.';
        }
        var hurtW = randomAdult(state);
        if (hurtW) hurtW.health = clamp(hurtW.health - 18, 5, 100);
        v.trauma = clamp(v.trauma + 6, 0, 45);
        return 'The hunt fails' + (hurtW ? ' — ' + hurtW.name + ' is mauled' : '') +
          ', and the howling continues.';
      }
      case 'wolf_watch': {
        var wolves2 = activeOf(state, 'wolf_pack');
        if (wolves2) wolves2.endsAt -= CFG.DAY_SECONDS * 0.5 * scale;
        v.trauma = Math.max(0, v.trauma - 8 * scale);
        return 'Herds penned, watches posted — the wolves go hungry.';
      }
      case 'bait_wolves': {
        var bait = Math.min(state.stock.food, Math.round(12 * scale) || 6);
        addStock(state, 'food', -bait);
        var wolves3 = activeOf(state, 'wolf_pack');
        if (wolves3) endActive(state, wolves3,
          '🐺 Baited far into the wilds, the pack drifts away from the village.');
        v.trauma = Math.max(0, v.trauma - 9 * scale);
        return 'The pack is baited away (' + bait + ' food) — quiet nights return.';
      }
      case 'sandbag': {
        var floodEv = activeOf(state, 'flood') ||
                      activeOf(state, 'great_flood');
        if (floodEv) floodEv.endsAt -= CFG.DAY_SECONDS *
          (floodEv.kind === 'great_flood' ? 0.9 : 0.6) * scale;
        state.buildings.forEach(function (b) {
          if (b.done && b.hp !== undefined && b.hp < 100)
            b.hp = Math.min(100, b.hp + 10 * scale);
        });
        v.trauma = Math.max(0, v.trauma - 7 * scale);
        return 'Sandbags and shoring hold the water back; damage is patched.';
      }
      case 'rebuild_flood': case 'rebuild_quake': {
        state.buildings.forEach(function (b) {
          if (b.done && b.hp !== undefined && b.hp < 100)
            b.hp = Math.min(100, b.hp + 16 * scale);
        });
        v.morale = clamp(v.morale + 6 * scale, -25, 25);
        v.loyaltyMod += 4 * scale;
        v.eventShock = Math.max(0, (v.eventShock || 0) - 4 * scale);
        return 'Rebuilding begins at once — hammers answer fear.';
      }
      case 'fair_tolls': {
        var tolls = Math.round(6 * scale) || 3;
        addStock(state, 'gold', tolls);
        v.morale = clamp(v.morale - 2 * scale, -25, 25);
        return 'Stall tolls fill the coffers: +' + tolls + ' gold.';
      }
      case 'fair_feast': case 'pilgrim_feast': {
        var feastCost = Math.min(state.stock.food, Math.round(16 * scale) || 8);
        addStock(state, 'food', -feastCost);
        v.morale = clamp(v.morale + 10 * scale, -25, 25);
        v.loyaltyMod += 5 * scale;
        v.unrest = clamp(v.unrest - 8 * scale, 0, 100);
        v.feastUntil = Math.max(v.feastUntil || 0,
          state.time + CFG.DAY_SECONDS * (full ? 1 : 0.5));
        return 'A generous feast (' + feastCost + ' food) — songs carry far.';
      }
      case 'fair_news': {
        faith(state, 1);
        v.morale = clamp(v.morale + 3 * scale, -25, 25);
        v.trauma = Math.max(0, v.trauma - 4 * scale);
        return 'Traders\' news maps the roads — the world feels known.';
      }
      case 'pilgrim_tolls': {
        var pTolls = Math.round(5 * scale) || 3;
        addStock(state, 'gold', pTolls);
        v.loyaltyMod -= 3 * scale;
        faith(state, -2 * scale);
        return 'Lodging and candles, fairly priced: +' + pTolls + ' gold.';
      }
      case 'mediate_feud': {
        var feud = activeOf(state, 'family_feud');
        if (feud) endActive(state, feud,
          '🤝 The king mediates — hands are shaken, grudges buried.');
        v.morale = clamp(v.morale + 7 * scale, -25, 25);
        v.loyaltyMod += 6 * scale;
        v.unrest = clamp(v.unrest - 12 * scale, 0, 100);
        v.eventShock = Math.max(0, (v.eventShock || 0) - 6 * scale);
        return 'The feud is mediated — peace, and a king seen to be just.';
      }
      case 'feud_crackdown': {
        var feud2 = activeOf(state, 'family_feud');
        if (feud2) endActive(state, feud2,
          '⛓️ Guards end the feud by decree. The silence is sullen.');
        v.crackdownUntil = state.time + CFG.DAY_SECONDS * (full ? 1.6 : 0.8);
        v.unrest = clamp(v.unrest - 14 * scale, 0, 100);
        v.loyaltyMod -= 9 * scale;
        v.morale = clamp(v.morale - 6 * scale, -25, 25);
        return 'Crackdown: the feud stops, and so does the warmth.';
      }
      case 'feud_compensation': {
        var comp = Math.min(state.stock.food, Math.round(18 * scale) || 9);
        addStock(state, 'food', -comp);
        var feud3 = activeOf(state, 'family_feud');
        if (feud3) endActive(state, feud3,
          '🪙 Compensation settles the feud — ' + comp + ' food buys the peace.');
        v.unrest = clamp(v.unrest - 10 * scale, 0, 100);
        v.eventShock = Math.max(0, (v.eventShock || 0) - 5 * scale);
        return 'Compensation paid (' + comp + ' food) — the feud cools.';
      }
      case 'pay_tax': {
        var taxEv = activeOf(state, 'tax_collector');
        var dueG = taxEv ? taxEv.data.demandGold : 6;
        var dueF = taxEv ? taxEv.data.demandFood : 32;
        var paidG = Math.min(state.stock.gold || 0, Math.round(dueG * scale) || dueG);
        addStock(state, 'gold', -paidG);
        var paidF = 0;
        if (paidG < dueG) {
          paidF = Math.min(state.stock.food,
            Math.round(dueF * (1 - paidG / Math.max(1, dueG))));
          addStock(state, 'food', -paidF);
        }
        if (taxEv) { taxEv.data.settled = true;
          endActive(state, taxEv,
            '🧾 The tax is paid (' + paidG + ' gold' +
            (paidF ? ', ' + paidF + ' food' : '') +
            ') and the collector rides on.'); }
        v.loyaltyMod -= 2 * scale;
        v.eventShock = Math.max(0, (v.eventShock || 0) - 4 * scale);
        return 'Tax paid — the ledger is satisfied, the village poorer.';
      }
      case 'refuse_tax': {
        var taxEv2 = activeOf(state, 'tax_collector');
        var militiaT = state.peasants.filter(function (q) { return q.militia; }).length;
        var chanceT = 0.4 + Math.min(0.3, militiaT * 0.07) +
                      (hasKing(state, 'warlike') || hasKing(state, 'stubborn') ? 0.15 : 0) +
                      (full ? 0.1 : 0);
        if (state.rng.chance(chanceT)) {
          if (taxEv2) { taxEv2.data.settled = true;
            endActive(state, taxEv2,
              '✊ Spears answer the ledger — the tax collector rides away empty-handed!'); }
          v.morale = clamp(v.morale + 10 * scale, -25, 25);
          v.loyaltyMod += 7 * scale;
          return 'Refusal holds — pride swells through the village.';
        }
        var seized = Math.min(state.stock.food, Math.round(30 * scale) || 15);
        addStock(state, 'food', -seized);
        if (taxEv2) { taxEv2.data.settled = true;
          endActive(state, taxEv2,
            '🧾 The collector\'s escort seizes ' + seized +
            ' food by force and rides on.'); }
        v.morale = clamp(v.morale - 7 * scale, -25, 25);
        shock(state, 4);
        return 'Refusal fails — ' + seized + ' food seized by force.';
      }
      case 'negotiate_tax': {
        var taxEv3 = activeOf(state, 'tax_collector');
        var halfG = taxEv3 ? Math.ceil(taxEv3.data.demandGold / 2) : 3;
        var feastT = Math.min(state.stock.food, 10);
        var paidNG = Math.min(state.stock.gold || 0, halfG);
        addStock(state, 'gold', -paidNG);
        addStock(state, 'food', -feastT);
        if (taxEv3) { taxEv3.data.settled = true;
          endActive(state, taxEv3,
            '🍗 Feasted and flattered, the collector accepts ' + paidNG +
            ' gold and rides on in good humour.'); }
        v.morale = clamp(v.morale + 3 * scale, -25, 25);
        return 'Negotiated down — half the gold, a feast, and goodwill.';
      }
      case 'appeal_tax': {
        var taxEv4 = activeOf(state, 'tax_collector');
        if (taxEv4) taxEv4.endsAt += CFG.DAY_SECONDS * 0.8 * scale;
        faith(state, 3 * scale);
        v.morale = clamp(v.morale + 3 * scale, -25, 25);
        return 'Prayer and sanctity delay the collector — time is bought.';
      }
      case 'rescue_miners': {
        var hurtM = state.peasants.filter(function (p) {
          return p.health < 70 && SC.people.isAdult(p);
        })[0] || randomAdult(state);
        if (hurtM) hurtM.health = clamp(hurtM.health + 22 * scale, 5, 100);
        v.morale = clamp(v.morale + 7 * scale, -25, 25);
        v.loyaltyMod += 6 * scale;
        v.eventShock = Math.max(0, (v.eventShock || 0) - 5 * scale);
        return 'Rescuers dig without rest' +
          (hurtM ? ' — ' + hurtM.name + ' is tended and mending' : '') + '.';
      }
      case 'shore_mine': {
        var mineB = state.buildings.filter(function (b) {
          return b.done && (b.type === 'mine' || b.type === 'quarry');
        })[0];
        if (mineB) mineB.hp = Math.min(100, (mineB.hp || 100) + 30 * scale);
        v.trauma = Math.max(0, v.trauma - 6 * scale);
        return 'Timbers shored and braced — the digging is safe again.';
      }
      case 'abandon_mine': {
        v.morale = clamp(v.morale - 4 * scale, -25, 25);
        v.loyaltyMod -= 2 * scale;
        v.trauma = Math.max(0, v.trauma - 5 * scale);
        return 'The seam is sealed. Safer — and poorer.';
      }
      case 'feed_sick': {
        var feedCost = Math.min(state.stock.food, Math.round(20 * scale) || 10);
        addStock(state, 'food', -feedCost);
        state.peasants.forEach(function (p) {
          if (p.sick) { p.sickT *= full ? 0.78 : 0.89;
                        p.health = clamp(p.health + 6, 5, 100); }
        });
        v.morale = clamp(v.morale + 4 * scale, -25, 25);
        return 'The sick are fed well (' + feedCost + ' food) and rally.';
      }
      case 'quake_watch': {
        v.trauma = Math.max(0, v.trauma - 8 * scale);
        v.eventShock = Math.max(0, (v.eventShock || 0) - 4 * scale);
        state.buildings.forEach(function (b) {
          if (b.done && b.hp !== undefined && b.hp < 100)
            b.hp = Math.min(100, b.hp + 8 * scale);
        });
        return 'Props, stone and watches — ready for aftershocks.';
      }
      case 'interpret_omen': {
        faith(state, 6 * scale);
        v.morale = clamp(v.morale + 8 * scale, -25, 25);
        v.loyaltyMod += 4 * scale;
        v.unrest = clamp(v.unrest - 9 * scale, 0, 100);
        v.eventShock = Math.max(0, (v.eventShock || 0) - 6 * scale);
        return 'The omen is read as blessing — fear turns to wonder.';
      }
      case 'omen_muster': {
        v.trauma = Math.max(0, v.trauma - 9 * scale);
        v.morale = clamp(v.morale + 3 * scale, -25, 25);
        return 'Spears mustered and shining — doom, if it comes, is met ready.';
      }
      case 'omen_stockpile': {
        v.trauma = Math.max(0, v.trauma - 5 * scale);
        v.morale = clamp(v.morale + 2 * scale, -25, 25);
        return 'Stores fill against the omen — preparation calms nerves.';
      }
      case 'fight_horde': {
        var towersH = state.buildings.filter(function (b) {
          return b.type === 'watchtower' && b.done;
        }).length;
        var militiaH = state.peasants.filter(function (q) { return q.militia; }).length;
        var chanceH = 0.34 + towersH * 0.14 + Math.min(0.28, militiaH * 0.06) +
                      (hasKing(state, 'warlike') ? 0.16 : 0) +
                      (SC.walls && SC.walls.isIntact(state, 0) ? 0.22 : 0) +
                      (full ? 0.12 : 0);
        var horde = activeOf(state, 'warlord_horde');
        if (state.rng.chance(chanceH)) {
          var recovered = horde ? Math.round(horde.data.stolenFood * 0.6) : 0;
          addStock(state, 'food', recovered);
          if (horde) endActive(state, horde,
            '⚔️ The horde is broken at the gates! ' + recovered +
            ' food recovered, and the warlord flees.');
          v.morale = clamp(v.morale + 14 * scale, -25, 25);
          v.loyaltyMod += 9 * scale;
          v.trauma = Math.max(0, v.trauma - 16);
          v.eventShock = Math.max(0, (v.eventShock || 0) - 8);
          return 'The horde is driven off — a victory for the chronicle.';
        }
        var hurtH = randomAdult(state);
        if (hurtH) hurtH.health = clamp(hurtH.health - 28, 5, 100);
        shock(state, 6);
        v.morale = clamp(v.morale - 8 * scale, -25, 25);
        return 'The fight goes badly' +
          (hurtH ? ' — ' + hurtH.name + ' is gravely wounded' : '') +
          ', and the horde camps on.';
      }
      case 'pay_horde': {
        var tribG = Math.min(state.stock.gold || 0, Math.round(12 * scale) || 6);
        var tribF = Math.min(state.stock.food, Math.round(45 * scale) || 22);
        addStock(state, 'gold', -tribG); addStock(state, 'food', -tribF);
        var horde2 = activeOf(state, 'warlord_horde');
        if (horde2) endActive(state, horde2,
          '🪙 Tribute paid (' + tribG + ' gold, ' + tribF +
          ' food) — the horde melts into the wilds.');
        v.trauma = Math.max(0, v.trauma - 14);
        v.eventShock = Math.max(0, (v.eventShock || 0) - 7 * scale);
        v.loyaltyMod -= 4 * scale;
        return 'Tribute buys survival — humiliating, but alive.';
      }
      case 'host_envoy': {
        var hostCost = Math.min(state.stock.food, Math.round(22 * scale) || 11);
        addStock(state, 'food', -hostCost);
        addStock(state, 'gold', Math.round(6 * scale) || 3);
        v.morale = clamp(v.morale + 9 * scale, -25, 25);
        v.loyaltyMod += 7 * scale;
        return 'A royal feast (' + hostCost + ' food) — the envoy leaves ' +
          'singing the village\'s praises, and a gift besides.';
      }
      case 'envoy_trade': {
        var woodE = Math.min(state.stock.wood, Math.round(35 * scale) || 18);
        var goldE = Math.max(2, Math.round(woodE / 4));
        addStock(state, 'wood', -woodE); addStock(state, 'gold', goldE);
        return 'Timber for crown gold: ' + woodE + ' wood, +' + goldE + ' gold.';
      }
      case 'envoy_strength': {
        v.trauma = Math.max(0, v.trauma - 8 * scale);
        v.morale = clamp(v.morale + 5 * scale, -25, 25);
        v.loyaltyMod += 3 * scale;
        return 'Spears drill in the plaza — the envoy notes a village that holds.';
      }
      case 'golden_build': {
        v.morale = clamp(v.morale + 5 * scale, -25, 25);
        v.loyaltyMod += 3 * scale;
        return 'Building in golden days — roofs rise for coming cradles.';
      }
      case 'winter_wood': {
        v.trauma = Math.max(0, v.trauma - 5 * scale);
        v.morale = clamp(v.morale + 3 * scale, -25, 25);
        return 'Woodpiles grow — every hearth will have its fire.';
      }
      case 'winter_shelter': {
        v.morale = clamp(v.morale + 5 * scale, -25, 25);
        v.loyaltyMod += 4 * scale;
        v.eventShock = Math.max(0, (v.eventShock || 0) - 3 * scale);
        return 'Walls thickened, hearths shared — the cold is kept out.';
      }
      case 'build_roofs': {
        v.morale = clamp(v.morale + 5 * scale, -25, 25);
        v.loyaltyMod += 4 * scale;
        v.unrest = clamp(v.unrest - 8 * scale, 0, 100);
        v.eventShock = Math.max(0, (v.eventShock || 0) - 3 * scale);
        return 'Roofs are promised and timber marked — families take heart.';
      }
      case 'scout_water': {
        faith(state, 1);
        v.morale = clamp(v.morale + 3 * scale, -25, 25);
        v.trauma = Math.max(0, v.trauma - 4 * scale);
        return 'Scouts ride for water — hope has a direction now.';
      }
      case 'dig_fields': {
        v.morale = clamp(v.morale + 4 * scale, -25, 25);
        v.loyaltyMod += 3 * scale;
        return 'New fields are marked and dug — the next drought bites less.';
      }
      default: return '';
    }
  }

  // ---------- tick ----------
  function refreshMods(state) {
    // Save-load calls refreshMods: heal v1.5 fields on old saves here
    // so eventStats/unrestCauses exist before the first tick.
    if (state.events) ensureState(state);
    if (SC.people && state.village && !state.unrestCauses &&
        SC.people.unrestCauses) {
      if (SC.people.computeAverages) SC.people.computeAverages(state);
      SC.people.unrestCauses(state);
    }
    var season = SC.people.seasonOf(state);
    state.season = season;
    // Old single-event values preserved exactly; v1.5 actives stack
    // multiplicatively (clamped so combinations stay survivable).
    var yieldMul = 1, paceMul = season === 'Winter' ? 0.94 : 1;
    var foodUseMul = season === 'Winter' ? 1.15 : 1, birthMul = 1;
    if (hasActive(state, 'drought')) yieldMul *= 0.45;
    if (hasActive(state, 'flood')) yieldMul *= 0.62;
    if (hasActive(state, 'great_flood')) { yieldMul *= 0.42; paceMul *= 0.88; }
    if (hasActive(state, 'long_winter')) {
      yieldMul *= 0.55; paceMul *= 0.78; foodUseMul *= 1.5;
    }
    if (hasActive(state, 'winter')) { paceMul *= 0.87; foodUseMul *= 1.26; }
    if (hasActive(state, 'great_plague')) paceMul *= 0.92;
    if (hasActive(state, 'wolf_pack')) paceMul *= 0.96;
    if (hasActive(state, 'golden_age')) {
      yieldMul *= 1.25; paceMul *= 1.07; birthMul = 1.6;
    }
    if (state.rationUntil && state.time < state.rationUntil) foodUseMul *= 0.66;
    state.eventMods = {
      yieldMul: clamp(yieldMul, 0.18, 1.4),
      paceMul: clamp(paceMul, 0.55, 1.15),
      foodUseMul: clamp(foodUseMul, 0.5, 2.1),
      birthMul: birthMul
    };
  }
  var END_MESSAGES = {
    drought: '🌧️ Rain at last — the drought breaks.',
    winter: '🌤️ The bitter cold loosens its grip.',
    long_winter: '🌤️ At last, a thaw — the Long Winter loosens its grip.',
    flood: '🌤️ The floodwaters recede; mud and green shoots remain.',
    great_flood: '🌤️ The Great Flood recedes. The village rebuilds on higher hope.',
    wolf_pack: '🐺 The wolf pack drifts away to richer hunting.',
    family_feud: '🤝 The feud cools into cold politeness. Life goes on.',
    market_fair: '🎪 The fair packs up its stalls, purses fuller all round.',
    earthquake: '🫨 The aftershocks fade. The village stands.',
    comet_omen: '☄️ The comet fades from the sky; the omen becomes a story.',
    royal_envoy: '👑 The royal envoy departs with honours and gifts exchanged.',
    golden_age: '🌅 The golden days soften into ordinary good ones.'
  };
  function tick(state, dt) {
    var evs = ensureState(state);
    refreshMods(state);
    // Active event progression.
    for (var i = evs.active.length - 1; i >= 0; i--) {
      var ev = evs.active[i];
      if (ev.kind === 'disease' || ev.kind === 'great_plague') {
        var plague = ev.kind === 'great_plague';
        ev.data.spreadT -= dt;
        if (ev.data.spreadT <= 0) {
          ev.data.spreadT = CFG.DAY_SECONDS * (plague ? 0.4 : 0.55);
          var sickCount = state.peasants.filter(function (p) { return p.sick; }).length;
          var spreadChance = (ev.data.quarantine
              ? (plague ? 0.16 : 0.10) : (plague ? 0.5 : 0.34)) *
                             Math.min(1, sickCount / 2) *
                             (SC.research &&
                              SC.research.has(state, 'herbalism') ? 0.5 : 1) *
                             SC.buildings.effects(state, 0).diseaseMul;
          if (sickCount > 0 && state.rng.chance(spreadChance)) {
            var healthy = state.peasants.filter(function (p) { return !p.sick; });
            if (healthy.length) {
              var victim = state.rng.pick(healthy);
              if (infect(state, victim, false))
                log(state, (plague ? '☠️ The plague spreads — ' :
                  '🤒 The sickness spreads — ') + victim.name +
                  ' has taken ill.', 'event');
            }
          }
        }
      }
      if (state.time >= ev.endsAt) {
        if (ev.kind === 'fire') resolveFire(state, ev);
        else if (ev.kind === 'bandits' || ev.kind === 'warlord_horde') {
          var horde = ev.kind === 'warlord_horde';
          if (!ev.data.hidden && state.rng.chance(horde ? 0.7 : 0.55)) {
            var f2 = Math.floor(state.stock.food * (horde ? 0.12 : 0.08));
            addStock(state, 'food', -f2);
            endActive(state, ev, (horde ? '⚔️ The horde takes ' + f2 +
              ' more food in tribute on its way out, then rides on.'
              : '🏴‍☠️ The bandits snatch ' + f2 +
              ' more food on their way out, then vanish into the wilds.'));
          } else {
            endActive(state, ev, horde
              ? '⚔️ The horde rides on. The village breathes again.'
              : '🏴‍☠️ The bandits drift away. The village breathes again.');
          }
          morale(state, 3);
        }
        else if (ev.kind === 'disease' || ev.kind === 'great_plague') {
          state.peasants.forEach(function (p) { p.sick = false; p.sickT = 0; });
          morale(state, ev.kind === 'great_plague' ? 8 : 4);
          endActive(state, ev, ev.kind === 'great_plague'
            ? '💚 The Great Plague burns itself out. The village endures.'
            : '💚 The sickness passes. The village recovers.');
        }
        else if (ev.kind === 'tax_collector') {
          if (!ev.data.settled) {
            var seized = Math.min(state.stock.food,
              Math.round(ev.data.demandFood * 0.8));
            addStock(state, 'food', -seized);
            morale(state, -6); shock(state, 5);
            endActive(state, ev, '🧾 Unpaid and unanswered, the tax ' +
              'collector seizes ' + seized + ' food and rides on.');
          } else endActive(state, ev);
        }
        else if (END_MESSAGES[ev.kind]) {
          if (ev.kind === 'golden_age') morale(state, 3);
          endActive(state, ev, END_MESSAGES[ev.kind]);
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
    // Scheduling: three independent tier timers, no spam stacking.
    // A rebellion or an open prayer card postpones fate's next blow;
    // caps postpone (never drop) a tier whose stage is already full.
    evs.checkT -= dt;
    if (evs.checkT <= 0) {
      evs.checkT = 2;
      var calm = !state.village.rebellion &&
                 (!state.prayer || state.prayer.phase === 'none');
      if (calm) {
        // Mega first (rarest), then major, then minor — one new
        // event per check at most, so banners never pile up.
        if (state.time >= evs.nextMegaAt && state.day >= 6 &&
            activeCount(state, 'mega') === 0 &&
            state.time - evs.lastMajorAt > CFG.DAY_SECONDS * 0.4) {
          forceEvent(state, pickKind(state, 'mega'));
          scheduleNext(state, 'mega');
        } else if (state.time >= evs.nextMajorAt &&
                   activeCount(state, 'major') < 3) {
          forceEvent(state, pickKind(state, 'major'));
          scheduleNext(state, 'major');
        } else if (state.time >= evs.nextMinorAt &&
                   state.time - evs.lastMajorAt > CFG.DAY_SECONDS * 0.25) {
          forceEvent(state, pickKind(state, 'minor'));
          scheduleNext(state, 'minor');
        }
      }
    }
    refreshMods(state);
  }

  SC.events = {
    EVENT_DEFS: EVENT_DEFS, EVENT_KINDS: EVENT_KINDS,
    catalogue: catalogue, PRAYER_KINDS: PRAYER_KINDS,
    CRISIS_KINDS: CRISIS_KINDS, tierOf: tierOf,
    initState: initState, ensureState: ensureState,
    tick: tick, forceEvent: forceEvent,
    hasActive: hasActive, activeOf: activeOf, activeCount: activeCount,
    pickKind: pickKind, scheduleNext: scheduleNext,
    counselOptions: counselOptions, applyCounselEffect: applyCounselEffect,
    refreshMods: refreshMods
  };
})();
