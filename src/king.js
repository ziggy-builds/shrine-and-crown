/* SHRINE & CROWN — king.js  (Stage 2: King AI and traits; Stage 3 hooks)
   Trait definitions, king generation, goal drives, mood/faith, and the
   weighted-utility decree brain. The king rules; the god only watches.
   Stage 3: prayer.js reads faith/traits and can force decrees here;
   sustained counsel reshapes traits via setTraits.
   Pure logic: browser + Node (no DOM). Loaded before economy.js so
   createGame can crown a king; decree *execution* (construction, jobs)
   lives in ai.js, which asks this module what the king wants. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};

  // ---------- traits ----------
  // Each trait: icon, epithet (if dominant), player-facing description,
  // goal-drive deltas, faith delta, and numeric modifiers that the brain
  // and the peasant AI actually consume:
  //   decision   decision-interval multiplier (<1 decides often)
  //   pace       peasant work/move pace multiplier
  //   stock      stockpile-target multipliers {food,wood,stone}
  //   decree     per-decree score multipliers
  //   scout      [min,max] scout trip distance in tiles
  //   shrine     autonomous shrine-visit chance when idle
  //   restBreak  chance a peasant takes a short rest after hauling
  //   caps       building-cap bonuses {farm,house,watchtower}
  var TRAITS = {
    pious:      { name: 'Pious', icon: '🙏', epithet: 'the Pious',
      desc: 'Visits your shrine often and trusts in you. Faith runs high.',
      goals: { grow: -4, defend: 0, content: 10 }, faith: 34,
      mods: { idleScout: 0.9, shrine: 0.50, decree: { build_library: 2.2, build_well: 1.4, build_tavern: 0.7,  shrine: 3.4, rest: 1.3, fortify: 0.7, research: 1.5 },
              stock: { food: 1.08 } } },
    stubborn:   { name: 'Stubborn', icon: '🪨', epithet: 'the Unyielding',
      desc: 'Decides slowly and sticks to a decree long after needs change.',
      goals: { grow: 2, defend: 8, content: -6 }, faith: -8,
      mods: { decision: 1.65, decree: { build_granary: 1.2, build_barracks: 1.2,  shrine: 0.7 } } },
    greedy:     { name: 'Greedy', icon: '🪙', epithet: 'the Gilded',
      desc: 'Hoards food, wood and stone. Rest is wasted time; stores are wealth.',
      goals: { grow: 14, defend: 6, content: -16 }, faith: -6,
      mods: { idleScout: 0.85, decision: 0.9, pace: 1.05,
              stock: { food: 1.30, wood: 1.70, stone: 2.10 },
              decree: { build_market: 2.6, build_granary: 2.0, build_sawmill: 1.5, build_library: 1.1, build_tavern: 0.6,  stockpile_stone: 2.0, stockpile_wood: 1.8, mine_gold: 2.3, mine_iron: 1.4, research: 1.25,
                        stockpile_food: 1.5, rest: 0.22, shrine: 0.5,
                        build_house: 0.7 } } },
    kind:       { name: 'Kind', icon: '💛', epithet: 'the Kind',
      desc: 'Food security first, regular rest for his people, gentle pace.',
      goals: { grow: -2, defend: -6, content: 26 }, faith: 8,
      mods: { idleScout: 0.8, pace: 0.96, restBreak: 0.30, shrine: 0.16,
              stock: { food: 1.22, wood: 0.9, stone: 0.8 },
              decree: { build_tavern: 2.2, build_well: 2.0, build_granary: 1.4, build_barracks: 0.4, build_smithy: 0.6,  rest: 2.3, stockpile_food: 1.7, build_farm: 1.4, raise_militia: 0.35, mine_gold: 0.6,
                        fortify: 0.45, stockpile_stone: 0.6 } } },
    warlike:    { name: 'Warlike', icon: '⚔️', epithet: 'the Blade',
      desc: 'Fortifies early, raises watchtowers, scouts for threats.',
      goals: { grow: 6, defend: 34, content: -12 }, faith: 0,
      mods: { idleScout: 1.6, decision: 0.85, pace: 1.08, scout: [12, 32],
              stock: { wood: 1.35, stone: 1.9, food: 1.05 },
              caps: { watchtower: 1 },
              decree: { build_barracks: 2.6, build_smithy: 2.2, build_market: 0.7, build_tavern: 0.6,  fortify: 2.8, scout: 1.8, stockpile_stone: 1.9, raise_militia: 2.7, mine_iron: 2.1, research: 1.15,
                        rest: 0.45, shrine: 0.6 } } },
    cautious:   { name: 'Cautious', icon: '🛡️', epithet: 'the Careful',
      desc: 'Big food buffer before building; scouts stay close to home.',
      goals: { grow: -10, defend: 16, content: 8 }, faith: 5,
      mods: { idleScout: 0.6, decision: 1.25, scout: [7, 17], shrine: 0.14,
              stock: { food: 1.42, wood: 1.25, stone: 1.35 },
              decree: { build_granary: 2.0, build_well: 1.8, build_barracks: 1.3, build_market: 0.8,  stockpile_food: 1.9, build_farm: 1.3, scout: 0.55, raise_militia: 1.5,
                        build_house: 0.65, fortify: 1.3 } } },
    paranoid:   { name: 'Paranoid', icon: '👁️', epithet: 'the Watchful',
      desc: 'Sees enemies in every fog bank. Walls, towers, constant scouting.',
      goals: { grow: -4, defend: 38, content: -14 }, faith: 6,
      mods: { idleScout: 1.7, decision: 0.8, scout: [11, 30], shrine: 0.20,
              stock: { food: 1.15, wood: 1.3, stone: 2.2 },
              caps: { watchtower: 1 },
              decree: { build_barracks: 2.2, build_smithy: 1.8, build_well: 1.3, build_tavern: 0.5,  fortify: 3.1, scout: 2.1, stockpile_stone: 2.1, raise_militia: 2.5, mine_iron: 1.7,
                        rest: 0.35 } } },
    ambitious:  { name: 'Ambitious', icon: '🏰', epithet: 'the Builder',
      desc: 'Building sprees, more houses, scouts ranging far. Never satisfied.',
      goals: { grow: 36, defend: 4, content: -8 }, faith: -5,
      mods: { idleScout: 1.9, decision: 0.75, pace: 1.06, scout: [17, 44],
              stock: { wood: 1.45, stone: 1.3, food: 1.05 },
              caps: { farm: 1, house: 2, watchtower: 1 },
              decree: { build_market: 1.8, build_library: 1.7, build_sawmill: 1.6, build_barracks: 1.4, build_granary: 1.3, build_tavern: 1.2,  build_house: 2.4, build_farm: 1.7, scout: 1.9, mine_gold: 1.6, raise_militia: 1.45, research: 1.5,
                        fortify: 1.5, rest: 0.55 } } },
    lazy:       { name: 'Lazy', icon: '😴', epithet: 'the Idle',
      desc: 'Long naps between rare decrees. The village drifts; rest is policy.',
      goals: { grow: -26, defend: -16, content: 18 }, faith: -8,
      mods: { idleScout: 0.55, decision: 2.7, pace: 0.88, restBreak: 0.35, shrine: 0.05,
              scout: [8, 20],
              stock: { food: 0.85, wood: 0.72, stone: 0.7 },
              decree: { build_granary: 0.45, build_sawmill: 0.45, build_smithy: 0.45, build_market: 0.45, build_barracks: 0.45, build_well: 0.45, build_library: 0.45, build_tavern: 1.3,  rest: 2.6, build_house: 0.45, build_farm: 0.6, raise_militia: 0.3, mine_iron: 0.5, mine_gold: 0.5, research: 0.35,
                        fortify: 0.3, scout: 0.5, stockpile_stone: 0.55 } } },
    industrious:{ name: 'Industrious', icon: '🔨', epithet: 'the Tireless',
      desc: 'Constant decrees, constant building, brisk pace. Idle hands offend him.',
      goals: { grow: 26, defend: 6, content: -4 }, faith: 2,
      mods: { idleScout: 1.25, decision: 0.45, pace: 1.12,
              stock: { wood: 1.35, stone: 1.4, food: 1.1 },
              caps: { farm: 1, house: 1 },
              decree: { build_sawmill: 2.0, build_smithy: 1.8, build_granary: 1.6, build_market: 1.5, build_library: 1.5, build_barracks: 1.4, build_well: 1.4, build_tavern: 1.1,  build_house: 1.9, build_farm: 1.8, fortify: 1.4, mine_iron: 1.7, mine_gold: 1.5, research: 1.7,
                        stockpile_wood: 1.5, stockpile_stone: 1.4,
                        rest: 0.4 } } },
    generous:   { name: 'Generous', icon: '🎁', epithet: 'the Generous',
      desc: 'Feasts and rest days; stores exist to be shared, not hoarded.',
      goals: { grow: 0, defend: -8, content: 30 }, faith: 10,
      mods: { idleScout: 0.8, pace: 0.97, restBreak: 0.4, shrine: 0.18,
              stock: { food: 1.28, wood: 0.8, stone: 0.65 },
              decree: { build_tavern: 2.4, build_well: 1.6, build_market: 1.4, build_granary: 1.3,  rest: 2.9, stockpile_food: 1.6, build_farm: 1.4, mine_gold: 0.45, raise_militia: 0.55,
                        stockpile_stone: 0.5, fortify: 0.4 } } },
    cruel:      { name: 'Cruel', icon: '⛓️', epithet: 'the Iron-Fisted',
      desc: 'No rest, driven pace, grumbling peasants. The work gets done.',
      goals: { grow: 12, defend: 14, content: -30 }, faith: -12,
      mods: { idleScout: 1.15, decision: 0.9, pace: 1.20, restBreak: 0, shrine: 0.03,
              stock: { food: 0.9, wood: 1.25, stone: 1.5 },
              decree: { build_barracks: 2.0, build_smithy: 1.7, build_tavern: 0.35, build_well: 0.6,  rest: 0.04, stockpile_stone: 1.6, fortify: 1.8, raise_militia: 1.9, mine_iron: 1.5,
                        stockpile_wood: 1.5, shrine: 0.35 } } }
  };
  var TRAIT_IDS = Object.keys(TRAITS);
  // Opposite traits can NEVER appear together on one king.
  var OPPOSITES = [
    ['kind', 'cruel'],
    ['greedy', 'generous'],
    ['lazy', 'industrious'],
    ['cautious', 'ambitious']
  ];
  function oppositeOf(id) {
    for (var i = 0; i < OPPOSITES.length; i++) {
      if (OPPOSITES[i][0] === id) return OPPOSITES[i][1];
      if (OPPOSITES[i][1] === id) return OPPOSITES[i][0];
    }
    return null;
  }
  function validTraitSet(ids) {
    if (!ids || ids.length < 1 || ids.length > 6) return false; // 3-5 born; counsel can add a 6th
    var seen = {};
    for (var i = 0; i < ids.length; i++) {
      if (!TRAITS[ids[i]] || seen[ids[i]]) return false;
      seen[ids[i]] = 1;
      var opp = oppositeOf(ids[i]);
      if (opp && seen[opp]) return false;
    }
    return true;
  }

  // ---------- decrees ----------
  // goal: which drive the decree serves. build: building type it raises.
  var DECREES = {
    build_farm:      { label: 'Build a farm', icon: '🌾', goal: 'grow', build: 'farm' },
    build_house:     { label: 'Build a house', icon: '🏠', goal: 'grow', build: 'house' },
    fortify:         { label: 'Fortify the village', icon: '🗼', goal: 'defend', build: 'watchtower' },
    stockpile_food:  { label: 'Stockpile food', icon: '🍞', goal: 'content', res: 'food' },
    stockpile_wood:  { label: 'Stockpile wood', icon: '🪵', goal: 'grow', res: 'wood' },
    stockpile_stone: { label: 'Stockpile stone', icon: '🪨', goal: 'defend', res: 'stone' },
    scout:           { label: 'Scout the wilds', icon: '🧭', goal: 'grow' },
    mine_iron:       { label: 'Mine iron', icon: '⛏️', goal: 'defend', res: 'iron' },
    mine_gold:       { label: 'Mine gold', icon: '🪙', goal: 'grow', res: 'gold' },
    raise_militia:   { label: 'Raise the militia', icon: '⚔️', goal: 'defend' },
    rest:            { label: 'Rest & celebrate', icon: '🎉', goal: 'content' },
    shrine:          { label: 'Pray at the shrine', icon: '🙏', goal: 'content' },
    research:        { label: 'Research & study', icon: '📚', goal: 'grow' },
    // v1.2 building expansion decrees.
    build_granary:   { label: 'Build a granary', icon: '🏚️', goal: 'content', build: 'granary' },
    build_sawmill:   { label: 'Build a sawmill', icon: '🪚', goal: 'grow', build: 'sawmill' },
    build_smithy:    { label: 'Build a smithy', icon: '⚒️', goal: 'defend', build: 'smithy' },
    build_market:    { label: 'Build a market', icon: '🧺', goal: 'grow', build: 'market' },
    build_tavern:    { label: 'Build a tavern', icon: '🍺', goal: 'content', build: 'tavern' },
    build_barracks:  { label: 'Build barracks', icon: '🛡️', goal: 'defend', build: 'barracks' },
    build_well:      { label: 'Dig a well', icon: '🪣', goal: 'content', build: 'well' },
    build_library:   { label: 'Build a library', icon: '📖', goal: 'grow', build: 'library' },
    // v1.4 walls: no `build` field — ai.planner starts a walls.js
    // project instead of a single construction site.
    raise_palisade:  { label: 'Raise the palisade', icon: '🪵', goal: 'defend', wall: 'build' },
    upgrade_walls:   { label: 'Upgrade to stone walls', icon: '🏰', goal: 'defend', wall: 'upgrade' },
    extend_walls:    { label: 'Extend the walls', icon: '🛡️', goal: 'defend', wall: 'extend' },
    repair_walls:    { label: 'Repair the walls', icon: '🔨', goal: 'defend', wall: 'repair' },
    // v1.5 living world.
    build_stables:   { label: 'Build stables', icon: '🐴', goal: 'grow', build: 'stables' },
    build_quarry:    { label: 'Build a quarry', icon: '🪨', goal: 'defend', build: 'quarry' },
    build_mine:      { label: 'Build a mine', icon: '⛏️', goal: 'grow', build: 'mine' },
    build_dock:      { label: 'Build a fishing dock', icon: '🎣', goal: 'content', build: 'dock' }
  };
  // v1.4: how each trait feels about wall decrees (applied in
  // computeMods alongside the per-trait decree weights above).
  var WALL_TRAIT_W = {
    pious: 0.8, stubborn: 1.3, greedy: 0.8, kind: 0.45, warlike: 2.6,
    cautious: 1.9, paranoid: 3.0, ambitious: 1.5, lazy: 0.3,
    industrious: 1.6, generous: 0.5, cruel: 1.4
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Aggregate trait modifiers into the numbers the sim consumes.
  function computeMods(traitIds) {
    var base = SC.CFG.STOCK_TARGETS;
    var mods = {
      decision: 1, pace: 1, shrine: 0.09, restBreak: 0.06,
      scout: [10, 34], idleScout: 0.45, // v1.6
      stockTargets: { food: base.food, wood: base.wood, stone: base.stone,
                      iron: base.iron, gold: base.gold },
      decreeWeights: {}, caps: { farm: 0, house: 0, watchtower: 0 }
    };
    Object.keys(DECREES).forEach(function (d) { mods.decreeWeights[d] = 1; });
    traitIds.forEach(function (id) {
      var m = TRAITS[id].mods || {};
      if (m.decision) mods.decision *= m.decision;
      if (m.pace) mods.pace *= m.pace;
      if (m.shrine !== undefined) mods.shrine = Math.max(mods.shrine, m.shrine);
      if (m.restBreak !== undefined)
        mods.restBreak = id === 'cruel' ? 0 : Math.max(mods.restBreak, m.restBreak);
      if (m.scout) mods.scout = m.scout;
      if (m.idleScout) mods.idleScout *= m.idleScout;
      if (m.stock) Object.keys(m.stock).forEach(function (r) {
        mods.stockTargets[r] *= m.stock[r];
      });
      if (m.decree) Object.keys(m.decree).forEach(function (d) {
        mods.decreeWeights[d] *= m.decree[d];
      });
      var LIVING_W = { greedy:{build_mine:1.9,build_stables:1.3}, warlike:{build_stables:1.7,build_mine:1.3},
        paranoid:{build_quarry:1.4}, ambitious:{build_mine:1.7,build_stables:1.5,build_quarry:1.4},
        industrious:{build_quarry:1.8,build_mine:1.8,build_stables:1.5,build_dock:1.4},
        lazy:{build_quarry:0.45,build_mine:0.45,build_stables:0.5,build_dock:0.8},
        kind:{build_dock:1.5,build_stables:1.3,build_quarry:0.6}, generous:{build_dock:1.4,build_quarry:0.55},
        cautious:{build_quarry:1.3,build_dock:1.2}, cruel:{build_mine:1.5,build_quarry:1.4},
        pious:{build_dock:1.1}, stubborn:{build_quarry:1.2} }[id];
      if (LIVING_W) Object.keys(LIVING_W).forEach(function (d) {
        mods.decreeWeights[d] *= LIVING_W[d];
      });
      if (WALL_TRAIT_W[id]) ['raise_palisade', 'upgrade_walls',
        'extend_walls', 'repair_walls'].forEach(function (d) {
        mods.decreeWeights[d] *= WALL_TRAIT_W[id];
      });
      if (m.caps) Object.keys(m.caps).forEach(function (b) {
        mods.caps[b] += m.caps[b];
      });
    });
    ['food', 'wood', 'stone', 'iron', 'gold'].forEach(function (r) {
      mods.stockTargets[r] = Math.round(clamp(mods.stockTargets[r],
        r === 'food' ? 95 : r === 'stone' ? 48 : r === 'wood' ? 62 : 18,
        r === 'food' ? 205 : r === 'stone' ? 165 : r === 'wood' ? 195 : 90));
    });
    // Stacked trait weights are dampened so 3 aligned traits bend the
    // king strongly without making one decree the only decree.
    Object.keys(mods.decreeWeights).forEach(function (d) {
      mods.decreeWeights[d] = clamp(Math.pow(mods.decreeWeights[d], 0.5), 0.12, 3.4);
    });
    mods.decision = clamp(mods.decision, 0.45, 3.2);
    mods.pace = clamp(mods.pace, 0.8, 1.3);
    mods.idleScout = clamp(mods.idleScout, 0.12, 1.6); // v1.6
    return mods;
  }

  function deriveKing(k, traitIds) {
    k.traits = traitIds.slice();
    k.epithet = TRAITS[traitIds[0]].epithet;
    k.name = 'King ' + k.firstName + ' ' + k.epithet;
    var goals = { grow: 50, defend: 35, content: 45 };
    var faith = 45;
    traitIds.forEach(function (id) {
      var t = TRAITS[id];
      goals.grow += t.goals.grow; goals.defend += t.goals.defend;
      goals.content += t.goals.content; faith += t.faith;
    });
    k.goals = { grow: clamp(goals.grow, 5, 98),
                defend: clamp(goals.defend, 5, 98),
                content: clamp(goals.content, 5, 98) };
    k.faithBaseline = clamp(faith, 4, 96);
    k.faith = k.faithBaseline;
    k.mods = computeMods(traitIds);
    return k;
  }

  // Crown a king for a seed. Same seed -> same king, same traits.
  function generate(seed, forcedTraits) {
    var rng = SC.rng.make('king:' + seed);
    var firstName = rng.pick(SC.names.kingFirst);
    var traitIds;
    if (forcedTraits && validTraitSet(forcedTraits)) {
      traitIds = forcedTraits.slice();
    } else {
      var count = rng.int(3, 5);
      var pool = rng.shuffle(TRAIT_IDS.slice());
      traitIds = [];
      for (var i = 0; i < pool.length && traitIds.length < count; i++) {
        var opp = oppositeOf(pool[i]);
        if (opp && traitIds.indexOf(opp) >= 0) continue;
        traitIds.push(pool[i]);
      }
    }
    var k = { firstName: firstName, shrineVisits: 0, decisions: 0,
              decreeCounts: {}, decree: null, nextDecisionAt: 0.6,
              lastDecisionAt: -999, mood: 'Content', moodReason: 'A new reign begins.',
              action: 'wander', actionPhase: 'idle', pendingShrine: false,
              lastMoodLogAt: -999, lastShrineLogAt: -999, rulingSinceDay: 1,
              lastRestAt: -999, decreeHistory: [], lastShrineVisitAt: -999,
              age: 26 + rng.int(0, 15), health: 92 };
    return deriveKing(k, traitIds);
  }

  // Test hook / future succession: re-crown the sitting king with given
  // traits (keeps his first name and place in the world).
  function applyTraits(state, traitIds) {
    if (!validTraitSet(traitIds)) return false;
    var k = state.king;
    deriveKing(k, traitIds);
    k.decree = null; k.decisions = 0; k.decreeCounts = {};
    k.nextDecisionAt = state.time + 0.3; k.lastDecisionAt = -999;
    k.pendingShrine = false; k.lastRestAt = -999; k.decreeHistory = [];
    if (state.stats) { state.stats.decrees = 0; state.stats.restDecrees = 0; }
    if (SC.prayer && SC.prayer.reset) SC.prayer.reset(state);
    if (SC.people && SC.people.syncChronicle) SC.people.syncChronicle(state);
    return true;
  }

  // Stage 3 shaping: replace the trait set mid-reign (your counsel
  // changed him). Preserves faith/visits/decree; epithet follows the
  // first (dominant) trait.
  function setTraits(state, traitIds) {
    if (!validTraitSet(traitIds)) return false;
    var k = state.king, faith = k.faith;
    deriveKing(k, traitIds);
    k.faith = clamp(faith, 0, 100);
    return true;
  }

  function traitNames(k) {
    return k.traits.map(function (id) { return TRAITS[id].name.toLowerCase(); });
  }
  function has(k, id) { return k.traits.indexOf(id) >= 0; }

  // ---------- mood & faith ----------
  function updateMood(state) {
    var k = state.king, s = state.stock;
    var pop = SC.economy.population(state);
    var housing = SC.economy.housingCap(state);
    var foodDays = s.food / Math.max(1, pop * SC.CFG.EAT_PER_PERSON_DAY);
    var building = state.buildings.some(function (b) { return !b.done; });
    var mood, reason;
    var unrest = state.village ? state.village.unrest : 0;
    if (unrest >= 82) {
      mood = (has(k, 'cruel') || has(k, 'warlike')) ? 'Furious' : 'Worried';
      reason = 'The people have given him an ultimatum — unrest ' +
        Math.round(unrest) + '. The crown itself is at stake.';
    } else if (unrest >= 60) {
      mood = 'Worried';
      reason = 'Whispers of plotting reach the town hall (unrest ' +
        Math.round(unrest) + ').';
    } else if (state.village && state.village.avgHappiness < 42) {
      mood = 'Worried';
      reason = 'His people are miserable (happiness ' +
        Math.round(state.village.avgHappiness) + ') and he knows it.';
    } else if (s.food < 18) {
      mood = (has(k, 'cruel') || has(k, 'warlike')) ? 'Furious' : 'Worried';
      reason = 'The stores are nearly empty — hunger threatens the village.';
    } else if (housing <= pop) {
      mood = 'Worried';
      reason = 'Every roof is full: ' + pop + ' people, room for ' + housing + '.';
    } else if (foodDays < 2.2) {
      mood = 'Worried';
      reason = 'Only about ' + foodDays.toFixed(1) + ' days of food in store.';
    } else if (has(k, 'pious') && k.faith >= 65 && foodDays > 3) {
      mood = 'Serene';
      reason = 'Stores are sound and he feels your gaze upon the shrine.';
    } else if (building && (has(k, 'ambitious') || has(k, 'industrious'))) {
      mood = 'Proud';
      reason = 'Hammers are ringing — the village is growing under his rule.';
    } else if (has(k, 'ambitious') && !building && state.day > 1) {
      mood = 'Restless';
      reason = 'Nothing is being built. A king like him cannot abide stillness.';
    } else if (has(k, 'paranoid') && !state.buildings.some(function (b) {
                 return b.type === 'watchtower' && b.done; })) {
      mood = 'Worried';
      reason = 'No watchtower stands. Anything could be out there in the fog.';
    } else if (has(k, 'lazy') && k.decree && k.decree.id === 'rest') {
      mood = 'Content';
      reason = 'The village rests, and so does he. All is as it should be.';
    } else if (foodDays > 4 && housing > pop + 2) {
      mood = 'Proud';
      reason = 'Full stores and spare roofs — his village is thriving.';
    } else {
      mood = 'Content';
      reason = 'Stores, roofs and people are all holding steady.';
    }
    var changed = mood !== k.mood;
    k.mood = mood; k.moodReason = reason;
    if (changed && state.time - k.lastMoodLogAt > 30 && state.time > 5) {
      k.lastMoodLogAt = state.time;
      SC.economy.log(state, '👑 ' + k.name + ' is ' + mood.toLowerCase() +
        '. ' + reason, 'king');
    }
    return mood;
  }

  function tickFaith(state, dt) {
    var k = state.king;
    // Faith drifts slowly back toward the king's nature; shrine visits
    // (in ai.js) nudge it up. Stage 3 prayer will spend/earn it.
    k.faith += (k.faithBaseline - k.faith) * dt * 0.004;
    if (state.stock.food <= 0) k.faith -= dt * 0.05;
    k.faith = clamp(k.faith, 0, 100);
  }

  // ---------- the decree brain ----------
  function countType(state, type, doneOnly) {
    return state.buildings.filter(function (b) {
      return b.type === type && (!doneOnly || b.done);
    }).length;
  }
  function caps(state) {
    var k = state.king, P = SC.CFG.PLANNER;
    var out = {
      farm: Math.min(4, P.maxFarms + k.mods.caps.farm),
      house: Math.min(10, P.maxHouses + k.mods.caps.house),
      watchtower: Math.min(2, P.maxWatchtowers + k.mods.caps.watchtower)
    };
    SC.CFG.NEW_BUILDINGS.forEach(function (t) {
      out[t] = SC.CFG.BUILDINGS[t].cap;
    });
    out.quarry = SC.CFG.BUILDINGS.quarry.cap;
    out.mine = SC.CFG.BUILDINGS.mine.cap;
    out.dock = SC.CFG.BUILDINGS.dock.cap;
    return out;
  }
  // Prerequisites for the v1.2 buildings (player village).
  function buildingAvailable(state, type) {
    if (type === 'smithy') // v1.6: discovery alone deadlocked the
      // decree (costs 10 iron, no mine to get it from)
      return (SC.living && SC.living.hasMine(state, 0, 'iron')) ||
             state.stock.iron >= 10;
    if (type === 'library')
      return SC.economy.population(state) >= 8;
    if (type === 'quarry') return !!depositSiteCached(state, 'stone');
    if (type === 'mine')
      return !!(depositSiteCached(state, 'iron') ||
                depositSiteCached(state, 'gold'));
    if (type === 'dock')
      return !!(SC.living && SC.living.nearestShore(state,
        state.map.start, 60));
    return true;
  }
  // Deposit scans are cached per day (exploration changes slowly).
  function depositSiteCached(state, res) {
    if (!SC.living) return null;
    if (SC.living.hasMine(state, 0, res) ||
        SC.living.mineUnderConstruction(state, 0, res)) return null;
    var cache = state._depositCache || (state._depositCache = {});
    var key = res + ':' + state.day + ':' +
      Math.floor((state.exploredCount || 0) / 400);
    if (!(key in cache)) {
      // Keep only the latest entry per resource.
      Object.keys(cache).forEach(function (k) {
        if (k.indexOf(res + ':') === 0) delete cache[k];
      });
      cache[key] = SC.living.depositSite(state, 0, res);
    }
    return cache[key];
  }
  // v1.5 AI: forecast + multi-step project plan. The king looks
  // ahead — houses before the pop crunch, granary before winter,
  // quarry before smithy before stone walls, walls before war —
  // and the plan boosts those decrees in chooseDecree. The plan is
  // plain data shown in the King panel: "Plan: quarry → smithy → …"
  function forecast(state) {
    var pop = SC.economy.population(state);
    var housing = SC.economy.housingCap(state);
    var foodDays = state.stock.food /
      Math.max(1, pop * SC.CFG.EAT_PER_PERSON_DAY);
    var season = state.season || 'Spring';
    var threat = SC.walls ? SC.walls.threatLevel(state, 0)
      : (state.diplomacy ? state.diplomacy.threatLevel : 0);
    return { pop: pop, housing: housing, headroom: housing - pop,
             foodDays: foodDays, season: season, threat: threat,
             winterSoon: season === 'Autumn' || season === 'Winter',
             raidMemory: !!(state.village && state.village.trauma > 8) };
  }
  function computePlan(state) {
    var f = forecast(state), steps = [];
    var has = function (t) { return countType(state, t) > 0; };
    var done = function (t) { return countType(state, t, true) > 0; };
    if (f.headroom <= 4 && countType(state, 'house') < caps(state).house)
      steps.push({ decree: 'build_house', label: 'houses before the crunch' });
    if (f.foodDays < 3.2 && countType(state, 'farm') < Math.ceil(f.pop / 7))
      steps.push({ decree: 'build_farm', label: 'a farm before hunger' });
    if (f.winterSoon && !has('granary'))
      steps.push({ decree: 'build_granary', label: 'granary before winter' });
    if (!SC.living || !SC.living.hasMine(state, 0, 'stone')) {
      if (depositSiteCached(state, 'stone'))
        steps.push({ decree: 'build_quarry', label: 'quarry on the stone' });
    }
    if ((state.discovered.iron || state.discovered.gold) &&
        SC.living && !SC.living.hasMine(state, 0, 'iron') &&
        !SC.living.hasMine(state, 0, 'gold') &&
        (depositSiteCached(state, 'iron') || depositSiteCached(state, 'gold')))
      steps.push({ decree: 'build_mine', label: 'mine on the seam' });
    else if (SC.living && SC.living.hasMine(state, 0, 'iron') &&
        state.discovered.gold && !SC.living.hasMine(state, 0, 'gold') &&
        depositSiteCached(state, 'gold'))
      steps.push({ decree: 'build_mine', label: 'gold mine' });
    if (buildingAvailable(state, 'smithy') && !has('smithy'))
      steps.push({ decree: 'build_smithy', label: 'smithy for spears' });
    if ((f.threat > 0.35 || f.raidMemory) && SC.walls &&
        SC.walls.info(state, 0).tier === 0)
      steps.push({ decree: 'raise_palisade', label: 'walls before war' });
    if (SC.walls && SC.walls.canUpgrade(state, 0))
      steps.push({ decree: 'upgrade_walls', label: 'stone walls' });
    if (f.pop >= 9 && !has('stables'))
      steps.push({ decree: 'build_stables', label: 'stables and horses' });
    if (f.pop >= 8 && !has('market') &&
        (state.rivals || []).some(function (r) { return r.discovered; }))
      steps.push({ decree: 'build_market', label: 'market for caravans' });
    if (f.foodDays < 2.6)
      steps.push({ decree: 'stockpile_food', label: 'fill the stores' });
    state.king.plan = steps.slice(0, 4);
    state.king.forecast = f;
    return state.king.plan;
  }
  // Stock targets scale with population (Stage 4 growth): a village of
  // 18 needs deeper stores than a village of 6.
  function stockTarget(state, res) {
    var pop = SC.economy.population(state);
    // Stage 6 balance: gentler scaling (was food pop/7 cap 2.4,
    // wood/stone pop/9 cap 2.1) — harness showed runaway hoarding.
    var scale = res === 'food' ? clamp(pop / 8, 1, 2.0)
              : res === 'iron' || res === 'gold' ? clamp(pop / 10, 1, 2)
              : clamp(pop / 11, 1, 1.7);
    return Math.round(state.king.mods.stockTargets[res] * scale);
  }
  function stockFrac(state, res) {
    return state.stock[res] / Math.max(1, stockTarget(state, res));
  }
  // How much the king cares when his people are unhappy. Kind kings
  // react early; cruel/stubborn kings may ignore unrest until it bites.
  function responsiveness(k) {
    var r = 1;
    if (has(k, 'kind')) r += 0.55;
    if (has(k, 'generous')) r += 0.45;
    if (has(k, 'cautious')) r += 0.3;
    if (has(k, 'pious')) r += 0.15;
    if (has(k, 'cruel')) r -= 0.68;
    if (has(k, 'stubborn')) r -= 0.42;
    if (has(k, 'greedy')) r -= 0.3;
    if (has(k, 'warlike')) r -= 0.18;
    return clamp(r, 0.18, 1.9);
  }

  // Score every candidate decree: need x goal drive x trait weights.
  // Returns the winning {id,label,icon,why,score} (does not execute it).
  function chooseDecree(state) {
    var k = state.king, s = state.stock, rng = state.rng;
    var pop = SC.economy.population(state);
    var housing = SC.economy.housingCap(state);
    var farms = countType(state, 'farm'), houses = countType(state, 'house');
    var towers = countType(state, 'watchtower');
    var cap = caps(state);
    var underConstruction = state.buildings.some(function (b) { return !b.done; });
    var foodFrac = stockFrac(state, 'food');
    var exploredFrac = Math.min(1, (state.exploredCount || 0) /
      (state.explored.length / (SC.scaleOf(state) === 2 ? 9 : 1)));

    var need = {};
    var unrest = state.village ? state.village.unrest : 0;
    var avgHappy = state.village ? state.village.avgHappiness : 65;
    var resp = responsiveness(k);
    // Farms: first farm is near-mandatory; growing villages need more.
    var farmsWanted = Math.max(1, Math.ceil(pop / 6.5)); // v1.5 faster pop
    need.build_farm = farms >= cap.farm ? 0
      : farms === 0 ? 4.4
      : farms < farmsWanted ? clamp(1.7 - foodFrac, 0.5, 1.7)
      : foodFrac > 0.75 ? 0.08
      : clamp(1.5 - foodFrac, 0.12, 1.4);
    need.build_house = houses >= cap.house ? 0
      : housing - pop <= 0 ? 3.4
      : housing - pop <= 2 ? 2.3
      : housing - pop <= 5 ? 0.85
      : housing - pop <= 8 ? 0.22
      : 0.05; // spare roofs aplenty: even ambitious kings build other things
    // v1.6: caution must not veto roofs when people are
    // already overcrowded (seed: housing 8, pop 13).
    if (has(k, 'cautious') && foodFrac < 0.85 && housing - pop > 0)
      need.build_house *= 0.35;
    need.fortify = towers >= cap.watchtower
      ? clamp(0.8 - stockFrac(state, 'stone'), 0.05, 0.7)
      : 0.55 + (towers === 0 ? 0.45 : 0);
    if (state.village && state.village.safety < 42) need.fortify += 0.7;
    need.stockpile_food = clamp(1.45 - foodFrac * 1.25, 0.04, 1.6) +
      (s.food < 45 ? 0.9 : 0);
    need.stockpile_wood = clamp(1.3 - stockFrac(state, 'wood') * 1.15, 0.04, 1.4);
    need.stockpile_stone = clamp(1.3 - stockFrac(state, 'stone') * 1.15, 0.04, 1.4);
    if (SC.living && !SC.living.hasMine(state, 0, 'stone'))
      need.stockpile_stone *= 0.25; // v1.6: no quarry, no stone to pile
    need.scout = clamp(0.95 - exploredFrac * 1.6, 0.10, 0.95);
    // v1.4: walls/research/civic decrees compete; an ambitious king
    // still sends scouts into the unknown.
    if (has(k, 'ambitious')) need.scout *= 1.6; // v1.6
    if (has(k, 'lazy') || has(k, 'cautious')) need.scout *= 0.6;
    need.rest = s.food < 40 ? 0.05
      : 0.34 + (state.dayFrac > 0.62 ? 0.18 : 0) +
        (foodFrac > 0.9 ? 0.25 : 0);
    // Stage 4: unrest and misery pull the king toward mercy — if he cares.
    if (unrest > 28) need.rest += (unrest - 28) / 30 * resp; // v1.6
    if (avgHappy < 50) need.rest += (50 - avgHappy) / 42 * resp;
    if (unrest > 45) need.stockpile_food += (unrest - 45) / 55 * resp;
    if (unrest > 55 && housing - pop <= 3) need.build_house += 0.8 * resp;
    // Even generous kings don't feast back-to-back.
    var sinceRest = state.time - k.lastRestAt;
    if (sinceRest < 50) need.rest *= 0.15;
    else if (sinceRest < 100) need.rest *= 0.5;
    // Stage 5: iron/gold only once scouted; militia when neighbours
    // threaten (or the king's nature demands spears regardless).
    need.mine_iron = state.discovered.iron && SC.living &&
        SC.living.hasMine(state, 0, 'iron')
      ? clamp(1.25 - stockFrac(state, 'iron') * 1.1, 0.04, 1.3) : 0;
    need.mine_gold = state.discovered.gold && SC.living &&
        SC.living.hasMine(state, 0, 'gold')
      ? clamp(1.2 - stockFrac(state, 'gold') * 1.1, 0.04, 1.25) : 0;
    var threat = state.diplomacy ? state.diplomacy.threatLevel : 0;
    var militia = state.peasants.filter(function (p) { return p.militia; }).length;
    var adults = state.peasants.filter(function (p) {
      return !SC.people || SC.people.isAdult(p);
    }).length;
    var militiaWanted = Math.round(clamp(
      adults * (0.16 + threat * 0.30 +
        (has(k, 'warlike') || has(k, 'paranoid') ? 0.16 : 0)), 0, 9));
    need.raise_militia = militia >= militiaWanted ? 0.03
      : 0.10 + threat * 1.6 + Math.max(0, militiaWanted - militia) * 0.18;
    if (state.day < 6 && threat < 0.25) need.raise_militia *= 0.3;
    need.shrine = 0.30 + (k.faith < 35 ? 0.25 : 0);
    if (has(k, 'pious')) need.shrine *= 1.8; // v1.6 divergence
    if (has(k, 'greedy') || has(k, 'cruel')) need.shrine *= 0.5;
    // Stage 6 research: steady background ambition, never above a
    // crisis. A half-finished study pulls him back to finish it.
    need.research = 0;
    var studyActive = false;
    if (SC.research && SC.research.available(state, 0).length) {
      // v1.4: walls compete for decrees; study holds its own once
      // the village is established, especially with no art known.
      need.research = state.day < 2 ? 0.22 : state.day < 5 ? 0.66 : 1.2; // v1.6
      var rsNow = SC.research.researchOf(state, 0);
      if (state.day > 6 && rsNow.known.length === 0 && !rsNow.current)
        need.research += 0.45;
      if (rsNow.current && rsNow.progress > 0) {
        need.research += 0.9; studyActive = true; // v1.6
      }
      if (rsNow.nudge) need.research += 0.30;
      if (s.food < 45 || unrest > 55) need.research *= 0.25;
      if (underConstruction) need.research *= 0.7;
    }
    // v1.2 buildings: mid-game ambitions. Essentials (food/roofs)
    // still outrank them in a crisis; traits bend the choice hard.
    var knownRivals = (state.rivals || []).filter(function (r) {
      return r.discovered;
    }).length;
    var diseaseNow = SC.events && SC.events.hasActive(state, 'disease');
    SC.CFG.NEW_BUILDINGS.forEach(function (type) {
      var id = 'build_' + type;
      var have = countType(state, type);
      if (have >= cap[type] || !buildingAvailable(state, type)) {
        need[id] = 0; return;
      }
      var n = 0;
      if (type === 'granary')
        n = have ? (s.food > 340 ? 0.55 : 0.10)
                 : 0.34 + (s.food > 170 ? 0.48 : 0) + (farms >= 2 ? 0.22 : 0);
      else if (type === 'sawmill')
        n = pop >= 8 ? 0.58 + (stockFrac(state, 'wood') < 0.9 ? 0.28 : 0) : 0.12;
      else if (type === 'smithy')
        n = 0.68 + threat * 0.55 + (militia > 0 ? 0.22 : 0);
      else if (type === 'market')
        n = (knownRivals ? 0.98 : 0.34) + (pop >= 9 ? 0.22 : 0);
      else if (type === 'tavern')
        n = pop >= 9 ? 0.52 + unrest / 130 + (avgHappy < 65 ? 0.30 : 0) : 0.10;
      else if (type === 'barracks')
        n = pop >= 9 ? 0.78 + threat * 0.95 + (militia > 0 ? 0.15 : 0) : 0.10;
      else if (type === 'well')
        n = have ? (pop >= 14 ? 0.38 : 0.08)
                 : 0.56 + (diseaseNow ? 0.65 : 0) + (pop >= 11 ? 0.18 : 0);
      else if (type === 'library') {
        var rsLib = SC.research ? SC.research.researchOf(state, 0) : null;
        n = rsLib && rsLib.known.length >= 8 ? 0.05
          : 1.05 + (rsLib && rsLib.current ? 0.22 : 0);
      }
      if (state.day < 3) n *= type === 'well' ? 0.5 : 0.22;
      if ((type === 'smithy' || type === 'barracks') && pop < 7) n *= 0.45;
      // Diminishing appetite: each civic building owned makes the
      // next one less urgent than research/rest/essentials.
      var ownedNew = 0;
      SC.CFG.NEW_BUILDINGS.forEach(function (t2) { ownedNew += countType(state, t2); });
      n *= 1.3 / (1 + ownedNew * 0.08);
      if (studyActive) n *= 0.7; // he finishes the study first
      // v1.4: walls/research compete for decrees; civic ambition
      // holds its own in an established village.
      if (pop >= 9) n *= 1.3;
      if (s.food < 45 || housing - pop <= 0) n *= 0.32; // essentials first
      // Can't pay yet? Still decree-able (gather first), just less urgent.
      var cost = SC.CFG.BUILDINGS[type].cost;
      var affordFrac = 1;
      Object.keys(cost).forEach(function (r) {
        affordFrac = Math.min(affordFrac, (s[r] || 0) / cost[r]);
      });
      if (affordFrac < 0.5) n *= 0.55;
      else if (affordFrac < 1) n *= 0.8;
      need[id] = n;
    });
    // v1.4 walls: threat and fresh raids make even a kind or lazy
    // king want timber between his people and the world; a project
    // under way keeps its decree so builders gather and hammer on.
    need.raise_palisade = 0; need.upgrade_walls = 0;
    need.extend_walls = 0; need.repair_walls = 0;
    if (SC.walls) {
      var wInf = SC.walls.info(state, 0);
      var wThreat = SC.walls.threatLevel(state, 0);
      var wProject = wInf.project;
      // Builders keep hammering whatever the decree (ai.decide), so
      // project persistence is modest — research/food can still win
      // the decree while the ring rises.
      if (wProject === 'build') need.raise_palisade = 0.8;
      else if (wProject === 'upgrade') need.upgrade_walls = 0.75;
      else if (wProject === 'extend') need.extend_walls = 0.75;
      else if (wProject === 'repair') need.repair_walls = 0.9;
      else if (wInf.tier === 0) {
        need.raise_palisade = clamp(0.22 + wThreat * 1.35 +
          (state.day > 6 ? 0.34 : 0) + (pop >= 10 ? 0.3 : 0) +
          (knownRivals ? 0.18 : 0) - (state.day < 3 ? 0.55 : 0) -
          (s.food < 45 ? 0.5 : 0), 0, 2.6);
        // A young village establishes itself first — unless trouble
        // has already shown itself, walls wait a few days.
        if (state.day < 5 && wThreat < 0.45) need.raise_palisade *= 0.4;
      } else {
        if (wInf.breached > 0) need.repair_walls = 2.2;
        else if (wInf.damaged >= 2) need.repair_walls = 0.8 + wThreat * 0.6;
        if (SC.walls.canUpgrade(state, 0))
          need.upgrade_walls = clamp(0.42 + wThreat * 1.1 +
            (state.day > 12 ? 0.25 : 0) - (s.stone < 40 ? 0.3 : 0), 0, 2.2);
        if (SC.walls.needsExtend(state, 0))
          need.extend_walls = 0.95 + wThreat * 0.5;
      }
    }
    // v1.5: stables/quarry/mine/dock needs.
    need.build_stables = 0; need.build_quarry = 0;
    need.build_mine = 0; need.build_dock = 0;
    var plan = computePlan(state);
    if (countType(state, 'stables') < cap.stables)
      need.build_stables = pop >= 7 ? 0.6 + threat * 0.4 : 0.08; // v1.6
    if (SC.living && !SC.living.hasMine(state, 0, 'stone') &&
        !SC.living.mineUnderConstruction(state, 0, 'stone') &&
        depositSiteCached(state, 'stone'))
      // v1.6: floor raised — quarry was losing the decree lottery
      // to research for 10+ days in 3/10 seeds (audit).
      need.build_quarry = clamp(1.9 - stockFrac(state, 'stone'), 1.2, 2.3) +
        (state.day < 3 ? -0.15 : 0.25);
    if (SC.living && (state.discovered.iron || state.discovered.gold) &&
        !SC.living.hasMine(state, 0, 'iron') &&
        !SC.living.hasMine(state, 0, 'gold') &&
        (depositSiteCached(state, 'iron') || depositSiteCached(state, 'gold')))
      need.build_mine = 1.7 + threat * 0.4; // v1.6 was 1.05
    else if (SC.living && SC.living.hasMine(state, 0, 'iron') &&
        state.discovered.gold &&
        !SC.living.hasMine(state, 0, 'gold') &&
        !SC.living.mineUnderConstruction(state, 0, 'gold') &&
        depositSiteCached(state, 'gold') && pop >= 10)
      need.build_mine = 0.6; // v1.6 second mine: gold seam
    if (countType(state, 'dock') < cap.dock && buildingAvailable(state, 'dock'))
      need.build_dock = pop >= 8 ? 0.65 + (foodFrac < 0.7 ? 0.35 : 0) : 0.06; // v1.6
    if (s.food < 40) {
      need.build_stables *= 0.35; need.build_quarry *= 0.6;
      need.build_mine *= 0.5;
    }
    // Plan steps pull their decrees forward (earlier = stronger).
    plan.forEach(function (step, i) {
      if (need[step.decree] !== undefined)
        need[step.decree] = Math.max(need[step.decree],
          (step.decree === 'build_quarry' || step.decree === 'build_mine')
            ? 2.6 // v1.6 plan mines/quarry actually happen
            : (1.55 - i * 0.28) * (step.decree === 'build_house' ? 1.25 : 1));
    });
    if (underConstruction) { // one site at a time; gather meanwhile
      need.build_farm *= 0.15; need.build_house *= 0.15; need.fortify *= 0.3;
      SC.CFG.NEW_BUILDINGS.forEach(function (type) {
        need['build_' + type] *= 0.15;
      });
      need.build_quarry *= 0.15; need.build_mine *= 0.15;
      need.build_dock *= 0.15;
    }

    var best = null;
    var scores = {};
    Object.keys(DECREES).forEach(function (id) {
      var def = DECREES[id];
      if (need[id] <= 0) return;
      var goalFactor = 0.45 + k.goals[def.goal] / 55;
      var traitW = k.mods.decreeWeights[id] || 1;
      var score = (0.12 + need[id]) * goalFactor * traitW;
      // Don't repeat the same decree forever — unless stubborn.
      if (k.decree && k.decree.id === id)
        score *= id === 'research' ? 0.85 // v1.6 study repeat penalty
               : (SC.king.DECREES[id].wall && SC.walls &&
                  SC.walls.info(state, 0).project) ? 0.9 // wall project
               : has(k, 'stubborn') ? 0.92 : 0.52;
      else if (id !== 'research' && !has(k, 'stubborn') &&
               k.decreeHistory.indexOf(id) >= 0)
        score *= 0.62; // variety: he ruled on that recently
      score *= rng.range(0.86, 1.16);
      scores[id] = score;
      if (!best || score > best.score)
        best = { id: id, label: def.label, icon: def.icon, score: score,
                 need: need[id], traitW: traitW };
    });
    k.lastScores = scores; // UI: next likely build, no extra rng draws
    best.why = whyText(state, best);
    return best;
  }

  // The trait that most pushed this decree, for the log's "why".
  function drivingTrait(k, decreeId) {
    var bestId = null, bestW = 1.18;
    k.traits.forEach(function (id) {
      var w = (TRAITS[id].mods.decree || {})[decreeId];
      if (w && w > bestW) { bestW = w; bestId = id; }
    });
    return bestId;
  }
  var TRAIT_WHY = {
    pious: 'his faith demands it', stubborn: 'he will not be moved',
    greedy: 'his greed demands fuller stores', kind: 'he wants his people cared for',
    warlike: 'a warlike king prepares before trouble comes',
    cautious: 'caution before all else',
    paranoid: 'his paranoia sees enemies in the fog',
    ambitious: 'his ambition will not let the village stand still',
    lazy: 'it asks little of anyone, least of all him',
    industrious: 'idle hands offend him',
    generous: 'he would rather share than hoard',
    cruel: 'he drives his people hard and calls it strength'
  };
  function whyText(state, choice) {
    var k = state.king, s = state.stock;
    var needWhy = {
      build_farm: countType(state, 'farm') === 0
        ? 'a farm means steady food instead of foraging'
        : 'more crops mean fuller stores',
      build_house: 'room for ' + SC.economy.housingCap(state) + ' people is not enough for his plans',
      fortify: countType(state, 'watchtower') === 0
        ? 'a watchtower will push back the fog and watch the approaches'
        : 'stone and timber must be ready before trouble comes',
      stockpile_food: 'the stores hold ' + Math.floor(s.food) + ' food and he wants ' +
        stockTarget(state, 'food'),
      stockpile_wood: 'timber stands at ' + Math.floor(s.wood) + ' and he wants ' +
        stockTarget(state, 'wood'),
      stockpile_stone: 'stone stands at ' + Math.floor(s.stone) + ' and he wants ' +
        stockTarget(state, 'stone'),
      scout: 'too much of the world is still dark on the map',
      mine_iron: 'iron in store stands at ' + Math.floor(s.iron) +
        ' — spears and tools want more',
      mine_gold: 'gold in store stands at ' + Math.floor(s.gold) +
        ' — wealth buys friends and buys off enemies',
      raise_militia: 'neighbours watch this village, and spears must answer spears',
      rest: 'the people have earned a breath',
      shrine: 'he seeks your counsel in silence',
      research: (function () {
        var rs = SC.research ? SC.research.researchOf(state, 0) : null;
        var id = rs && (rs.current || rs.nudge);
        return id && SC.research.TECHS[id]
          ? 'the village must learn ' + SC.research.TECHS[id].name +
            ' — ' + SC.research.TECHS[id].desc.toLowerCase()
          : 'knowledge is a wall no raider can climb';
      })(),
      build_granary: 'the harvest rots without dry storage — a granary keeps food sound',
      build_sawmill: 'a sawmill turns trees into timber far faster',
      build_smithy: 'a smithy means sharper spears and better tools',
      build_market: 'a market makes every caravan pay richer dues',
      build_tavern: 'a tavern gives the people somewhere to laugh — and travelers a reason to stay',
      build_barracks: 'barracks mean more spears, mustered faster',
      build_well: 'clean water fights sickness and fire alike',
      build_library: 'a library makes every study fly',
      raise_palisade: (function () {
        var th = SC.walls ? SC.walls.threatLevel(state, 0) : 0;
        return th > 0.55
          ? 'enemies have shown themselves — timber must ring the village before they return'
          : 'a palisade of pointed timber will make raiders think twice';
      })(),
      upgrade_walls: 'stone does not burn and gates of stone shrug off raids — the palisade must become a wall',
      extend_walls: 'the village has outgrown its ring — a larger wall must enclose the whole core',
      repair_walls: 'a breached or battered wall is an invitation — builders must make it whole',
      build_stables: 'horses mean faster scouts, richer wagons and cavalry',
      build_quarry: 'stone cannot be scratched from bare rock — a quarry must be built over the deposit',
      build_mine: 'the seam is worthless until a mine stands over it',
      build_dock: 'a dock turns the lake into a larder'
    }[choice.id];
    var driver = drivingTrait(k, choice.id);
    return needWhy + (driver ? ' — ' + TRAIT_WHY[driver] + '.' : '.');
  }

  // Issue the decree: record it, log it with its why, set the next
  // decision time from the king's temperament. Execution is ai.js's job
  // (it reads state.king.decree for job weights / construction).
  function issueDecree(state, forcedId, opts) {
    var k = state.king;
    opts = opts || {};
    var choice = forcedId && DECREES[forcedId]
      ? { id: forcedId, label: DECREES[forcedId].label,
          icon: DECREES[forcedId].icon, why: opts.why || 'by your divine counsel' }
      : chooseDecree(state);
    var repeat = k.decree && k.decree.id === choice.id;
    k.decree = { id: choice.id, label: choice.label, icon: choice.icon,
                 why: choice.why, sinceTime: state.time, sinceDay: state.day,
                 counsel: !!opts.counsel,
                 counselUntil: opts.duration ? state.time + opts.duration : 0 };
    k.decisions++;
    k.decreeCounts[choice.id] = (k.decreeCounts[choice.id] || 0) + 1;
    k.lastDecisionAt = state.time;
    var base = SC.CFG.KING.DECISION_SECONDS;
    k.nextDecisionAt = state.time + (opts.duration ||
      base * k.mods.decision * state.rng.range(0.82, 1.22));
    if (state.stats) {
      state.stats.decrees = (state.stats.decrees || 0) + 1;
      if (choice.id === 'rest')
        state.stats.restDecrees = (state.stats.restDecrees || 0) + 1;
    }
    if (choice.id === 'rest') {
      state.celebrateUntil = state.time + (opts.celebrateSeconds || SC.CFG.KING.REST_SECONDS);
      k.lastRestAt = state.time;
    }
    k.decreeHistory.push(choice.id);
    if (k.decreeHistory.length > 3) k.decreeHistory.shift();
    if (choice.id === 'shrine' && !opts.counsel) k.pendingShrine = true;
    if (choice.id === 'research' && SC.research)
      SC.research.start(state, 0);
    if (!repeat && SC.sound) SC.sound.play('decree');
    if (!repeat || has(k, 'stubborn')) {
      SC.economy.log(state, '👑 ' + k.name + ' decrees: ' + choice.label +
        ' — ' + choice.why, 'decree');
    }
    updateMood(state);
    return k.decree;
  }

  // Called on the planner tick from ai.js. Decides when the timer runs
  // out, or early if the village is in real trouble (even lazy kings
  // eventually notice an empty store — just later than everyone else).
  function tickBrain(state) {
    var k = state.king;
    // While he goes to pray / kneels / awaits your answer, no new decree.
    if (state.prayer && state.prayer.phase !== 'none') return false;
    // Followed counsel holds the decree for its duration.
    if (k.decree && k.decree.counselUntil > state.time) return false;
    var critical = state.stock.food < 22 ||
      SC.economy.housingCap(state) <= SC.economy.population(state) ||
      (state.village && state.village.unrest >= 80 &&
       k.decree && k.decree.id !== 'rest');
    var sinceLast = state.time - k.lastDecisionAt;
    var earlyAt = 7 * k.mods.decision;
    if (state.time >= k.nextDecisionAt ||
        (critical && sinceLast > earlyAt && k.decree &&
         k.decree.id !== 'stockpile_food' && k.decree.id !== 'build_farm')) {
      issueDecree(state);
      return true;
    }
    return false;
  }

  SC.king = {
    TRAITS: TRAITS, TRAIT_IDS: TRAIT_IDS, OPPOSITES: OPPOSITES,
    DECREES: DECREES, generate: generate, applyTraits: applyTraits,
    validTraitSet: validTraitSet, oppositeOf: oppositeOf,
    traitNames: traitNames, has: has, caps: caps,
    buildingAvailable: buildingAvailable,
    chooseDecree: chooseDecree, issueDecree: issueDecree, setTraits: setTraits,
    tickBrain: tickBrain, updateMood: updateMood, tickFaith: tickFaith,
    stockTarget: stockTarget, responsiveness: responsiveness,
    computePlan: computePlan, forecast: forecast,
    depositSiteCached: depositSiteCached
  };
})();
