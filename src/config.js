/* SHRINE & CROWN — config.js
   All tuning numbers in one place. v1.3: realistic scale, 288x288 map.
   v1.4: walls & defences (tuning in walls.js WALL table). */
(function () {
  'use strict';
  var SC = (typeof window !== 'undefined' ? window : globalThis).SC =
    (typeof window !== 'undefined' ? window : globalThis).SC || {};
  SC.VERSION = 'SHRINE & CROWN — Stage 6 · v1.6 Polish';
  SC.CFG = {
    MAP_W: 288, MAP_H: 288, TILE: 32,
    DAY_SECONDS: 90,               // one in-game day at 1x
    START_STOCK: { food: 120, wood: 80, stone: 40 },
    START_PEASANTS: 5,
    PEASANT_SPEED: 112,             // world px / second
    KING_SPEED: 82,
    SIGHT_PEASANT: 10, SIGHT_KING: 10, SIGHT_BUILDING: 12,
    EAT_PER_PERSON_DAY: 7,         // food eaten per person per day
    CARRY: { wood: 8, stone: 6, food: 8, farmFood: 12, iron: 5, gold: 5 }, // v1.6 gold 4->5
    WORK_SECONDS: 4.5,             // one gather action
    FARM_WORK_SECONDS: 9,          // one farm harvest cycle
    NODE_AMOUNT: { tree: 90, pine: 90, stone: 120, iron: 160, gold: 120 },
    // Base stock targets. Stage 2: each king's traits scale these
    // (greedy hoards, generous shares) — see king.js computeMods.
    STOCK_TARGETS: { food: 140, wood: 100, stone: 55, iron: 45, gold: 32 }, // v1.6 iron/gold targets up
    BUILDINGS: {
      townhall: { name: 'Town Hall', icon: '🏛️', w: 6, h: 4, cost: {}, buildSeconds: 0, housing: 0,
                  effect: 'Heart of the village; gatherers haul here.' },
      house:    { name: 'House', icon: '🏠', w: 4, h: 3, cost: { wood: 40, stone: 10 }, buildSeconds: 42, housing: 4, cap: 10,
                  effect: 'Houses 4 people.' },
      shrine:   { name: 'Shrine', icon: '⛩️', w: 4, h: 4, cost: {}, buildSeconds: 0, housing: 0,
                  effect: 'Where the king prays — and you may answer.' },
      farm:     { name: 'Farm', icon: '🌾', w: 7, h: 4, cost: { wood: 30 }, buildSeconds: 24, housing: 0, cap: 4,
                  effect: 'Farmers harvest food here.' },
      watchtower:{ name: 'Watchtower', icon: '🗼', w: 3, h: 3, cost: { wood: 50, stone: 30 }, buildSeconds: 52, housing: 0, cap: 2,
                  effect: 'Pushes back fog; adds village strength and safety.' },
      // v1.2 expansion: mid-game buildings, caps 1-2, real effects
      // consumed via SC.buildings.effects() below.
      granary:  { name: 'Granary', icon: '🏚️', w: 4, h: 4, cost: { wood: 60, stone: 30 },
                  buildSeconds: 58, housing: 0, cap: 2, goal: 'content',
                  effect: 'Food soft-cap +180 each; spoilage above the cap is halved per granary.' },
      sawmill:  { name: 'Sawmill', icon: '🪚', w: 6, h: 4, cost: { wood: 70, stone: 20 },
                  buildSeconds: 62, housing: 0, cap: 1, goal: 'grow',
                  effect: 'Woodcutters haul 30% more wood per trip (village-wide).' },
      smithy:   { name: 'Smithy', icon: '⚒️', w: 4, h: 4, cost: { wood: 50, stone: 40, iron: 10 },
                  buildSeconds: 68, housing: 0, cap: 1, goal: 'defend', prereq: 'iron mine',
                  effect: 'Militia strength +25%; stone/iron/gold hauls +25%. Needs an iron mine (or 10 iron).' },
      market:   { name: 'Market', icon: '🧺', w: 6, h: 4, cost: { wood: 60, stone: 20, gold: 3 },
                  buildSeconds: 60, housing: 0, cap: 1, goal: 'grow',
                  effect: 'Trade caravans bring 25% more payment; +1 gold/day in market dues.' },
      tavern:   { name: 'Tavern', icon: '🍺', w: 6, h: 4, cost: { wood: 70, stone: 20 },
                  buildSeconds: 64, housing: 0, cap: 1, goal: 'content',
                  effect: 'Happiness +7, unrest eases; travelers more likely to join.' },
      barracks: { name: 'Barracks', icon: '🛡️', w: 6, h: 4, cost: { wood: 70, stone: 40 },
                  buildSeconds: 74, housing: 0, cap: 1, goal: 'defend',
                  effect: 'Militia cap +2, recruits muster twice as fast, strength +8%.' },
      well:     { name: 'Well', icon: '🪣', w: 3, h: 3, cost: { wood: 20, stone: 40 },
                  buildSeconds: 44, housing: 0, cap: 2, goal: 'content',
                  effect: 'Disease catches/spreads less; fires far likelier to be saved; happiness +3 each.' },
      library:  { name: 'Library', icon: '📖', w: 4, h: 4, cost: { wood: 55, stone: 30, gold: 4 },
                  buildSeconds: 72, housing: 0, cap: 1, goal: 'grow', prereq: 'population 8+',
                  effect: 'Research runs 45% faster. Needs population 8+.' },
      // v1.5 living world: animals, wagons, mines over deposits.
      stables:  { name: 'Stables', icon: '🐴', w: 6, h: 4, cost: { wood: 65, stone: 15 },
                  buildSeconds: 64, housing: 0, cap: 1, goal: 'grow',
                  effect: 'Horses for scouts, wagons and cavalry; sheep, cows and chickens in the pens.' },
      quarry:   { name: 'Quarry', icon: '🪨', w: 5, h: 4, cost: { wood: 35 },
                  buildSeconds: 48, housing: 0, cap: 3, goal: 'defend', prereq: 'stone deposit',
                  effect: 'Built over a stone deposit — miners work it until it runs out.' },
      mine:     { name: 'Mine', icon: '⛏️', w: 5, h: 4, cost: { wood: 45, stone: 15 },
                  buildSeconds: 58, housing: 0, cap: 4, goal: 'grow', prereq: 'iron/gold deposit',
                  effect: 'Built over an iron or gold seam — miners work it until it runs out.' },
      dock:     { name: 'Fishing Dock', icon: '🎣', w: 4, h: 3, cost: { wood: 30 },
                  buildSeconds: 40, housing: 0, cap: 2, goal: 'content', prereq: 'water nearby',
                  effect: 'Fishermen land bigger catches from the dock.' }
    },
    // v1.3: pre-scale saves (96x96) keep their original footprints.
    LEGACY_FOOTPRINTS: { townhall: [3,2], house: [2,2], shrine: [2,2],
      farm: [3,2], watchtower: [2,2], granary: [2,2], sawmill: [3,2],
      smithy: [2,2], market: [3,2], tavern: [3,2], barracks: [3,2],
      well: [2,2], library: [2,2], stables: [3,2], quarry: [3,2], mine: [3,2], dock: [2,2] },
    NEW_BUILDINGS: ['granary', 'sawmill', 'smithy', 'market',
                    'tavern', 'barracks', 'well', 'library', 'stables'],
    FOOD_SOFT_CAP: 240,           // spoilage above this without a granary
    FOOD_SPOIL_PER_DAY: 0.13, // v1.6 surplus check     // fraction of the excess lost per day
    PLANNER: { maxFarms: 3, maxHouses: 7, maxWatchtowers: 1, tickSeconds: 1 },
    // Stage 4 people: 1 in-game day = 1 year of age. Population is
    // capped for performance; houses/farms caps rise with growth.
    PEOPLE: { POP_CAP: 40, ADULT_AGE: 12, BIRTH_COOLDOWN_DAYS: 2.0 },
    EVENTS: { FIRST_AT_DAY: 2.6, MIN_GAP_DAYS: 1.5, MAX_GAP_DAYS: 2.9 },
    // Stage 2 king brain: base seconds between decrees (~6 in-game hours;
    // trait modifiers stretch/shrink this a lot — lazy vs industrious).
    KING: { DECISION_SECONDS: 22, REST_SECONDS: 16 },
    // Stage 3 prayer: founding prayer early day 1; min gap between
    // prayers ~0.7 day (crisis can break it); followed counsel holds
    // the decree ~0.6 day and is judged after 1 day; 3 followed
    // counsels of one leaning (12 pts each) reshape the king.
    PRAYER: { FOUNDING_AT: 14, COOLDOWN_SECONDS: 105, // v1.4: walls add
    // siege/army prayers; longer cooldown keeps ~1 prayer/day
              COUNSEL_SECONDS: 55, JUDGE_SECONDS: 90,
              SHAPE_THRESHOLD: 36 },
    // Stage 5 rivals: 3 neighbours, early grace, capped parties/agents.
    // Stage 6 balance: decisions 0.8-1.6d -> 1.05-2.0d (33 trades/25d
    // and stock hoarding measured in the balance harness).
    RIVALS: { COUNT: 3, GRACE_DAYS: 4, DECISION_MIN_DAYS: 1.05,
              DECISION_MAX_DAYS: 2.0, MAX_PARTIES: 10,
              AGENTS_PER_VILLAGE: 5, POP_CAP: 34 }
  };
  // v1.3 scale: new worlds are 288x288 with doubled building
  // footprints; pre-scale saves are 96x96 and keep legacy geometry.
  SC.scaleOf = function (state) {
    return state && state.map && state.map.w >= 200 ? 2 : 1;
  };
  SC.footprint = function (state, type) {
    var def = SC.CFG.BUILDINGS[type];
    if (SC.scaleOf(state) === 1 && SC.CFG.LEGACY_FOOTPRINTS[type])
      return { w: SC.CFG.LEGACY_FOOTPRINTS[type][0],
               h: SC.CFG.LEGACY_FOOTPRINTS[type][1] };
    return { w: def.w, h: def.h };
  };
  // ---------- building helpers (v1.2) ----------
  // idx 0 = player, 1..3 = rivals. Effects only count finished,
  // standing buildings (hp > 40, same rule as housing).
  function buildingsList(state, idx) {
    if (!idx) return state.buildings || [];
    return (state.rivalBuildings || []).filter(function (b) {
      return b.owner === idx;
    });
  }
  function buildingCount(state, idx, type, doneOnly) {
    return buildingsList(state, idx).filter(function (b) {
      return b.type === type && (!doneOnly || b.done);
    }).length;
  }
  function buildingWorking(state, idx, type) {
    return buildingsList(state, idx).filter(function (b) {
      return b.type === type && b.done &&
             (b.hp === undefined || b.hp > 40);
    }).length;
  }
  function buildingEffects(state, idx) {
    var n = function (t) { return buildingWorking(state, idx, t); };
    var granaries = n('granary'), wells = n('well');
    return {
      granary: granaries, sawmill: n('sawmill'), smithy: n('smithy'),
      market: n('market'), tavern: n('tavern'), barracks: n('barracks'),
      well: wells, library: n('library'),
      foodCap: SC.CFG.FOOD_SOFT_CAP + granaries * 180,
      spoilMul: Math.pow(0.5, granaries),
      woodYield: n('sawmill') ? 1.30 : 1,
      mineYield: n('smithy') ? 1.25 : 1,
      militiaStrength: (n('smithy') ? 1.25 : 1) * (n('barracks') ? 1.08 : 1),
      militiaCapBonus: n('barracks') ? 2 : 0,
      tradeMul: n('market') ? 1.25 : 1,
      goldPerDay: n('market') ? 1 : 0,
      happiness: (n('tavern') ? 7 : 0) + wells * 3,
      unrestEase: n('tavern') ? 6 : 0,
      diseaseMul: Math.pow(0.65, wells),
      fireSaveBonus: wells ? 0.25 : 0,
      researchMul: n('library') ? 1.45 : 1,
      stables: n('stables'), quarry: n('quarry'), mine: n('mine'), dock: n('dock'),
      cavalry: n('stables') ? 1.22 : 1,
      caravanSpeed: n('stables') ? 1.3 : 1,
      scoutSpeed: n('stables') ? 1.45 : 1,
      fishYield: n('dock') ? 1.6 : 1
    };
  }
  SC.buildings = {
    list: buildingsList, count: buildingCount, working: buildingWorking,
    has: function (state, idx, type) {
      return buildingWorking(state, idx, type) > 0;
    },
    effects: buildingEffects
  };
  // Terrain codes
  SC.T = { GRASS: 0, FERTILE: 1, WATER: 2, SAND: 3 };
  // Resource node codes (sit on top of terrain)
  SC.N = { NONE: 0, TREE: 1, PINE: 2, STONE: 3, IRON: 4, GOLD: 5 };
})();
