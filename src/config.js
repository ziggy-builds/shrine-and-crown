/* SHRINE & CROWN — config.js
   All tuning numbers in one place. Stage 6: balancing, saving, research & polish (final). */
(function () {
  'use strict';
  var SC = (typeof window !== 'undefined' ? window : globalThis).SC =
    (typeof window !== 'undefined' ? window : globalThis).SC || {};
  SC.VERSION = 'SHRINE & CROWN — Stage 6 · v1.1.1 Visual';
  SC.CFG = {
    MAP_W: 96, MAP_H: 96, TILE: 32,
    DAY_SECONDS: 90,               // one in-game day at 1x
    START_STOCK: { food: 120, wood: 80, stone: 40 },
    START_PEASANTS: 5,
    PEASANT_SPEED: 58,             // world px / second
    KING_SPEED: 42,
    SIGHT_PEASANT: 5, SIGHT_KING: 5, SIGHT_BUILDING: 6,
    EAT_PER_PERSON_DAY: 7,         // food eaten per person per day
    CARRY: { wood: 8, stone: 6, food: 8, farmFood: 12, iron: 5, gold: 4 },
    WORK_SECONDS: 4.5,             // one gather action
    FARM_WORK_SECONDS: 9,          // one farm harvest cycle
    NODE_AMOUNT: { tree: 40, pine: 40, stone: 60, iron: 80, gold: 60 },
    // Base stock targets. Stage 2: each king's traits scale these
    // (greedy hoards, generous shares) — see king.js computeMods.
    STOCK_TARGETS: { food: 140, wood: 100, stone: 55, iron: 35, gold: 25 },
    BUILDINGS: {
      townhall: { name: 'Town Hall', w: 3, h: 2, cost: {}, buildSeconds: 0, housing: 0 },
      house:    { name: 'House',     w: 2, h: 2, cost: { wood: 40, stone: 10 }, buildSeconds: 42, housing: 4 },
      shrine:   { name: 'Shrine',    w: 2, h: 2, cost: {}, buildSeconds: 0, housing: 0 },
      farm:     { name: 'Farm',      w: 3, h: 2, cost: { wood: 30 }, buildSeconds: 24, housing: 0 },
      watchtower:{ name: 'Watchtower', w: 2, h: 2, cost: { wood: 50, stone: 30 }, buildSeconds: 52, housing: 0 }
    },
    PLANNER: { maxFarms: 3, maxHouses: 7, maxWatchtowers: 1, tickSeconds: 1 },
    // Stage 4 people: 1 in-game day = 1 year of age. Population is
    // capped for performance; houses/farms caps rise with growth.
    PEOPLE: { POP_CAP: 40, ADULT_AGE: 14, BIRTH_COOLDOWN_DAYS: 2.6 },
    EVENTS: { FIRST_AT_DAY: 2.6, MIN_GAP_DAYS: 1.5, MAX_GAP_DAYS: 2.9 },
    // Stage 2 king brain: base seconds between decrees (~6 in-game hours;
    // trait modifiers stretch/shrink this a lot — lazy vs industrious).
    KING: { DECISION_SECONDS: 22, REST_SECONDS: 16 },
    // Stage 3 prayer: founding prayer early day 1; min gap between
    // prayers ~0.7 day (crisis can break it); followed counsel holds
    // the decree ~0.6 day and is judged after 1 day; 3 followed
    // counsels of one leaning (12 pts each) reshape the king.
    PRAYER: { FOUNDING_AT: 14, COOLDOWN_SECONDS: 90,
              COUNSEL_SECONDS: 55, JUDGE_SECONDS: 90,
              SHAPE_THRESHOLD: 36 },
    // Stage 5 rivals: 3 neighbours, early grace, capped parties/agents.
    // Stage 6 balance: decisions 0.8-1.6d -> 1.05-2.0d (33 trades/25d
    // and stock hoarding measured in the balance harness).
    RIVALS: { COUNT: 3, GRACE_DAYS: 4, DECISION_MIN_DAYS: 1.05,
              DECISION_MAX_DAYS: 2.0, MAX_PARTIES: 10,
              AGENTS_PER_VILLAGE: 5, POP_CAP: 34 }
  };
  // Terrain codes
  SC.T = { GRASS: 0, FERTILE: 1, WATER: 2, SAND: 3 };
  // Resource node codes (sit on top of terrain)
  SC.N = { NONE: 0, TREE: 1, PINE: 2, STONE: 3, IRON: 4, GOLD: 5 };
})();
