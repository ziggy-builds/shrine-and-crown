/* SHRINE & CROWN — people.js  (Stage 4: happiness, rebellion, families)
   Every peasant is a person: age (1 in-game day = 1 year), 2 personal
   traits, a home, family links, needs (food / shelter / safety),
   happiness, loyalty to the king, and health. Unhappy people complain,
   refuse work, leave, and — if unrest stays at boiling point — march on
   the town hall and depose the king. Succession (rebellion or the king's
   death) crowns a new ruler with new traits; the chronicle remembers.
   v1.5: faster family growth (adult at 12, quicker pairing/births,
   hopeful immigration when roofs+food allow) and a causes-based unrest
   model — state.unrestCauses = [{label, value}] explains the number,
   so a content village still grumbles a little (10-35 after shocks)
   instead of sitting pinned at 0, while cruel/neglectful rule can
   still boil over. Pure logic: browser + Node. Loaded after king.js,
   before prayer.js; movement/task execution lives in ai.js, which
   asks this module who is able and willing to work. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};
  var CFG = SC.CFG;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function log(state, msg, kind) { SC.economy.log(state, msg, kind || 'people'); }
  function hasKing(state, id) { return SC.king.has(state.king, id); }
  function hasTrait(p, id) { return p.personTraits && p.personTraits.indexOf(id) >= 0; }
  // v1.5 growth tuning lives here so it ships without a config change;
  // parent may mirror ADULT_AGE=12 / BIRTH_COOLDOWN_DAYS=2.0 into
  // CFG.PEOPLE (economy mouths + render child-sprite still read CFG).
  var ADULT_AGE = 12;
  var BIRTH_COOLDOWN_DAYS = 2.0;
  var BIRTH_CHECK_SECONDS = 5;
  function adultAge() {
    return Math.min(ADULT_AGE, CFG.PEOPLE.ADULT_AGE || ADULT_AGE);
  }

  // ---------- personal traits ----------
  // pace: work/move speed. happy: flat happiness. loyal: flat loyalty.
  // birth: family-formation multiplier. resist: disease resistance.
  var PERSON_TRAITS = {
    hardy:      { name: 'Hardy', icon: '💪', desc: 'Works fast, shrugs off sickness and hunger.',
                  pace: 1.10, happy: 3, resist: 0.55 },
    frail:      { name: 'Frail', icon: '🍂', desc: 'Slower, sickens easily, feels hardship keenly.',
                  pace: 0.90, happy: -4, resist: 1.6 },
    cheerful:   { name: 'Cheerful', icon: '😊', desc: 'Sunny by nature; hard to keep down.',
                  happy: 9, loyal: 3 },
    gloomy:     { name: 'Gloomy', icon: '🌧️', desc: 'Expects the worst, and often finds it.',
                  happy: -9, loyal: -3 },
    devout:     { name: 'Devout', icon: '🙏', desc: 'The shrine comforts them; a pious king earns their love.',
                  happy: 3, loyal: 4 },
    sceptical:  { name: 'Sceptical', icon: '🤨', desc: 'Believes in full bellies, not crowns or gods.',
                  happy: -2, loyal: -7 },
    loyal:      { name: 'Loyal', icon: '🛡️', desc: 'Stands by the king through thick and thin.',
                  loyal: 15, happy: 2 },
    rebellious: { name: 'Rebellious', icon: '✊', desc: 'First to grumble, first to down tools.',
                  loyal: -16, happy: -5 },
    familyminded:{ name: 'Family-minded', icon: '❤️', desc: 'Wants a partner, children, a full house.',
                  birth: 1.8, happy: 2 },
    solitary:   { name: 'Solitary', icon: '🦉', desc: 'Prefers quiet corners to crowded roofs.',
                  birth: 0.35, happy: 1 }
  };
  var PERSON_TRAIT_IDS = Object.keys(PERSON_TRAITS);
  var PERSON_OPPOSITES = [['hardy', 'frail'], ['cheerful', 'gloomy'],
                          ['devout', 'sceptical'], ['loyal', 'rebellious'],
                          ['familyminded', 'solitary']];

  function rollPersonTraits(rng, inheritFrom) {
    var ids = [];
    if (inheritFrom && inheritFrom.length && rng.chance(0.45)) {
      ids.push(rng.pick(inheritFrom));
    }
    var pool = rng.shuffle(PERSON_TRAIT_IDS.slice());
    for (var i = 0; i < pool.length && ids.length < 2; i++) {
      var id = pool[i];
      if (ids.indexOf(id) >= 0) continue;
      var clash = PERSON_OPPOSITES.some(function (pr) {
        return (pr[0] === id && ids.indexOf(pr[1]) >= 0) ||
               (pr[1] === id && ids.indexOf(pr[0]) >= 0);
      });
      if (!clash) ids.push(id);
    }
    return ids;
  }
  function traitMod(p, key, fallback) {
    var v = fallback;
    (p.personTraits || []).forEach(function (id) {
      var t = PERSON_TRAITS[id];
      if (t && t[key] !== undefined)
        v = (key === 'pace' || key === 'birth' || key === 'resist')
          ? v * t[key] : v + t[key];
    });
    return v;
  }

  // ---------- state ----------
  function initState(state) {
    state.village = {
      unrest: 4, avgHappiness: 68, avgLoyalty: 62, safety: 58,
      unrestLevel: 0,          // 0 calm, 1 grumbling, 2 complaints, 3 plotting, 4 ultimatum
      morale: 0,               // decaying village mood modifier (events/feasts)
      loyaltyMod: 0,           // decaying loyalty modifier (crackdowns, feasts)
      trauma: 0,               // decaying safety shock (bandits/fire/disease)
      eventShock: 0,           // v1.5 slower unrest shock from big events
      warWeariness: 0,         // v1.5 builds while at war / threatened
      crackdownUntil: 0, feastUntil: 0,
      rebellionT: 0, rebellion: null, // {phase:'marching', t}
      successions: 0, checkT: 0, pairT: 3, birthT: 5,
      immigrateT: CFG.DAY_SECONDS * 1.1, lastUnrestPrayerAt: -999
    };
    state.unrestCauses = [];   // v1.5 [{label, value}] for the UI
    state.warWeariness = 0;
    state.chronicle = [{
      name: state.king.name, traits: state.king.traits.slice(),
      fromDay: 1, toDay: null, end: 'reigning'
    }];
    state.graves = [];
    state.banner = null;       // {text, kind, until} — event/warning banner
    state.ping = null;         // minimap ping {x, y, until}
    state.eventMods = { yieldMul: 1, paceMul: 1, foodUseMul: 1 };
    state.season = 'Spring';
    if (!state.stats.births) {
      state.stats.births = 0; state.stats.deaths = 0; state.stats.left = 0;
      state.stats.complaints = 0; state.stats.refusals = 0;
      state.stats.rebellions = 0; state.stats.events = 0;
      state.stats.joined = 0;
    }
    state.peasants.forEach(function (p, i) { initPerson(state, p, i); });
    if (state.king.age === undefined)
      state.king.age = 26 + (SC.rng.hashSeed(state.seed + ':kingage') % 16);
    state.king.health = 92;
    assignHomes(state);
    computeAverages(state);
    unrestCauses(state);
    return state.village;
  }

  // Old saves lack the v1.5 village fields; fill defaults in place
  // (snapshot-friendly plain numbers/arrays only).
  function ensureVillage(state) {
    var v = state.village;
    if (!v) return null;
    if (v.eventShock === undefined) v.eventShock = 0;
    if (v.warWeariness === undefined)
      v.warWeariness = state.warWeariness || 0;
    if (v.immigrateT === undefined) v.immigrateT = CFG.DAY_SECONDS;
    if (v.lastUnrestPrayerAt === undefined) v.lastUnrestPrayerAt = -999;
    if (!state.unrestCauses) state.unrestCauses = v.unrestCauses || [];
    state.warWeariness = v.warWeariness;
    return v;
  }

  function initPerson(state, p, i) {
    var rng = state.rng;
    if (p.age === undefined) p.age = rng.int(19, 38);
    if (!p.personTraits) p.personTraits = rollPersonTraits(rng);
    p.homeId = null; p.partnerId = null; p.childrenIds = [];
    p.parentIds = p.parentIds || [];
    p.needs = { food: 80, shelter: 80, safety: 60 };
    p.happiness = 66 + traitMod(p, 'happy', 0);
    p.loyalty = 60 + traitMod(p, 'loyal', 0);
    p.health = clamp(88 + (hasTrait(p, 'hardy') ? 8 : hasTrait(p, 'frail') ? -10 : 0) +
                     rng.range(-5, 5), 30, 100);
    p.hunger = 10;
    p.sick = false; p.sickT = 0;
    p.status = 'content'; p.statusIcon = '';
    p.happinessReason = 'Settling into village life';
    p.complainT = 0; p.leaveT = 0; p.lastComplainLogAt = -999;
    p.birthCooldownUntil = 0; p.griefUntil = 0; p.fleeUntil = 0;
    p.paceMul = traitMod(p, 'pace', 1);
    return p;
  }

  function personById(state, id) {
    if (id === null || id === undefined) return null;
    if (state.king && state.king.id === id) return state.king;
    return state.peasants.filter(function (p) { return p.id === id; })[0] || null;
  }
  function isAdult(p) { return p.age >= adultAge(); }
  function isChild(p) { return !p.isKing && p.age < adultAge(); }
  function ableToWork(p) {
    return !p.isKing && isAdult(p) && !p.sick && !p.leaving &&
           p.status !== 'refusing' && p.status !== 'marching';
  }

  // ---------- homes ----------
  function houses(state) {
    return state.buildings.filter(function (b) {
      return b.type === 'house' && b.done && (b.hp === undefined || b.hp > 40);
    });
  }
  function assignHomes(state) {
    var hs = houses(state);
    var load = {};
    hs.forEach(function (h) { load[h.id] = 0; });
    var placed = {};
    function place(unit) {
      // Prefer the unit's current home if the whole family fits there.
      var want = null;
      unit.forEach(function (p) {
        if (!want && p.homeId && load[p.homeId] !== undefined) want = p.homeId;
      });
      var target = null;
      if (want && load[want] + unit.length <= 4) target = want;
      if (!target) {
        var fit = hs.filter(function (h) { return load[h.id] + unit.length <= 4; })
                    .sort(function (a, b) { return load[a.id] - load[b.id]; })[0];
        if (fit) target = fit.id;
      }
      unit.forEach(function (p) {
        if (target && load[target] < 4) { p.homeId = target; load[target]++; }
        else {
          var any = hs.filter(function (h) { return load[h.id] < 4; })
                      .sort(function (a, b) { return load[a.id] - load[b.id]; })[0];
          if (any) { p.homeId = any.id; load[any.id]++; }
          else p.homeId = null;
        }
        placed[p.id] = 1;
      });
    }
    // Couples (with their children) first, then lone parents+children,
    // then singles — families share a roof whenever one fits.
    state.peasants.forEach(function (p) {
      if (placed[p.id] || !p.partnerId) return;
      var partner = personById(state, p.partnerId);
      if (!partner || partner.isKing) return;
      var unit = [p, partner];
      p.childrenIds.concat(partner.childrenIds).forEach(function (id) {
        var c = personById(state, id);
        if (c && !placed[c.id] && unit.indexOf(c) < 0) unit.push(c);
      });
      place(unit);
    });
    state.peasants.forEach(function (p) {
      if (placed[p.id]) return;
      var unit = [p];
      p.childrenIds.forEach(function (id) {
        var c = personById(state, id);
        if (c && !placed[c.id]) unit.push(c);
      });
      place(unit);
    });
  }
  function homeBuilding(state, p) {
    return state.buildings.filter(function (b) { return b.id === p.homeId; })[0] || null;
  }

  // ---------- happiness / loyalty ----------
  function foodDays(state) {
    var pop = SC.economy.population(state);
    return state.stock.food / Math.max(1, pop * CFG.EAT_PER_PERSON_DAY);
  }
  function computeSafety(state) {
    var towers = state.buildings.filter(function (b) {
      return b.type === 'watchtower' && b.done;
    }).length;
    var v = state.village;
    var militia = state.peasants.filter(function (q) { return q.militia; }).length;
    var threat = state.diplomacy ? state.diplomacy.threatLevel : 0;
    var safety = 54 + Math.min(26, towers * 13) +
      (SC.walls ? SC.walls.safetyAdd(state, 0) : 0) + // v1.4 ring
      Math.min(18, militia * 3.2) +
      (SC.buildings.has(state, 0, 'barracks') ? 5 : 0) +
      Math.min(6, SC.buildings.working(state, 0, 'well') * 3) - threat * 17 -
      (v ? v.trauma : 0) -
      (SC.events && SC.events.hasActive(state, 'bandits') ? 22 : 0) -
      (SC.events && SC.events.hasActive(state, 'disease') ? 8 : 0) -
      (SC.events && SC.events.hasActive(state, 'fire') ? 12 : 0) -
      // v1.5 tiered events (guarded: hasActive is false for old saves
      // and for kinds a future build might rename).
      (SC.events && SC.events.hasActive(state, 'wolf_pack') ? 14 : 0) -
      (SC.events && SC.events.hasActive(state, 'warlord_horde') ? 26 : 0) -
      (SC.events && SC.events.hasActive(state, 'great_plague') ? 12 : 0) -
      (SC.events && SC.events.hasActive(state, 'earthquake') ? 10 : 0) -
      (SC.events && SC.events.hasActive(state, 'flood') ? 6 : 0) -
      (SC.events && SC.events.hasActive(state, 'great_flood') ? 9 : 0) -
      (SC.events && SC.events.hasActive(state, 'comet_omen') ? 4 : 0) +
      (SC.events && SC.events.hasActive(state, 'golden_age') ? 6 : 0) +
      (SC.events && SC.events.hasActive(state, 'royal_envoy') ? 4 : 0);
    return clamp(safety, 4, 96);
  }
  function kingNatureHappiness(state, p) {
    var sum = 0;
    if (hasKing(state, 'kind')) sum += 6;
    if (hasKing(state, 'generous')) sum += 5;
    if (hasKing(state, 'cruel')) sum -= 13;
    if (hasKing(state, 'greedy')) sum -= 5;
    if (hasKing(state, 'warlike')) sum -= 2;
    if (hasKing(state, 'paranoid')) sum -= 3;
    if (hasKing(state, 'industrious')) sum -= 2;
    if (hasKing(state, 'stubborn')) sum -= 2;
    if (hasKing(state, 'ambitious')) sum -= 2;
    if (hasKing(state, 'cautious')) sum += 2;
    if (hasKing(state, 'lazy')) sum += 2;
    if (hasKing(state, 'pious')) sum += hasTrait(p, 'devout') ? 7 : 2;
    return sum;
  }
  function happinessTarget(state, p) {
    var v = state.village, pop = SC.economy.population(state);
    var housing = SC.economy.housingCap(state);
    var parts = [];
    var total = 44;
    var fd = foodDays(state);
    var foodPart = fd >= 3 ? 11 : fd >= 2 ? 7 : fd >= 1 ? 1 : fd >= 0.45 ? -12 : -28;
    if (p.hunger > 65) foodPart -= 10;
    parts.push([foodPart, foodPart >= 0 ? 'Full stores' : 'Hungry — the stores are thin']);
    var shelterPart = p.homeId ? 6 : -23;
    if (pop > housing) shelterPart -= 9;
    if (hasTrait(p, 'solitary') && pop > housing * 0.85) shelterPart -= 4;
    parts.push([shelterPart, shelterPart >= 0 ? 'A roof of their own'
                                               : 'No roof — homeless or overcrowded']);
    var safetyPart = Math.round((v.safety - 55) * 0.22);
    parts.push([safetyPart, safetyPart >= 0 ? 'Feels safe behind the watch'
                                            : 'Afraid — the wilds feel close']);
    var pace = state.king.mods.pace;
    var workPart = Math.round((1 - pace) * 26) +
                   Math.round(state.king.mods.restBreak * 12);
    if (state.time < state.celebrateUntil) workPart += 6;
    if (state.time < v.feastUntil) workPart += 6;
    parts.push([workPart, workPart >= 0 ? 'Rest is allowed here'
                                        : 'Driven hard, rest is rare']);
    var kingPart = kingNatureHappiness(state, p);
    parts.push([kingPart, kingPart >= 0 ? 'Content under this king'
                                        : 'Fears and resents the king']);
    var familyPart = 0;
    if (p.partnerId && personById(state, p.partnerId)) familyPart += 4;
    if (p.childrenIds.some(function (id) { return personById(state, id); })) familyPart += 3;
    if (isChild(p) && p.parentIds.some(function (id) { return personById(state, id); }))
      familyPart += 6;
    if (hasTrait(p, 'familyminded') && !p.partnerId && isAdult(p)) familyPart -= 4;
    parts.push([familyPart, familyPart >= 0 ? 'Family close by' : 'Lonely for a family']);
    var traitPart = traitMod(p, 'happy', 0);
    parts.push([traitPart, traitPart >= 0 ? 'Sunny by nature' : 'Gloomy by nature']);
    var healthPart = Math.round((p.health - 82) * 0.22) + (p.sick ? -16 : 0);
    parts.push([healthPart, p.sick ? 'Sick and suffering'
                             : healthPart >= 0 ? 'Healthy' : 'Poorly']);
    var amenityPart = SC.buildings.effects(state, 0).happiness;
    if (amenityPart) parts.push([amenityPart,
      SC.buildings.has(state, 0, 'tavern')
        ? 'Ale and laughter at the tavern' : 'Clean well-water nearby']);
    var moralePart = Math.round(v.morale);
    if (state.time < p.griefUntil) moralePart -= 14;
    parts.push([moralePart, moralePart >= 0 ? 'Village spirits are high'
                                            : 'Grief and hard times']);
    parts.forEach(function (pr) { total += pr[0]; });
    parts.sort(function (a, b) { return Math.abs(b[0]) - Math.abs(a[0]); });
    return { value: clamp(total, 2, 98), reason: parts[0][1] };
  }
  function loyaltyTarget(state, p) {
    var v = state.village;
    var total = 52 + (p.happiness - 55) * 0.45 + traitMod(p, 'loyal', 0) +
                v.loyaltyMod;
    if (hasKing(state, 'kind')) total += 7;
    if (hasKing(state, 'generous')) total += 5;
    if (hasKing(state, 'cruel')) total -= 16;
    if (hasKing(state, 'greedy')) total -= 6;
    if (hasKing(state, 'pious') && hasTrait(p, 'devout')) total += 8;
    if (state.time < v.feastUntil) total += 5;
    if (state.time < v.crackdownUntil) total -= 9;
    if (p.status === 'refusing') total -= 6;
    return clamp(total, 0, 100);
  }
  function computeAverages(state) {
    var v = state.village;
    var adults = state.peasants.filter(isAdult);
    var pool = adults.length ? adults : state.peasants;
    if (!pool.length) { v.avgHappiness = 50; v.avgLoyalty = 50; return; }
    v.avgHappiness = pool.reduce(function (s, p) { return s + p.happiness; }, 0) / pool.length;
    v.avgLoyalty = pool.reduce(function (s, p) { return s + p.loyalty; }, 0) / pool.length;
    v.safety = computeSafety(state);
  }

  // ---------- unrest ----------
  var UNREST_LEVELS = [
    { at: 0,  name: 'calm' },
    { at: 25, name: 'grumbling' },
    { at: 45, name: 'open complaints' },
    { at: 65, name: 'whispers of plotting' },
    { at: 82, name: 'ultimatum' }
  ];
  // v1.5 causes-based unrest. Every term is named and published on
  // state.unrestCauses (and village.unrestCauses) as [{label, value}]
  // sorted biggest-first, values rounded to 0.1; positive = pushes
  // unrest up, negative = relief. A content village rests around
  // 5-15 (everyday grievances + a little crowding/shock), a shock or
  // a hard season lifts it into the 20s-30s, and sustained misery
  // under a cruel/neglectful king can still reach the ultimatum.
  function unrestCauses(state) {
    var v = ensureVillage(state);
    if (!v) return [];
    var pop = SC.economy.population(state);
    var housing = SC.economy.housingCap(state);
    var fd = foodDays(state);
    var fx = SC.buildings.effects(state, 0);
    var causes = [];
    function add(label, value) {
      if (Math.abs(value) >= 0.45)
        causes.push({ label: label, value: Math.round(value * 10) / 10 });
    }
    add('Everyday grievances', 8);
    add('Unhappiness', Math.min(24, Math.max(0, (72 - v.avgHappiness)) * 0.75));
    add('Low loyalty', Math.min(18, Math.max(0, (62 - v.avgLoyalty)) * 0.6));
    add('Food shortage', fd < 0.45 ? 20 : fd < 1 ? 11 : fd < 1.8 ? 5 :
        fd < 2.6 ? 2 : 0);
    add('Overcrowding', pop > housing
      ? Math.min(20, 4 + (pop - housing) * 5)
      : (housing > 0 && pop >= housing - 1 ? 4
        : housing > 0 && pop >= housing - 3 ? 2 : 0));
    var pace = state.king.mods ? state.king.mods.pace : 1;
    add('Driven hard', pace > 1 ? Math.min(9, (pace - 1) * 36)
                                 : pace < 0.97 ? -2 : 0);
    var nature = 0;
    if (hasKing(state, 'cruel')) nature += 9;
    if (hasKing(state, 'greedy')) nature += 5;
    if (hasKing(state, 'warlike')) nature += 3;
    if (hasKing(state, 'paranoid')) nature += 3;
    if (hasKing(state, 'stubborn')) nature += 3;
    if (hasKing(state, 'industrious')) nature += 2;
    if (hasKing(state, 'kind')) nature -= 6;
    if (hasKing(state, 'generous')) nature -= 5;
    if (hasKing(state, 'pious')) nature -= 2;
    if (hasKing(state, 'lazy')) nature -= 2;
    add("The king's nature", nature);
    add('War weariness', clamp(v.warWeariness || 0, 0, 24));
    add('Recent shocks', Math.min(18, (v.eventShock || 0) +
        Math.max(0, v.trauma || 0) * 0.32));
    add('Fear for safety', v.safety < 45 ? (45 - v.safety) * 0.35 : 0);
    add('Sickness in the village',
        state.peasants.some(function (p) { return p.sick; }) ? 4 : 0);
    var relief = 0;
    relief -= fx.unrestEase || 0;              // tavern soothes
    if (fx.tavern) relief -= 2;
    if (fx.well) relief -= Math.min(3, fx.well * 1.5);
    if (state.time < state.celebrateUntil) relief -= 9;
    if (state.time < v.feastUntil) relief -= 13;
    relief -= Math.max(0, v.morale) * 0.3;
    // Relief is capped: taverns and good spirits soften grievances,
    // they do not erase them (unrest must not pin at 0).
    add('Amenities & good spirits', Math.max(-9, relief));
    if (state.time < v.crackdownUntil)
      add('Fear of the guard', -16); // quiet streets, cold hearts
    causes.sort(function (a, b) { return b.value - a.value; });
    state.unrestCauses = causes;
    v.unrestCauses = causes;
    return causes;
  }
  function unrestTarget(state) {
    var total = 0;
    unrestCauses(state).forEach(function (c) { total += c.value; });
    return clamp(total, 0, 100);
  }
  function setBanner(state, text, kind, seconds) {
    state.banner = { text: text, kind: kind || 'event',
                     until: state.time + (seconds || 14) };
  }
  function updateUnrest(state, dt) {
    var v = ensureVillage(state);
    if (!v || v.rebellion) return; // the march decides it now
    var target = unrestTarget(state);
    // v1.5 fair ladder: unrest climbs a little slower than it falls,
    // and slower still near the top, so warnings (25/45/65/82) and a
    // prayer have time to matter; real fixes still bite fast.
    // ~18/day climb, ~31/day fall (day = 90s): the ladder gives
    // days of warning, not seconds.
    var rate = target > v.unrest ? 0.09 : 0.16;
    if (target > v.unrest && v.unrest > 82) rate *= 0.35;
    else if (target > v.unrest && v.unrest > 72) rate *= 0.55;
    v.unrest += clamp(target - v.unrest, -rate * dt * 2.2, rate * dt * 2.2);
    if (v.unrestFloor && state.time < v.unrestFloorUntil)
      v.unrest = Math.max(v.unrest, v.unrestFloor);
    v.unrest = clamp(v.unrest, 0, 100);
    var level = 0;
    UNREST_LEVELS.forEach(function (l, i) { if (v.unrest >= l.at) level = i; });
    if (level > v.unrestLevel) {
      for (var i = v.unrestLevel + 1; i <= level; i++) {
        var msgs = {
          1: '💬 Grumbling spreads through the village — happiness is slipping.',
          2: '💬 Open complaints! People are naming the king in their anger.',
          3: '🤫 Whispers of plotting. Loyalty is cracking — the king must act.',
          4: '✊ ULTIMATUM: the people demand change, or the crown falls.'
        };
        log(state, msgs[i] + ' (Unrest ' + Math.round(v.unrest) + ')', 'unrest');
        if (i >= 2) setBanner(state, msgs[i], 'unrest', 16);
      }
      if (level >= 3 && SC.prayer && SC.prayer.requestPrayer &&
          SC.prayer.requestPrayer(state, 'unrest', level >= 4))
        v.lastUnrestPrayerAt = state.time;
    }
    // Still at ultimatum a day later: he prays again rather than the
    // warning going stale (prayer cooldown still caps the rate).
    if (level >= 4 && SC.prayer && SC.prayer.requestPrayer &&
        state.time - (v.lastUnrestPrayerAt || -999) > CFG.DAY_SECONDS &&
        SC.prayer.requestPrayer(state, 'unrest', true))
      v.lastUnrestPrayerAt = state.time;
    v.unrestLevel = level;
    // Rebellion: boiling unrest sustained. v1.5: 94+ for ~20s (was
    // 90+ for 9s) — the ultimatum must be ignored, not just touched,
    // and a king who finally acts (or counsel that lands) can save
    // the crown at the brink.
    if (v.unrest >= 94) {
      v.rebellionT += dt;
      if (v.rebellionT >= 20) startRebellion(state);
    } else {
      v.rebellionT = Math.max(0, v.rebellionT - dt * 1.6);
    }
  }

  // Test/debug hook: set unrest directly, logging threshold crossings.
  function setUnrest(state, n) {
    var v = ensureVillage(state);
    v.unrest = clamp(n, 0, 100);
    unrestCauses(state); // keep the UI breakdown fresh
    // Sustain briefly so a forced crisis can actually boil over.
    v.unrestFloor = v.unrest;
    v.unrestFloorUntil = state.time + 25;
    var level = 0;
    UNREST_LEVELS.forEach(function (l, i) { if (v.unrest >= l.at) level = i; });
    if (level > v.unrestLevel) {
      var msgs = {
        1: '💬 Grumbling spreads through the village — happiness is slipping.',
        2: '💬 Open complaints! People are naming the king in their anger.',
        3: '🤫 Whispers of plotting. Loyalty is cracking — the king must act.',
        4: '✊ ULTIMATUM: the people demand change, or the crown falls.'
      };
      for (var i = v.unrestLevel + 1; i <= level; i++) {
        log(state, msgs[i] + ' (Unrest ' + Math.round(v.unrest) + ')', 'unrest');
        if (i >= 2) setBanner(state, msgs[i], 'unrest', 16);
      }
    }
    v.unrestLevel = level;
    return v.unrest;
  }

  // ---------- behaviour ladder ----------
  var COMPLAINTS = [
    '“We work, we hunger, and the king feasts on our backs.”',
    '“My children ask why the stores are empty. What do I tell them?”',
    '“No rest, no thanks. Does the king even see us?”',
    '“We built this village. Perhaps we can unbuild a king.”',
    '“The god watches. Surely the god sees how we are treated.”'
  ];
  function updateStatus(state, p, dt) {
    if (p.leaving || p.status === 'marching') return;
    var v = state.village;
    var miserable = p.happiness < 30 || p.loyalty < 22;
    var unhappy = p.happiness < 43 || p.loyalty < 36;
    if (p.sick) { p.status = 'sick'; p.statusIcon = '🤒'; }
    else if (isChild(p)) { p.status = 'child'; p.statusIcon = ''; }
    else if (miserable) {
      if (p.status !== 'refusing') {
        if (p.status !== 'complaining') state.stats.complaints++;
        p.status = 'refusing'; p.statusIcon = '✊';
        state.stats.refusals++;
        log(state, '✊ ' + p.name + ' downs tools and refuses to work — ' +
          p.happinessReason.toLowerCase() + '.', 'unrest');
        p.task = null; p.carry = null; p.waitT = 0;
        p.idleReason = 'refusing to work until things improve';
        v.loyaltyMod -= 0.6;
      }
    } else if (p.status === 'refusing' && p.happiness > 39 && p.loyalty > 31) {
      p.status = 'content'; p.statusIcon = '';
      log(state, p.name + ' picks up their tools again. Things are improving.', 'people');
    } else if (unhappy) {
      if (p.status !== 'complaining') {
        p.status = 'complaining'; p.statusIcon = '💬';
        state.stats.complaints++;
      }
      if (state.time - p.lastComplainLogAt > 55 &&
          state.rng.chance(0.5)) {
        p.lastComplainLogAt = state.time;
        log(state, '💬 ' + p.name + ' complains: ' +
          state.rng.pick(COMPLAINTS), 'unrest');
      }
    } else if (v.unrest >= 65 && p.loyalty < 38 && isAdult(p)) {
      p.status = 'plotting'; p.statusIcon = '🤫';
    } else {
      p.status = 'content'; p.statusIcon = '';
    }
    // Leaving: sustained misery with no hope of change.
    if (isAdult(p) && p.happiness < 21 && p.loyalty < 16 && v.unrest < 82 &&
        (v.unrest > 52 || foodDays(state) < 0.45)) {
      p.leaveT += dt;
      // One departure at a time: exodus is a trickle, plotting is the flood.
      if (p.leaveT > 38 && state.peasants.length > 4 &&
          state.time - (v.lastLeaveAt || -999) > 55) {
        v.lastLeaveAt = state.time;
        startLeaving(state, p);
      }
    } else {
      p.leaveT = Math.max(0, p.leaveT - dt);
    }
  }
  function startLeaving(state, p) {
    p.leaving = true; p.status = 'leaving'; p.statusIcon = '🧳';
    p.task = null; p.carry = null; p.job = 'Leaving';
    p.idleReason = 'leaving the village for good';
    state.stats.left++;
    log(state, '🧳 ' + p.name + ' has had enough and leaves the village, ' +
      'seeking a kinder ruler elsewhere.', 'unrest');
    var partner = personById(state, p.partnerId);
    if (partner) { partner.griefUntil = state.time + CFG.DAY_SECONDS * 1.5;
                   partner.partnerId = null; }
    p.partnerId = null;
  }
  function removePerson(state, p, cause) {
    var i = state.peasants.indexOf(p);
    if (i >= 0) state.peasants.splice(i, 1);
    state.buildings.forEach(function (b) {
      if (b.builderId === p.id) b.builderId = null;
    });
    var partner = personById(state, p.partnerId);
    if (partner) partner.partnerId = null;
    assignHomes(state);
  }

  // ---------- families ----------
  function tryPairing(state) {
    // v1.5: up to two new households per check, and people pair up
    // even when merely content (happiness > 38, was 42).
    var made = 0;
    for (var attempt = 0; attempt < 2; attempt++) {
      var singles = state.peasants.filter(function (p) {
        return isAdult(p) && p.age <= 46 && !p.partnerId && !p.leaving &&
               p.happiness > 38;
      });
      if (singles.length < 2) break;
      var a = singles[0], paired = false;
      for (var i = 1; i < singles.length; i++) {
        var b = singles[i];
        if (a.parentIds.indexOf(b.id) >= 0 || b.parentIds.indexOf(a.id) >= 0) continue;
        if (a.parentIds.length && b.parentIds.length &&
            a.parentIds.some(function (id) { return b.parentIds.indexOf(id) >= 0; }))
          continue; // no siblings
        var chance = 0.65 * traitMod(a, 'birth', 1) * traitMod(b, 'birth', 1);
        if (!state.rng.chance(clamp(chance, 0.04, 0.92))) continue;
        a.partnerId = b.id; b.partnerId = a.id;
        log(state, '❤️ ' + a.name + ' and ' + b.name +
          ' have paired up — a new household begins.', 'people');
        paired = true; made++;
        break;
      }
      if (!paired) break;
    }
    if (made) assignHomes(state);
    return made;
  }
  function tryBirths(state) {
    var pop = SC.economy.population(state);
    var housing = SC.economy.housingCap(state);
    if (pop >= CFG.PEOPLE.POP_CAP || pop >= housing + 2) return;
    if (foodDays(state) < 0.85) return; // hungry villages pause, not stop
    // Housing pressure stays real: a full village still has babies,
    // just far fewer — and overcrowding feeds unrest until roofs rise.
    var spare = housing - pop;
    var crowdFactor = spare >= 2 ? 1 : spare === 1 ? 0.8 :
                      spare === 0 ? 0.45 : 0.25;
    var golden = state.eventMods && state.eventMods.birthMul
      ? state.eventMods.birthMul : 1;
    var couples = state.peasants.filter(function (p) {
      return p.partnerId && p.id < p.partnerId && isAdult(p) && p.age <= 43 &&
             !p.sick && !p.leaving;
    });
    for (var i = 0; i < couples.length; i++) {
      var a = couples[i], b = personById(state, a.partnerId);
      if (!b || b.age > 44 || b.sick) continue;
      if (!a.homeId || a.homeId !== b.homeId) continue;
      if ((a.happiness + b.happiness) / 2 < 44) continue;
      if (state.time < a.birthCooldownUntil) continue;
      // v1.5: ~0.42 births/couple/day when conditions are good
      // (was ~0.3), trait- and mood-scaled, crowding-damped.
      var moodFactor = clamp(((a.happiness + b.happiness) / 2 - 40) / 35, 0.12, 1.15) *
                       clamp(1 - state.village.unrest / 130, 0.25, 1);
      var perDay = 0.42 * traitMod(a, 'birth', 1) * traitMod(b, 'birth', 1) *
                   moodFactor * crowdFactor * golden;
      if (!state.rng.chance(clamp(
          perDay * BIRTH_CHECK_SECONDS / CFG.DAY_SECONDS, 0, 0.14))) continue;
      birth(state, a, b);
      return;
    }
  }
  // v1.5 hopeful immigration: a village with spare roofs, full
  // stores and a decent reputation draws a newcomer every day or
  // two. Crowding, hunger or high unrest shut the gate again.
  function tryImmigration(state) {
    var v = state.village;
    var pop = SC.economy.population(state);
    var housing = SC.economy.housingCap(state);
    if (pop >= CFG.PEOPLE.POP_CAP) return null;
    // A shrunken village with food and empty roofs draws refugees
    // even under a hard king — recovery is possible, not guaranteed.
    if (pop <= 6 && housing >= pop && foodDays(state) > 1.2 &&
        v.unrest < 72 && state.rng.chance(0.55)) {
      var rp = addTraveler(state);
      log(state, '🧭 Refugees reach the shrine road — ' + rp.name +
        ' begs shelter, and the village takes them in.', 'people');
      return rp;
    }
    if (housing - pop < 2 || foodDays(state) < 1.8) return null;
    if (v.avgHappiness < 52 || v.unrest > 42) return null;
    var chance = 0.30 + (SC.buildings.has(state, 0, 'tavern') ? 0.14 : 0) +
                 (SC.buildings.has(state, 0, 'market') ? 0.10 : 0) +
                 clamp((v.avgHappiness - 60) / 150, 0, 0.16);
    if (!state.rng.chance(chance)) return null;
    var p = addTraveler(state);
    log(state, '🧭 Word of a thriving village spreads — ' + p.name +
      ' arrives seeking a home, and finds roof and welcome.', 'people');
    v.morale = clamp(v.morale + 2, -25, 25);
    return p;
  }
  function birth(state, a, b) {
    var rng = state.rng;
    var used = state.peasants.map(function (p) { return p.name; })
      .concat([state.king.firstName]);
    var name = SC.names.peasant(rng, used);
    var home = homeBuilding(state, a);
    var c = home ? SC.economy.tileCenter(home.x + 1, home.y + home.h)
                 : { x: a.x, y: a.y };
    var child = {
      id: state.nextId++, name: name, isKing: false,
      sprite: 'peasant' + (1 + rng.int(0, 2)),
      x: c.x, y: c.y, path: null, pathI: 0,
      speed: CFG.PEASANT_SPEED * 0.82,
      job: 'Child', task: null, carry: null, workT: 0,
      waitT: rng.range(0.5, 2), idleReason: 'playing near home',
      bob: rng.range(0, 6.28), facing: 1, moving: false, age: 0,
      parentIds: [a.id, b.id]
    };
    initPerson(state, child);
    child.age = 0; child.happiness = 74; child.loyalty = 62;
    child.personTraits = rollPersonTraits(rng,
      a.personTraits.concat(b.personTraits));
    child.paceMul = traitMod(child, 'pace', 1);
    child.homeId = a.homeId;
    a.childrenIds.push(child.id); b.childrenIds.push(child.id);
    var cool = state.time + CFG.DAY_SECONDS *
      Math.min(BIRTH_COOLDOWN_DAYS, CFG.PEOPLE.BIRTH_COOLDOWN_DAYS || 99);
    a.birthCooldownUntil = cool; b.birthCooldownUntil = cool;
    state.peasants.push(child);
    state.stats.births++;
    if (SC.sound) SC.sound.play('birth');
    state.village.morale = clamp(state.village.morale + 3, -25, 25);
    log(state, '👶 A child is born to ' + a.name + ' and ' + b.name +
      ' — welcome, little ' + name + '. Population ' +
      SC.economy.population(state) + '.', 'people');
    assignHomes(state);
    return child;
  }
  function addTraveler(state, opts) {
    opts = opts || {};
    var rng = state.rng;
    var used = state.peasants.map(function (p) { return p.name; })
      .concat([state.king.firstName]);
    var s = state.map.start;
    var edge = SC.economy.tileCenter(
      clamp(s.x + rng.int(-26, 26), 2, state.map.w - 3),
      clamp(s.y + rng.int(18, 26), 2, state.map.h - 3));
    var p = {
      id: state.nextId++, name: opts.name || SC.names.peasant(rng, used),
      isKing: false, sprite: 'peasant' + (1 + rng.int(0, 2)),
      x: edge.x, y: edge.y, path: null, pathI: 0,
      speed: CFG.PEASANT_SPEED * rng.range(0.92, 1.08),
      job: 'Newcomer', task: null, carry: null, workT: 0, waitT: 0.5,
      idleReason: 'just arrived in the village', bob: 0, facing: 1,
      moving: false, age: opts.age || rng.int(19, 36), parentIds: []
    };
    initPerson(state, p);
    p.age = opts.age || p.age;
    p.happiness = 62; p.loyalty = 52; // grateful, but unproven
    state.peasants.push(p);
    state.stats.joined++;
    assignHomes(state);
    return p;
  }

  // ---------- death ----------
  function killPerson(state, p, cause) {
    state.stats.deaths++;
    if (SC.sound) SC.sound.play('death');
    state.graves.push({ x: p.x, y: p.y, name: p.name, day: state.day });
    if (state.graves.length > 40) state.graves.shift();
    var partner = personById(state, p.partnerId);
    if (partner) partner.griefUntil = state.time + CFG.DAY_SECONDS * 2;
    p.childrenIds.forEach(function (id) {
      var c = personById(state, id);
      if (c) c.griefUntil = state.time + CFG.DAY_SECONDS * 2;
    });
    p.parentIds.forEach(function (id) {
      var par = personById(state, id);
      if (par) par.griefUntil = state.time + CFG.DAY_SECONDS * 2;
    });
    state.village.morale = clamp(state.village.morale - 5, -25, 25);
    if (cause === 'starvation' || cause === 'disease')
      state.village.loyaltyMod -= 3; // they blame the king a little
    log(state, '🪦 ' + p.name + ' has died (' + cause + '), aged ' +
      Math.floor(p.age) + '. The village mourns.', 'death');
    removePerson(state, p, cause);
  }
  function deathCheck(state, p, dt) {
    var perDay = 0;
    if (p.age > 58) perDay += (p.age - 58) * 0.012;
    if (p.age > 72) perDay += (p.age - 72) * 0.05;
    if (p.health < 22) perDay += (22 - p.health) * 0.02;
    if (p.hunger > 88) perDay += 0.10;
    if (p.sick && p.health < 38) perDay += (SC.research &&
      SC.research.has(state, 'herbalism')) ? 0.018 : 0.05;
    perDay *= traitMod(p, 'resist', 1);
    if (perDay > 0 && state.rng.chance(perDay * dt / CFG.DAY_SECONDS)) {
      var cause = p.hunger > 88 ? 'starvation'
                : p.sick ? 'disease'
                : p.age > 58 ? 'old age' : 'frailty';
      killPerson(state, p, cause);
      return true;
    }
    return false;
  }

  // ---------- rebellion & succession ----------
  function startRebellion(state) {
    var v = state.village;
    if (v.rebellion) return;
    v.rebellion = { phase: 'marching', t: 0 };
    state.stats.rebellions++;
    log(state, '✊ REBELLION! The people march on the town hall — ' +
      state.king.name + ' has pushed them too far.', 'unrest');
    setBanner(state, '✊ REBELLION — the people march on the town hall!', 'unrest', 20);
    state.peasants.forEach(function (p) {
      if (!isAdult(p) || p.leaving) return;
      p.status = 'marching'; p.statusIcon = '✊';
      p.task = null; p.carry = null; p.job = 'Rebelling';
      p.idleReason = 'marching on the town hall';
    });
    var th = state.buildings.filter(function (b) { return b.type === 'townhall'; })[0];
    if (th && SC.ai && SC.ai.kingGoToBuilding) {
      SC.ai.kingGoToBuilding(state, state.king, th);
      state.king.job = 'Facing the mob';
    }
    if (state.prayer && state.prayer.phase === 'going') {
      // No time for prayer now.
      state.prayer.phase = 'none'; state.prayer.pendingKind = null;
    }
  }
  function tickRebellion(state, dt) {
    var v = state.village;
    if (!v.rebellion) return;
    v.rebellion.t += dt;
    if (v.rebellion.t >= 13) {
      v.rebellion = null; v.rebellionT = 0;
      succession(state, 'deposed by rebellion');
    }
  }
  function succession(state, reason) {
    var v = state.village, old = state.king;
    var reign = state.chronicle[state.chronicle.length - 1];
    if (reign && reign.toDay === null) {
      reign.toDay = state.day; reign.end = reason;
      reign.days = Math.max(1, state.day - reign.fromDay + 1);
    }
    v.successions++;
    var nk = null, tries = 0;
    do {
      nk = SC.king.generate(state.seed + ':succ' + v.successions + ':' + tries);
      tries++;
    } while ((nk.firstName === old.firstName ||
              state.peasants.some(function (p) { return p.name === nk.firstName; })) &&
             tries < 12);
    var th = state.buildings.filter(function (b) { return b.type === 'townhall'; })[0];
    var c = th ? SC.economy.tileCenter(th.x + 1, th.y + th.h)
               : { x: old.x, y: old.y };
    nk.id = state.nextId++; nk.isKing = true; nk.sprite = 'king';
    nk.x = c.x; nk.y = c.y; nk.path = null; nk.pathI = 0;
    nk.speed = CFG.KING_SPEED; nk.job = 'Ruling'; nk.task = null;
    nk.carry = null; nk.waitT = 2; nk.bob = 0; nk.facing = 1; nk.moving = false;
    nk.age = 24 + (SC.rng.hashSeed(state.seed + ':succage' + v.successions) % 15);
    nk.health = 92; nk.rulingSinceDay = state.day;
    state.king = nk;
    state.celebrateUntil = 0;
    // New king, new relationship: faith is his own; trust in your counsel
    // halves toward neutral (the village remembers you, he does not yet);
    // influence axes reset — they were written on the old king's soul.
    if (state.prayer) {
      var p = state.prayer;
      p.trust = 50 + (p.trust - 50) / 2;
      p.axes = { mercy: 0, war: 0, devotion: 0, wealth: 0, growth: 0 };
      p.judgements = []; p.boost = null; p.phase = 'none';
      p.current = null; p.pendingKind = null;
      p.nextPeriodicAt = state.time + CFG.DAY_SECONDS * 0.9;
      p.lastResolvedAt = state.time;
    }
    v.unrest = 12; v.unrestLevel = 0; v.rebellionT = 0; v.rebellion = null;
    v.unrestFloor = 0; v.unrestFloorUntil = 0;
    v.eventShock = Math.min(v.eventShock || 0, 4); // grief, not fury
    v.warWeariness = (v.warWeariness || 0) * 0.5;
    state.warWeariness = v.warWeariness;
    v.loyaltyMod = 0; v.morale = clamp(v.morale + 6, -25, 25);
    v.crackdownUntil = 0;
    state.peasants.forEach(function (pp) {
      if (pp.status === 'marching' || pp.status === 'refusing' ||
          pp.status === 'plotting') {
        pp.status = 'content'; pp.statusIcon = ''; pp.task = null;
        pp.idleReason = 'watching the new king';
      }
      pp.loyalty = clamp(pp.loyalty + (56 - pp.loyalty) * 0.55, 0, 100);
      pp.leaveT = 0;
    });
    state.chronicle.push({
      name: nk.name, traits: nk.traits.slice(),
      fromDay: state.day, toDay: null, end: 'reigning'
    });
    var verb = reason === 'deposed by rebellion'
      ? old.name + ' is deposed and exiled. '
      : old.name + ' has died (' + reason + '). ';
    log(state, '👑 ' + verb + nk.name + ' takes the throne — ' +
      SC.king.traitNames(nk).join(', ') + '. A new reign begins.', 'god');
    setBanner(state, '👑 ' + nk.name + ' takes the throne — ' +
      SC.king.traitNames(nk).join(', ') + '.', 'god', 18);
    if (SC.ai && SC.ai.updateFog) SC.ai.updateFog(state, true);
    return nk;
  }
  function killKing(state, cause) {
    return succession(state, 'died of ' + (cause || 'old age'));
  }
  function syncChronicle(state) {
    // forceKing test hook re-crowns the sitting king; keep chronicle true.
    var reign = state.chronicle && state.chronicle[state.chronicle.length - 1];
    if (reign && reign.toDay === null) {
      reign.name = state.king.name;
      reign.traits = state.king.traits.slice();
    }
  }

  // ---------- main people tick ----------
  function tick(state, dt) {
    var v = ensureVillage(state);
    if (!v) return;
    var dayDt = dt / CFG.DAY_SECONDS;
    // Decaying village modifiers.
    v.morale += (0 - v.morale) * Math.min(1, dt * 0.006);
    v.loyaltyMod += (0 - v.loyaltyMod) * Math.min(1, dt * 0.005);
    v.trauma = Math.max(0, v.trauma - dt * 0.35);
    v.eventShock = Math.max(0, (v.eventShock || 0) - dt * 0.055);
    // War weariness: builds while the player is at war (or under
    // heavy threat), eases in peacetime. All diplomacy fields guarded
    // so old saves / partial states cannot crash the tick.
    var atWar = false, threat = 0;
    if (state.diplomacy) {
      threat = state.diplomacy.threatLevel || 0;
      var wars = state.diplomacy.wars || {};
      atWar = Object.keys(wars).some(function (k) {
        return k.indexOf('0-') === 0 && wars[k];
      });
    }
    if (atWar) v.warWeariness = clamp((v.warWeariness || 0) +
      dayDt * 5.5, 0, 24);
    else if (threat > 0.55) v.warWeariness = clamp(
      (v.warWeariness || 0) + dayDt * 1.8, 0, 24);
    else v.warWeariness = Math.max(0, (v.warWeariness || 0) - dayDt * 3.2);
    state.warWeariness = v.warWeariness;
    computeAverages(state);

    // The king ages too.
    if (state.king.age !== undefined) {
      state.king.age += dayDt;
      var kingDeathPerDay = state.king.age > 60
        ? (state.king.age - 60) * 0.02 : 0;
      if (kingDeathPerDay > 0 &&
          state.rng.chance(kingDeathPerDay * dayDt)) {
        succession(state, 'old age');
        return;
      }
    }

    var fd = foodDays(state);
    for (var i = state.peasants.length - 1; i >= 0; i--) {
      var p = state.peasants[i];
      var wasChild = isChild(p);
      p.age += dayDt;
      if (wasChild && isAdult(p)) {
        p.job = 'Idle'; p.task = null;
        log(state, '🎂 ' + p.name + ' has come of age and takes up work ' +
          'in the village.', 'people');
      }
      // Hunger: stores feed people; empty stores starve them slowly.
      if (state.stock.food > 1) p.hunger = clamp(p.hunger - dt * 1.4, 0, 100);
      else p.hunger = clamp(p.hunger + dt * 1.15, 0, 100);
      // Health drifts toward a personal baseline; sickness/starvation bite.
      var baseline = 88 + (hasTrait(p, 'hardy') ? 7 : hasTrait(p, 'frail') ? -9 : 0) -
                     Math.max(0, p.age - 55) * 0.7;
      p.health += (baseline - p.health) * Math.min(1, dt * 0.008);
      if (p.sick) {
        p.sickT -= dt;
        p.health -= dt * 0.55 * traitMod(p, 'resist', 1);
        if (p.sickT <= 0 && p.health > 30) {
          p.sick = false;
          log(state, p.name + ' has recovered from the sickness.', 'people');
        }
      }
      if (p.hunger > 75) p.health -= dt * 0.4;
      p.health = clamp(p.health, 0, 100);
      if (deathCheck(state, p, dt)) continue;
      // Needs (satisfaction 0-100) for display + reasons.
      p.needs.food = clamp(100 - p.hunger * 0.7 + (fd >= 2 ? 12 : fd < 0.5 ? -25 : 0), 0, 100);
      p.needs.shelter = p.homeId ? 88 : 18;
      p.needs.safety = clamp(v.safety + (hasTrait(p, 'hardy') ? 6 : 0), 0, 100);
      var target = happinessTarget(state, p);
      p.happinessReason = target.reason;
      p.happiness += (target.value - p.happiness) * Math.min(1, dt * 0.030);
      p.happiness = clamp(p.happiness, 0, 100);
      p.loyalty += (loyaltyTarget(state, p) - p.loyalty) * Math.min(1, dt * 0.016);
      p.loyalty = clamp(p.loyalty, 0, 100);
      updateStatus(state, p, dt);
    }
    computeAverages(state);
    updateUnrest(state, dt);
    tickRebellion(state, dt);

    v.pairT -= dt;
    if (v.pairT <= 0) { v.pairT = 3; tryPairing(state); }
    v.birthT -= dt;
    if (v.birthT <= 0) { v.birthT = BIRTH_CHECK_SECONDS; tryBirths(state); }
    v.immigrateT -= dt;
    if (v.immigrateT <= 0) {
      v.immigrateT = CFG.DAY_SECONDS * state.rng.range(1.6, 2.4);
      if (!v.rebellion) tryImmigration(state);
    }
    if (state.banner && state.time > state.banner.until) state.banner = null;
    if (state.ping && state.time > state.ping.until) state.ping = null;
  }

  function seasonOf(state) {
    return ['Spring', 'Summer', 'Autumn', 'Winter'][
      Math.floor((state.day - 1) / 4) % 4];
  }

  SC.people = {
    PERSON_TRAITS: PERSON_TRAITS, PERSON_TRAIT_IDS: PERSON_TRAIT_IDS,
    PERSON_OPPOSITES: PERSON_OPPOSITES,
    initState: initState, initPerson: initPerson, tick: tick,
    personById: personById, isAdult: isAdult, isChild: isChild,
    ableToWork: ableToWork, hasTrait: hasTrait, traitMod: traitMod,
    assignHomes: assignHomes, homeBuilding: homeBuilding,
    computeAverages: computeAverages, computeSafety: computeSafety,
    foodDays: foodDays, unrestTarget: unrestTarget,
    unrestCauses: unrestCauses, ensureVillage: ensureVillage,
    ADULT_AGE: ADULT_AGE, adultAge: adultAge,
    tryPairing: tryPairing, tryBirths: tryBirths,
    tryImmigration: tryImmigration,
    UNREST_LEVELS: UNREST_LEVELS,
    addTraveler: addTraveler, birth: birth, killPerson: killPerson,
    succession: succession, killKing: killKing, startRebellion: startRebellion,
    syncChronicle: syncChronicle, setBanner: setBanner, seasonOf: seasonOf,
    removePerson: removePerson, setUnrest: setUnrest
  };
})();
