/* SHRINE & CROWN — research.js  (Stage 6: research, the last spec gap)
   The king "decides what to build, gather, research…" — eight small
   technologies, chosen by his traits/goals/needs through the decree
   brain (king.js 'research' decree). A scholar studies at the town
   hall / shrine while the decree stands; progress is kept if the king
   changes his mind, and resumed when he returns to it. Rivals research
   too, in aggregate, and it moves their economy and strength.
   Every effect below is real and consumed elsewhere:
     crop_rotation  farm yield x1.35            (ai.js)
     masonry        building cost -20%, new buildings hp 130 (ai/economy)
     ironworking    militia strength up         (rivals.strengthOf)
     herbalism      disease shorter/weaker      (events.js, people.js)
     cartography    sight +2, scouts faster     (ai.js fog/path)
     theology       faith/trust gains up        (prayer.js, ai.js)
     trade_roads    caravan payment +20%        (rivals.tradeTerms)
     fortification  tower strength/sight up     (rivals/ai fog)
   Pure logic: browser + Node. Loaded after king.js. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};

  var TECHS = {
    crop_rotation: { name: 'Crop Rotation', icon: '🌾', seconds: 150,
      desc: 'Farms yield 35% more food.',
      traits: { kind: 1.5, generous: 1.3, industrious: 1.3, cautious: 1.2 } },
    masonry: { name: 'Masonry', icon: '🧱', seconds: 165,
      desc: 'New buildings cost 20% less and stand stronger (130 hp).',
      traits: { industrious: 1.6, ambitious: 1.4, cautious: 1.2, paranoid: 1.2 } },
    ironworking: { name: 'Ironworking', icon: '⚒️', seconds: 190,
      desc: 'Better-forged spears: militia strength rises sharply.',
      needsIron: true,
      traits: { warlike: 1.9, paranoid: 1.5, cruel: 1.4, ambitious: 1.2 } },
    herbalism: { name: 'Herbalism', icon: '🌿', seconds: 140,
      desc: 'Disease is shorter, spreads less, and kills less.',
      traits: { kind: 1.7, generous: 1.4, pious: 1.3, cautious: 1.3 } },
    cartography: { name: 'Cartography', icon: '🗺️', seconds: 150,
      desc: 'Everyone sees 2 tiles further; scouts move 25% faster.',
      traits: { ambitious: 1.6, paranoid: 1.4, warlike: 1.3, industrious: 1.2 } },
    theology: { name: 'Theology', icon: '📿', seconds: 165,
      desc: 'Shrine visits and good counsel build faith and trust faster.',
      traits: { pious: 2.1, kind: 1.2, generous: 1.2 } },
    trade_roads: { name: 'Trade Roads', icon: '🛤️', seconds: 165,
      desc: 'Caravans bring back 20% more in payment.',
      traits: { greedy: 1.8, ambitious: 1.4, generous: 1.3, industrious: 1.2 } },
    fortification: { name: 'Fortification', icon: '🏯', seconds: 190,
      desc: 'Watchtowers count for more strength — and the palisade can be rebuilt in stone.',
      traits: { paranoid: 1.9, warlike: 1.6, cautious: 1.5, stubborn: 1.2 } }
  };
  var TECH_IDS = Object.keys(TECHS);

  function newResearchState() {
    return { known: [], current: null, progress: 0, total: 0,
             scholarId: null, completed: 0, lastCompleted: null,
             nudge: null };
  }
  function initState(state) {
    state.research = newResearchState();
    return state.research;
  }
  function initRivals(state) {
    (state.rivals || []).forEach(function (r) {
      if (!r.research) r.research = newResearchState();
    });
  }
  function ensure(state) {
    if (!state.research) initState(state);
    initRivals(state);
    return state.research;
  }
  // idx 0 = player, 1..3 = rivals.
  function researchOf(state, idx) {
    if (!idx) return ensure(state);
    var r = state.rivals && state.rivals[idx - 1];
    if (!r) return newResearchState();
    if (!r.research) r.research = newResearchState();
    return r.research;
  }
  function has(state, id, idx) {
    return researchOf(state, idx || 0).known.indexOf(id) >= 0;
  }
  function available(state, idx) {
    var rs = researchOf(state, idx || 0);
    return TECH_IDS.filter(function (id) {
      if (rs.known.indexOf(id) >= 0) return false;
      if (TECHS[id].needsIron) {
        if (!idx) return !!(state.discovered && state.discovered.iron);
        var r = state.rivals[idx - 1];
        return !!(r && (r.ironNear > 0 || (r.stock && r.stock.iron > 0)));
      }
      return true;
    });
  }

  // Score a tech for a ruler: traits first, then the village's needs.
  function scoreTech(state, idx, id, traits) {
    var def = TECHS[id], score = 1;
    (traits || []).forEach(function (t) {
      if (def.traits[t]) score *= def.traits[t];
      if (t === 'lazy') score *= 0.55;
      if (t === 'stubborn') score *= 0.85;
    });
    if (!idx) {
      var s = state.stock, pop = SC.economy ? SC.economy.population(state) : 6;
      var foodDays = s.food / Math.max(1, pop * SC.CFG.EAT_PER_PERSON_DAY);
      if (id === 'crop_rotation' && foodDays < 2.5) score *= 1.7;
      if (id === 'herbalism' && SC.events && SC.events.hasActive(state, 'disease'))
        score *= 2.2;
      if (id === 'herbalism' && state.peasants.some(function (p) { return p.sick; }))
        score *= 1.6;
      if (id === 'fortification' && state.village && state.village.safety < 45)
        score *= 1.7;
      if (id === 'ironworking' && state.diplomacy &&
          state.diplomacy.threatLevel > 0.3) score *= 1.6;
      if (id === 'theology' && state.king.faith < 40) score *= 1.5;
      if (id === 'trade_roads' && state.rivals &&
          state.rivals.some(function (r) { return r.discovered; })) score *= 1.35;
      if (id === 'masonry' && (s.wood < 60 || s.stone < 35)) score *= 1.3;
      var rs = researchOf(state, 0);
      if (rs.nudge === id) score *= 2.4; // your counsel pointed this way
    } else {
      var r = state.rivals[idx - 1];
      if (id === 'crop_rotation' && r.stock.food < r.pop * 12) score *= 1.6;
      if (id === 'fortification' && r.unrest > 40) score *= 1.3;
    }
    return score * state.rng.range(0.85, 1.18);
  }
  function chooseTech(state, idx) {
    var traits = !idx ? state.king.traits
                       : state.rivals[idx - 1].ruler.traits;
    var best = null, bestScore = -1;
    available(state, idx).forEach(function (id) {
      var sc = scoreTech(state, idx, id, traits);
      if (sc > bestScore) { bestScore = sc; best = id; }
    });
    return best;
  }
  // Start (or resume) research. Keeps progress when re-chosen.
  function start(state, idx, techId) {
    var rs = researchOf(state, idx || 0);
    var id = techId || rs.current || chooseTech(state, idx || 0);
    if (!id || rs.known.indexOf(id) >= 0) { rs.current = null; return null; }
    if (rs.current !== id) { rs.current = id; rs.progress = 0; }
    rs.total = TECHS[id].seconds;
    if (!idx && SC.economy) {
      SC.economy.log(state, '📚 ' + state.king.name + ' sets the village to ' +
        'study ' + TECHS[id].icon + ' ' + TECHS[id].name + ' — ' +
        TECHS[id].desc, 'research');
    }
    return id;
  }
  function complete(state, idx) {
    var rs = researchOf(state, idx || 0);
    var id = rs.current;
    if (!id) return null;
    rs.known.push(id);
    rs.completed++;
    rs.lastCompleted = id;
    rs.current = null; rs.progress = 0; rs.total = 0; rs.scholarId = null;
    if (rs.nudge === id) rs.nudge = null;
    if (!idx) {
      if (SC.economy) SC.economy.log(state, '🔬 RESEARCH COMPLETE: ' +
        TECHS[id].icon + ' ' + TECHS[id].name + ' — ' + TECHS[id].desc,
        'research');
      if (SC.people) SC.people.setBanner(state, '🔬 ' + TECHS[id].name +
        ' researched — ' + TECHS[id].desc, 'god', 14);
      if (SC.sound) SC.sound.play('research');
    } else if (state.rivals[idx - 1].discovered && SC.economy) {
      SC.economy.log(state, '🔬 Rumour: ' + state.rivals[idx - 1].name +
        ' has mastered ' + TECHS[id].name + '.', 'diplomacy');
    }
    return id;
  }
  // Player research advances while the research decree stands. The
  // scholar (ai.js assigns one) roughly doubles the pace; the king
  // studying alone still makes progress, so it can never stall forever.
  function tick(state, dt) {
    var rs = ensure(state);
    var decreeOn = state.king.decree &&
                   state.king.decree.id === 'research';
    if (!rs.current) {
      if (!decreeOn || !start(state, 0)) return;
    }
    // v1.6: notes keep trickling at quarter pace when the decree
    // rotates away — study no longer stalls for days (audit:
    // 100/150 after 6 days, research decree kept losing).
    var scholarWorking = false;
    if (rs.scholarId !== null && SC.people) {
      var p = SC.people.personById(state, rs.scholarId);
      scholarWorking = !!(p && p.task && p.task.type === 'study' &&
                          p.task.phase === 'work');
    }
    var pace = state.king.mods ? state.king.mods.pace : 1;
    rs.progress += dt * pace * (decreeOn ? 1 : 0.25) *
      (scholarWorking ? 1.35 : 0.55) *
      SC.buildings.effects(state, 0).researchMul; // v1.2 library
    if (rs.progress >= rs.total) complete(state, 0);
  }
  // Rival aggregate research: called from rivals.rivalEconomy.
  function tickRival(state, r, dtDays) {
    if (!r.research) r.research = newResearchState();
    var rs = r.research;
    if (!rs.current) {
      // Lazy rulers dawdle; industrious ones always have a project.
      var lazy = r.ruler.traits.indexOf('lazy') >= 0;
      if (!state.rng.chance((lazy ? 0.25 : 0.8) * Math.min(1, dtDays * 2)))
        return;
      if (!start(state, r.index)) return;
    }
    var pace = r.ruler.traits.indexOf('industrious') >= 0 ? 1.35
             : r.ruler.traits.indexOf('lazy') >= 0 ? 0.55 : 1;
    // total is in player-seconds; a rival day of study ~ 22 seconds' worth.
    rs.progress += dtDays * 22 * pace *
      SC.buildings.effects(state, r.index).researchMul; // rival library
    if (rs.progress >= rs.total) complete(state, r.index);
  }
  // Prayer counsel nudge: point the king's next research choice.
  function nudge(state, techId) {
    var rs = ensure(state);
    if (techId && TECHS[techId] && rs.known.indexOf(techId) < 0)
      rs.nudge = techId;
    return rs.nudge;
  }
  function progressFrac(state, idx) {
    var rs = researchOf(state, idx || 0);
    return rs.current && rs.total ? Math.min(1, rs.progress / rs.total) : 0;
  }
  function snapshotData(state) {
    var rs = ensure(state);
    return {
      known: rs.known.slice(),
      knownNames: rs.known.map(function (id) { return TECHS[id].name; }),
      current: rs.current,
      currentName: rs.current ? TECHS[rs.current].name : null,
      progress: +progressFrac(state, 0).toFixed(3),
      completed: rs.completed,
      available: available(state, 0)
    };
  }

  SC.research = {
    TECHS: TECHS, TECH_IDS: TECH_IDS,
    initState: initState, initRivals: initRivals, ensure: ensure,
    researchOf: researchOf, has: has, available: available,
    chooseTech: chooseTech, start: start, complete: complete,
    tick: tick, tickRival: tickRival, nudge: nudge,
    progressFrac: progressFrac, snapshotData: snapshotData,
    newResearchState: newResearchState
  };
})();
