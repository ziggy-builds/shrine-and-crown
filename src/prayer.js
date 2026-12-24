/* SHRINE & CROWN — prayer.js  (Stage 3: Shrine prayers & divine influence)
   The king walks to the shrine and prays — at his founding, in trouble,
   at great moments, and when his faith moves him. The god (Cat) answers
   with 3-4 pieces of advice or silence. The king may follow, partly
   follow, or ignore, based on faith, trust in past counsel, and how the
   advice sits with his traits. Followed counsel is judged after a day,
   and sustained counsel slowly reshapes who he is.
   Pure logic: browser + Node (no DOM). The card UI lives in ui.js;
   sim-pausing while the card is open lives in main.js / ai.js. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};
  var CFG = SC.CFG;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function log(state, msg, kind) { SC.economy.log(state, msg, kind || 'god'); }
  function has(state, id) { return SC.king.has(state.king, id); }

  // ---------- counsel leanings ----------
  // Every advice option leans one way; leanings map to disposition axes
  // (how your counsel is shaping him) and trait affinities (alignment).
  var LEANINGS = {
    growth:      { label: 'Growth',      icon: '🌾', axis: 'growth' },
    defence:     { label: 'Defence',     icon: '🛡️', axis: 'war' },
    mercy:       { label: 'Mercy',       icon: '💛', axis: 'mercy' },
    war:         { label: 'War',         icon: '⚔️', axis: 'war' },
    devotion:    { label: 'Devotion',    icon: '🙏', axis: 'devotion' },
    wealth:      { label: 'Wealth',      icon: '🪙', axis: 'wealth' },
    exploration: { label: 'Exploration', icon: '🧭', axis: 'growth' }
  };
  var AXES = ['mercy', 'war', 'devotion', 'wealth', 'growth'];
  var AXIS_LABEL = { mercy: '💛 Mercy', war: '⚔️ War', devotion: '🙏 Devotion',
                     wealth: '🪙 Wealth', growth: '🌾 Growth' };
  // How each trait feels about each leaning: +2 loves it, -2 hates it.
  var AFFINITY = {
    pious:       { devotion: 3, mercy: 1, war: -1, wealth: -1 },
    stubborn:    { devotion: -1, growth: -1, exploration: -1 },
    greedy:      { wealth: 2, growth: 1, mercy: -1, devotion: -1 },
    kind:        { mercy: 2, growth: 1, war: -2, wealth: -1 },
    warlike:     { war: 2, defence: 1, exploration: 1, mercy: -1 },
    cautious:    { defence: 2, mercy: 1, exploration: -2, war: -1 },
    paranoid:    { defence: 2, war: 1, exploration: 1, mercy: -1 },
    ambitious:   { growth: 2, exploration: 2, wealth: 1, mercy: -1 },
    lazy:        { mercy: 1, growth: -2, war: -1, devotion: -1, exploration: -1 },
    industrious: { growth: 2, wealth: 1, mercy: -1 },
    generous:    { mercy: 2, devotion: 1, wealth: -2, war: -1 },
    cruel:       { war: 2, wealth: 1, mercy: -2, devotion: -1 }
  };
  function alignment(state, leaning) {
    var sum = 0;
    state.king.traits.forEach(function (id) {
      sum += (AFFINITY[id] || {})[leaning] || 0;
    });
    return clamp(sum, -4, 4);
  }

  // ---------- state ----------
  function initState(state) {
    state.prayer = {
      phase: 'none',            // none | going | kneeling | open
      current: null,            // the prayer being asked (situation+options)
      pendingKind: null,        // situation kind while he walks
      kneelT: 0,
      trust: 50,                // trust in your counsel, 0-100
      axes: { mercy: 0, war: 0, devotion: 0, wealth: 0, growth: 0 },
      history: [],              // counsel history entries
      judgements: [],           // followed counsel awaiting judgement
      prayers: 0, resolved: 0,
      foundingDone: false,
      lastResolvedAt: -999, lastCrisisAt: -999, lastKindAt: {},
      nextPeriodicAt: 99999,    // set after the founding prayer
      checkT: 0, boost: null,   // temporary stockpile-target boost
      autoPray: null,           // test hook: 'first'|'silent'|index|fn
      lastOutcome: null,
      seen: { farm: 0, watchtower: 0, iron: false, gold: false,
              housingMilestone: false },
      lastBuildingDoneAt: 0, builtSeen: 0
    };
    return state.prayer;
  }
  // forceKing (test hook / future succession): counsel record resets,
  // but the prayer schedule and founding moment are left alone.
  function reset(state) {
    if (!state.prayer) return initState(state);
    var p = state.prayer;
    p.phase = 'none'; p.current = null; p.pendingKind = null;
    p.trust = 50;
    p.axes = { mercy: 0, war: 0, devotion: 0, wealth: 0, growth: 0 };
    p.history = []; p.judgements = []; p.boost = null; p.lastOutcome = null;
    return p;
  }

  function periodicInterval(state) {
    // Stage 6 balance: was 1.35/1.8/2.6 days; harness measured
    // 1.35 prayers/day overall — counsel should feel meaningful.
    // v1.4: ambitious kings earn milestone/discovery prayers by
    // scouting; a pious king's devotion must still out-pray them.
    var days = has(state, 'pious') ? 2.0
             : state.king.faith >= 65 ? 2.7 : 3.7;
    return CFG.DAY_SECONDS * days * state.rng.range(0.9, 1.15);
  }

  // ---------- facts & prayer text ----------
  function facts(state) {
    var s = state.stock;
    var explored = state.exploredCount || 0;
    return {
      food: Math.floor(s.food), wood: Math.floor(s.wood),
      stone: Math.floor(s.stone), iron: Math.floor(s.iron || 0),
      gold: Math.floor(s.gold || 0),
      pop: SC.economy.population(state),
      housing: SC.economy.housingCap(state),
      farms: state.buildings.filter(function (b) { return b.type === 'farm' && b.done; }).length,
      towers: state.buildings.filter(function (b) { return b.type === 'watchtower' && b.done; }).length,
      buildings: state.buildings.filter(function (b) { return b.done; }).length,
      explored: explored,
      exploredPct: Math.round(100 * explored / state.explored.length),
      mood: state.king.mood,
      rests: state.stats.rests,
      shrineVisits: state.king.shrineVisits,
      faith: Math.round(state.king.faith),
      happiness: state.village ? Math.round(state.village.avgHappiness) : 65,
      loyalty: state.village ? Math.round(state.village.avgLoyalty) : 60,
      unrest: state.village ? Math.round(state.village.unrest) : 0,
      safety: state.village ? Math.round(state.village.safety) : 58,
      sick: state.peasants.filter(function (q) { return q.sick; }).length
    };
  }
  // His voice: the trait that colours how he speaks to his god.
  var VOICE = [
    ['pious', 'O voice above, I kneel as your servant. '],
    ['cruel', 'God. I do not beg — but I will hear you. '],
    ['greedy', 'Great one, hear me — and let us speak of stores and wealth. '],
    ['paranoid', 'You see what I cannot. Something moves beyond the fog, I swear it. '],
    ['kind', 'Gentle god, my people look to me, and I look to you. '],
    ['lazy', 'Ah… god. Forgive the yawn. Ruling is tiring work. '],
    ['warlike', 'God of battles, lend me your sight. '],
    ['ambitious', 'Watch me, god — this village will be a town, then a city. '],
    ['cautious', 'I come carefully, as I do all things. '],
    ['stubborn', 'I have my own mind, god — but I am listening. '],
    ['generous', 'Blessed one, what we have, we share. Guide my giving. '],
    ['industrious', 'No time to waste, god — tell me where to put our hands. ']
  ];
  function voiceOpener(state) {
    for (var i = 0; i < VOICE.length; i++)
      if (has(state, VOICE[i][0])) return VOICE[i][1];
    return 'God, I come to your shrine. ';
  }
  var SITUATIONS = {
    founding: { title: 'The founding prayer', body: function (f) {
      return (f.pop - 1) + ' souls follow me, and the stores hold ' + f.food +
        ' food, ' + f.wood + ' wood and ' + f.stone + ' stone. ' +
        'How shall I begin my reign — feed them, house them, wall them, ' +
        'or send them into the wilds?'; } },
    food_low: { title: 'Hungry stores', body: function (f) {
      return 'The stores hold only ' + f.food + ' food for ' + f.pop +
        ' mouths. Hunger is coming if I choose wrong. What do I do?'; } },
    housing_full: { title: 'No room under any roof', body: function (f) {
      return f.pop + ' people and room for only ' + f.housing +
        '. Families cannot grow in the cold. What would you have me build?'; } },
    mood: { title: 'A troubled king', body: function (f) {
      return 'I am ' + f.mood.toLowerCase() + ', and it shows. We hold ' +
        f.food + ' food, ' + f.wood + ' wood, ' + f.stone + ' stone, ' +
        'and ' + f.exploredPct + '% of the world is known to us. ' +
        'Tell me where my rule is going wrong.'; } },
    stores_full: { title: 'Full stores, idle hands', body: function (f) {
      return 'The stores overflow — ' + f.food + ' food, ' + f.wood +
        ' wood, ' + f.stone + ' stone — and still my people gather. ' +
        'What is all this plenty for?'; } },
    idle_drift: { title: 'A village drifting', body: function (f) {
      return 'Nothing rises, nothing changes. ' + f.buildings +
        ' buildings stand, the stores hold ' + f.food + ' food, and my ' +
        'people drift. Give my reign a direction.'; } },
    milestone_farm: { title: 'The first harvest', body: function (f) {
      return 'Our first farm stands! ' + f.farms + ' farm(s) now feed us, ' +
        'with ' + f.food + ' food in store. What should grow next?'; } },
    milestone_tower: { title: 'The watchtower stands', body: function (f) {
      return 'The watchtower is raised — ' + f.towers + ' now watch the ' +
        'wilds, and ' + f.exploredPct + '% of the world is known. ' +
        'What do we do with safer borders?'; } },
    milestone_housing: { title: 'A growing village', body: function (f) {
      return 'Room for ' + f.housing + ' people now, and only ' + f.pop +
        ' of us. Roofs wait for families not yet born. What next?'; } },
    discovery_iron: { title: 'Iron in the wilds', body: function (f) {
      return 'My scouts found iron ore out in the dark of the map. ' +
        'I can decree it mined — iron makes our spears bite and our ' +
        'militia feared. How should that shape my rule?'; } },
    discovery_gold: { title: 'Gold in the rock', body: function (f) {
      return 'Gold, god — gold glinting in a rock face, found by my ' +
        'scouts. I can decree it mined; gold buys trade and peace. ' +
        'Tell me: is this a blessing, or a temptation?'; } },
    first_contact: { title: 'Neighbours beyond the fog', body: function (f, ctx, state) {
      var r = state.rivals[ctx.rival - 1];
      return 'We are not alone, god. ' + r.name + ' lies to the ' +
        SC.rivals.directionHint(state, ctx.rival) + ', ruled by ' +
        r.ruler.name + ' (' + SC.king.traitNames(r.ruler).join(', ') +
        '), some ' + Math.round(r.pop) + ' souls under ' + r.colorName +
        ' banners. I cannot hear their god, and they cannot hear you. ' +
        'How do I greet our neighbours?'; } },
    trade_offer: { title: 'A caravan at the border', body: function (f, ctx, state) {
      var t = ctx.terms || {};
      return SC.rivals.villageTitle(state, ctx.rival) + ' offers trade: ' +
        t.giveAmt + ' ' + t.giveRes + ' for ' + t.getAmt + ' ' + t.getRes +
        '. Our stores hold ' + f.food + ' food, ' + f.iron + ' iron, ' +
        f.gold + ' gold. Relations stand at ' +
        Math.round(SC.rivals.relation(state, 0, ctx.rival)) +
        '. Do I trade with them?'; } },
    alliance_offer: { title: 'An offered oath', body: function (f, ctx, state) {
      return SC.rivals.villageTitle(state, ctx.rival) + ' proposes an ' +
        'alliance: mutual defence, fair trade, shared enemies. ' +
        'Relations stand at ' +
        Math.round(SC.rivals.relation(state, 0, ctx.rival)) +
        '. Do I swear it, god?'; } },
    war_declared: { title: 'War is declared', body: function (f, ctx, state) {
      return 'War, god. ' + SC.rivals.villageTitle(state, ctx.rival) +
        ' has declared war on us. Their strength is reckoned ' +
        SC.rivals.strengthOf(state, ctx.rival) + ' against our ' +
        SC.rivals.strengthOf(state, 0) + ' (' +
        SC.rivals.militiaOf(state, 0) + ' militia). How do I answer?'; } },
    army_sighted: { title: 'An army on the march', body: function (f, ctx, state) {
      return 'Scouts sight an army of ' +
        SC.rivals.villageName(state, ctx.rival) + ' marching on us. ' +
        'We hold ' + f.food + ' food and ' + f.gold + ' gold; ' +
        SC.rivals.militiaOf(state, 0) + ' militia stand ready. ' +
        'What do I do before they arrive?'; } },
    betrayal: { title: 'The broken oath', body: function (f, ctx, state) {
      return 'Betrayal, god. ' + SC.rivals.villageTitle(state, ctx.rival) +
        ', our sworn ally, has broken the alliance and raids us. ' +
        'Relations have cratered to ' +
        Math.round(SC.rivals.relation(state, 0, ctx.rival)) +
        '. How does a king answer treachery?'; } },
    peace_offer: { title: 'Terms of peace', body: function (f, ctx, state) {
      var t = ctx.terms || {};
      return SC.rivals.villageTitle(state, ctx.rival) + ' sues for peace' +
        (t.tributeAmt ? ', with tribute of ' + t.tributeAmt + ' ' +
          t.tributeRes + ' from ' +
          SC.rivals.villageName(state, t.tributeFrom) : ', no tribute') +
        '. Our people are tired; happiness is ' + f.happiness +
        '. Do I end this war?'; } },
    tribute_demand: { title: 'A demand for tribute', body: function (f, ctx, state) {
      return SC.rivals.villageTitle(state, ctx.rival) + ' demands ' +
        ctx.amt + ' ' + ctx.res + ' in tribute. Their strength is ' +
        SC.rivals.strengthOf(state, ctx.rival) + ' against our ' +
        SC.rivals.strengthOf(state, 0) + '. Pay, refuse, or fight?'; } },
    unrest: { title: 'The people are turning', body: function (f) {
      return 'Unrest stands at ' + f.unrest + ' and happiness at ' +
        f.happiness + '. They complain, they down tools, they whisper. ' +
        'God, how do I hold my crown without losing my people?'; } },
    event_bandits: { title: 'Bandits at the stores', body: function (f) {
      return 'Bandits raided us and linger for more. Stores hold ' +
        f.food + ' food; safety feels like ' + f.safety + ' in a hundred. ' +
        'Fight, pay, hide — or comfort my frightened people?'; } },
    event_disease: { title: 'Sickness in the village', body: function (f) {
      return f.sick + ' of my people lie sick and happiness is ' +
        f.happiness + '. Tell me how a king fights an enemy he cannot see.'; } },
    event_drought: { title: 'The dry earth', body: function (f) {
      return 'No rain, god. Yields are halved and stores hold ' + f.food +
        ' food for ' + f.pop + ' mouths. How do we endure the drought?'; } },
    event_fire: { title: 'Ashes and embers', body: function (f) {
      return 'Fire took hold in my village. Happiness is ' + f.happiness +
        ' and the smell of smoke is everywhere. What comes first now?'; } },
    event_winter: { title: 'The bitter cold', body: function (f) {
      return 'Winter bites hard: ' + f.food + ' food, ' + f.wood +
        ' wood, ' + f.pop + ' souls to keep warm and fed. Guide me ' +
        'through the cold.'; } },
    event_wolf_pack: { title: 'Wolves at the treeline', body: function (f) {
      return 'A wolf pack circles my village, god — ' + f.pop +
        ' souls, livestock in the pens, hunters afraid of the dark. ' +
        'How do I keep my people safe?'; } },
    event_flood: { title: 'The rising water', body: function (f) {
      return 'The river is over its banks and the fields are drowning. ' +
        'Stores hold ' + f.food + ' food. What do I save first?'; } },
    event_market_fair: { title: 'A fair in the plaza', body: function (f) {
      return 'Traders and jugglers crowd the plaza, god. Coin is ' +
        'moving and spirits are high. How do I make the most of it?'; } },
    event_pilgrims: { title: 'Pilgrims at your shrine', body: function (f) {
      return 'Pilgrims have come to pray at your shrine, god — hungry, ' +
        'hopeful, watching how I treat them. What would you have me do?'; } },
    event_family_feud: { title: 'A feud between families', body: function (f) {
      return 'Two of my families are at each other\'s throats and the ' +
        'village takes sides. Happiness is ' + f.happiness +
        '. How does a king end a feud?'; } },
    event_tax_collector: { title: 'The tax collector', body: function (f) {
      return 'A tax collector from some far-off power demands ' +
        'payment, god. We hold ' + f.gold + ' gold and ' + f.food +
        ' food. Pay, haggle, or send him away?'; } },
    event_mine_cavein: { title: 'The mine has fallen in', body: function (f) {
      return 'The earth swallowed part of our workings, god. Miners ' +
        'are shaken and the seam is buried. What comes first — ' +
        'rescue, repair, or rest?'; } },
    event_great_plague: { title: 'The Great Plague', body: function (f) {
      return 'Plague, god — the real thing. ' + f.sick + ' sick of ' +
        f.pop + ' souls and fear in every house. Tell me how we survive this.'; } },
    event_great_flood: { title: 'The Great Flood', body: function (f) {
      return 'Water everywhere, god. Fields, paths, stores — all ' +
        'threatened. We hold ' + f.food + ' food. Guide my hands.'; } },
    event_earthquake: { title: 'The earth shook', body: function (f) {
      return 'The ground itself moved, god. Roofs cracked, people ' +
        'terrified, happiness at ' + f.happiness +
        '. Is this an omen, or merely the world?'; } },
    event_comet_omen: { title: 'A comet in the sky', body: function (f) {
      return 'A comet burns over my village and every tongue has a ' +
        'prophecy. Faith stands at ' + f.faith +
        '. What should I tell my people it means?'; } },
    event_warlord_horde: { title: 'The warlord\'s horde', body: function (f) {
      return 'A warlord\'s horde camps beyond our fields, god, ' +
        'counting our spears. We hold ' + f.food + ' food and ' +
        f.gold + ' gold. Fight, pay, or pray?'; } },
    event_royal_envoy: { title: 'A royal envoy', body: function (f) {
      return 'An envoy of some great king demands tribute or ' +
        'alliance, god. Our strength is small but our pride is not. ' +
        'How do I answer?'; } },
    event_golden_age: { title: 'A golden age dawns', body: function (f) {
      return 'Everything flourishes, god — crops, coin, children. ' +
        'Stores hold ' + f.food + ' food. How do I make this age last?'; } },
    event_long_winter: { title: 'The Long Winter', body: function (f) {
      return 'This winter will not end soon, god. ' + f.food +
        ' food, ' + f.wood + ' wood, ' + f.pop +
        ' souls. How do we outlast the cold?'; } },
    periodic: { title: 'Seeking guidance', body: function (f) {
      return 'I come for counsel. We are ' + f.pop + ' people with room ' +
        'for ' + f.housing + '; stores hold ' + f.food + ' food, ' +
        f.wood + ' wood, ' + f.stone + ' stone; ' + f.exploredPct +
        '% of the world is known. What matters most now?'; } }
  };

  // ---------- advice options ----------
  // Each template: leaning, the decree it forces, counsel line (second
  // person), the metric it will be judged by, optional stockpile boost.
  var CUSTOM_KINDS = { unrest: 1, event_bandits: 1, event_disease: 1,
                       event_drought: 1, event_fire: 1, event_winter: 1,
                       first_contact: 1, trade_offer: 1, alliance_offer: 1,
                       war_declared: 1, army_sighted: 1, betrayal: 1,
                       peace_offer: 1, tribute_demand: 1,
                       event_wolf_pack: 1, event_flood: 1,
                       event_market_fair: 1, event_pilgrims: 1,
                       event_family_feud: 1, event_tax_collector: 1,
                       event_mine_cavein: 1, event_great_plague: 1,
                       event_great_flood: 1, event_earthquake: 1,
                       event_comet_omen: 1, event_warlord_horde: 1,
                       event_royal_envoy: 1, event_golden_age: 1,
                       event_long_winter: 1 };
  var DIPLO_KINDS = { first_contact: 1, trade_offer: 1, alliance_offer: 1,
                      war_declared: 1, army_sighted: 1, betrayal: 1,
                      peace_offer: 1, tribute_demand: 1 };
  function templates(state, f, kind, context) {
    if (DIPLO_KINDS[kind] && SC.rivals && SC.rivals.counselOptions) {
      var diplo = SC.rivals.counselOptions(state, kind, context);
      if (diplo && diplo.length) return diplo;
    }
    if (CUSTOM_KINDS[kind] && SC.events && SC.events.counselOptions) {
      var custom = SC.events.counselOptions(state, kind);
      if (custom && custom.length) return custom;
    }
    var cap = SC.king.caps(state);
    var count = function (t) {
      return state.buildings.filter(function (b) { return b.type === t; }).length;
    };
    var list = [];
    if (count('farm') < cap.farm) list.push({
      leaning: 'growth', decree: 'build_farm', metric: 'buildings',
      label: 'Feed your people first — decree a farm on the fertile land.' });
    if (count('house') < cap.house) list.push({
      leaning: 'growth', decree: 'build_house', metric: 'housing',
      label: 'Raise another house — roofs today, families tomorrow.' });
    if (count('watchtower') < cap.watchtower) list.push({
      leaning: 'war', decree: 'fortify', metric: 'buildings',
      label: 'Strength before comfort — raise a watchtower and dare the fog.' });
    list.push({ leaning: 'defence', decree: 'stockpile_stone', metric: 'stone',
      boost: { res: 'stone', amt: 35 },
      label: 'Prepare quietly — stockpile stone against hard times.' });
    // v1.4: counsel can call for walls.
    if (SC.walls) {
      var wInf = SC.walls.info(state, 0);
      if (wInf.tier === 0 && !wInf.project) list.push({
        leaning: 'defence', decree: 'raise_palisade', metric: 'safety',
        label: 'Ring the village in pointed timber — raise a palisade before trouble finds you.' });
      else if (SC.walls.canUpgrade(state, 0)) list.push({
        leaning: 'defence', decree: 'upgrade_walls', metric: 'safety',
        label: 'Stone does not burn — rebuild the palisade as stone walls.' });
      else if (wInf.breached > 0) list.push({
        leaning: 'defence', decree: 'repair_walls', metric: 'safety',
        label: 'A gap gapes in the wall — repair it before something walks through.' });
    }
    list.push({ leaning: 'wealth', decree: 'stockpile_wood', metric: 'wood',
      boost: { res: 'wood', amt: 45 },
      label: 'Fill the stores — timber is wealth waiting to be spent.' });
    list.push({ leaning: 'mercy', decree: 'stockpile_food', metric: 'food',
      label: 'No one hungers under your rule — fill the food stores (' +
        f.food + ' now).' });
    if (f.food > 35 && kind !== 'food_low') list.push({ leaning: 'mercy', decree: 'rest',
      metric: 'rests',
      label: 'Let them rest and celebrate — a rested people love their king.' });
    // v1.6: only counsel mining a seam that has a mine on it;
    // otherwise counsel building the mine (wasted counsel before).
    if (SC.living && SC.living.hasMine(state, 0, 'iron'))
      list.push({ leaning: 'war', decree: 'mine_iron', metric: 'iron',
        label: 'Mine the iron — spears and militia strength begin in the seam.' });
    else if (state.discovered.iron && SC.living)
      list.push({ leaning: 'war', decree: 'build_mine', metric: 'iron',
        label: 'Sink a mine over the iron seam — spears begin in rock.' });
    if (SC.living && SC.living.hasMine(state, 0, 'gold'))
      list.push({ leaning: 'wealth', decree: 'mine_gold', metric: 'gold',
        label: 'Mine the gold — wealth for trade, tribute and peace.' });
    else if (state.discovered.gold && SC.living &&
             SC.living.hasMine(state, 0, 'iron'))
      list.push({ leaning: 'wealth', decree: 'build_mine', metric: 'gold',
        label: 'Sink a second mine over the gold seam — wealth sleeps there.' });
    list.push({ leaning: 'exploration', decree: 'scout', metric: 'explored',
      label: 'Send scouts into the dark — know your world before it knows you.' });
    list.push({ leaning: 'devotion', decree: 'shrine', metric: 'faith',
      label: 'Kneel longer. Let them see their king pray, and believe.' });
    // v1.2: counsel can point at a building the village lacks.
    var BUILD_COUNSEL = {
      granary: ['wealth', 'Raise a granary — let no harvest rot in store.'],
      sawmill: ['growth', 'Raise a sawmill — timber twice as fast from every tree.'],
      smithy: ['war', 'Raise a smithy — sharper spears, stronger tools.'],
      market: ['wealth', 'Raise a market — let every caravan pay richer dues.'],
      tavern: ['mercy', 'Raise a tavern — laughter is also a kind of bread.'],
      barracks: ['war', 'Raise barracks — more spears, mustered faster.'],
      well: ['mercy', 'Dig a well — clean water against sickness and fire.'],
      library: ['devotion', 'Raise a library — let learning have a house of its own.'],
      stables: ['war', 'Raise stables — horses for scouts, wagons and cavalry.']
    };
    // Only in calm counsel — a food crisis prayer must offer food
    // counsel, not a well. (Event prayers have their own curated sets.)
    var calmKind = ['periodic', 'idle_drift', 'stores_full',
      'milestone_farm', 'milestone_tower', 'milestone_housing']
      .indexOf(kind) >= 0;
    SC.CFG.NEW_BUILDINGS.forEach(function (type) {
      if (calmKind && count(type) < cap[type] &&
          SC.king.buildingAvailable(state, type))
        list.push({ leaning: BUILD_COUNSEL[type][0],
                    decree: 'build_' + type, metric: 'buildings',
                    label: BUILD_COUNSEL[type][1] });
    });
    if (calmKind && SC.living) {
      if (!SC.living.hasMine(state, 0, 'stone') &&
          SC.king.depositSiteCached(state, 'stone'))
        list.push({ leaning: 'defence', decree: 'build_quarry',
          metric: 'stone',
          label: 'Build a quarry over the stone — walls begin there.' });
      if ((state.discovered.iron || state.discovered.gold) &&
          !SC.living.hasMine(state, 0, 'iron') &&
          !SC.living.hasMine(state, 0, 'gold'))
        list.push({ leaning: 'wealth', decree: 'build_mine',
          metric: 'iron',
          label: 'Sink a mine over the seam — wealth sleeps in rock.' });
      if (count('dock') < 1 && SC.king.buildingAvailable(state, 'dock'))
        list.push({ leaning: 'mercy', decree: 'build_dock',
          metric: 'food',
          label: 'Build a fishing dock — let the lake feed them.' });
    }
    // Stage 6: counsel can point his research. The suggested tech is
    // the one his traits/needs already favour (or the one you nudged).
    if (SC.research && SC.research.available(state, 0).length) {
      var rs = SC.research.researchOf(state, 0);
      var techId = rs.current || rs.nudge || SC.research.chooseTech(state, 0);
      if (techId) list.push({
        leaning: techId === 'theology' ? 'devotion' : 'growth',
        decree: 'research', metric: 'research', effect: 'research:' + techId,
        label: 'Learn, and the village learns with you — study ' +
          SC.research.TECHS[techId].icon + ' ' +
          SC.research.TECHS[techId].name + ' (' +
          SC.research.TECHS[techId].desc + ')' });
    }
    return list;
  }
  // How relevant each leaning is to each situation.
  var RELEVANCE = {
    founding:        { growth: 3, mercy: 2, exploration: 2, defence: 1, devotion: 1 },
    food_low:       { mercy: 4, growth: 3, wealth: 1, devotion: 1 },
    housing_full:    { growth: 4, mercy: 2, wealth: 1 },
    mood:            { mercy: 2, devotion: 2, defence: 2, growth: 1 },
    stores_full:     { growth: 3, war: 2, exploration: 2, mercy: 2, wealth: -2 },
    idle_drift:      { growth: 3, exploration: 3, war: 2, devotion: 1 },
    milestone_farm:  { growth: 3, mercy: 2, exploration: 2, wealth: 1 },
    milestone_tower: { war: 3, exploration: 3, growth: 2, defence: 2 },
    milestone_housing:{ growth: 3, mercy: 2, exploration: 2 },
    discovery_iron:  { war: 3, defence: 3, exploration: 2, wealth: 2 },
    discovery_gold:  { wealth: 3, devotion: 2, mercy: 2, war: 1 },
    periodic:        { growth: 2, mercy: 2, exploration: 2, defence: 1, devotion: 1, wealth: 1, war: 1 }
  };
  function buildOptions(state, kind, f, context) {
    var rel = RELEVANCE[kind] || RELEVANCE.periodic;
    var cands = templates(state, f, kind, context).map(function (t) {
      t.align = alignment(state, t.leaning);
      t.score = (rel[t.leaning] || 0) + state.rng.range(0, 0.9);
      if (t.leaning === 'devotion') t.score += 0.8; // the god's own path
      if (t.decree === 'build_farm' && f.farms === 0) t.score += 1.5;
      if (t.decree === 'build_house' && f.housing - f.pop <= 2) t.score += 1.5;
      if (t.decree === 'research' &&
          (kind === 'periodic' || kind === 'idle_drift' ||
           kind === 'stores_full' || kind === 'founding')) t.score += 1.1;
      if (t.decree.indexOf('build_') === 0 &&
          SC.CFG.NEW_BUILDINGS.indexOf(t.decree.slice(6)) >= 0 &&
          (kind === 'periodic' || kind === 'idle_drift' ||
           kind === 'stores_full' || kind === 'milestone_housing'))
        t.score += 1.35; // v1.2 buildings surface in counsel
      return t;
    }).sort(function (a, b) { return b.score - a.score; });
    var picked = [], usedLeaning = {};
    if (CUSTOM_KINDS[kind]) {
      // Curated event/unrest counsel: keep the set as designed (each
      // option carries a real effect), distinct leanings by construction.
      cands.slice(0, 4).forEach(function (t) {
        if (!usedLeaning[t.leaning]) { picked.push(t); usedLeaning[t.leaning] = 1; }
      });
    } else cands.forEach(function (t) {
      if (picked.length >= 4 || usedLeaning[t.leaning]) return;
      picked.push(t); usedLeaning[t.leaning] = 1;
    });
    // At least sometimes, counsel that cuts against his nature — so
    // ignoring you is a real, meaningful choice.
    if (!CUSTOM_KINDS[kind] &&
        !picked.some(function (t) { return t.align <= -1; })) {
      var conflict = cands.filter(function (t) {
        return t.align <= -1 && !usedLeaning[t.leaning];
      })[0];
      if (conflict) { picked[picked.length - 1] = conflict; }
    }
    state.rng.shuffle(picked);
    return picked.map(function (t, i) {
      return { index: i, leaning: t.leaning,
               leaningLabel: LEANINGS[t.leaning].label,
               icon: LEANINGS[t.leaning].icon,
               decree: t.decree, label: t.label, metric: t.metric,
               boost: t.boost || null, effect: t.effect || null,
               align: t.align };
    });
  }

  function buildPrayer(state, kind, context) {
    if (DIPLO_KINDS[kind] && (!context || !context.rival))
      context = { rival: 1, amt: 30, res: 'food',
                  terms: { giveRes: 'food', giveAmt: 30,
                           getRes: 'wood', getAmt: 24 } };
    var f = facts(state);
    var sit = SITUATIONS[kind] || SITUATIONS.periodic;
    return {
      id: state.prayer.prayers + 1, kind: kind, title: sit.title,
      day: state.day, facts: f, context: context || null,
      text: voiceOpener(state) + sit.body(f, context || {}, state),
      options: buildOptions(state, kind, f, context)
    };
  }

  // ---------- triggers ----------
  function startPrayer(state, kind, context) {
    var p = state.prayer;
    if (p.phase !== 'none') return false;
    p.phase = 'going'; p.pendingKind = kind; p.pendingContext = context || null;
    p.current = null;
    p.prayers++; p.lastKindAt[kind] = state.time;
    if (kind === 'founding') p.foundingDone = true;
    var k = state.king;
    k.pendingShrine = false;
    log(state, '👑 ' + k.name + ' goes to your shrine to pray…', 'god');
    // Walk him there (ai.js owns movement; it calls arrive() for us,
    // or we notice adjacency in tick()).
    var shrine = state.buildings.filter(function (b) { return b.type === 'shrine'; })[0];
    if (shrine && SC.ai && SC.ai.kingGoToBuilding) {
      SC.ai.kingGoToBuilding(state, k, shrine);
      k.action = 'prayer'; k.actionPhase = 'go'; k.job = 'Going to pray';
    }
    return true;
  }
  // Stage 4: events/unrest ask for a prayer. Crises may break the
  // cooldown (but not pile onto a just-finished prayer); ordinary
  // requests wait for the cooldown. Returns false if he is busy.
  function requestPrayer(state, kind, crisis, context) {
    if (!state.prayer) initState(state);
    var p = state.prayer;
    if (p.phase !== 'none' || !p.foundingDone) return false;
    var since = state.time - p.lastResolvedAt;
    if (crisis ? since < 55 : since < CFG.PRAYER.COOLDOWN_SECONDS) return false;
    if (!SITUATIONS[kind]) kind = 'periodic';
    return startPrayer(state, kind, context);
  }
  function forcePrayer(state, kind, context) {
    if (!state.prayer) initState(state);
    if (kind && !SITUATIONS[kind]) kind = 'periodic';
    return startPrayer(state, kind || 'periodic', context);
  }
  function kingAtShrine(state) {
    var shrine = state.buildings.filter(function (b) { return b.type === 'shrine'; })[0];
    if (!shrine) return true;
    var tx = Math.floor(state.king.x / CFG.TILE);
    var ty = Math.floor(state.king.y / CFG.TILE);
    return tx >= shrine.x - 1 && tx <= shrine.x + shrine.w &&
           ty >= shrine.y - 1 && ty <= shrine.y + shrine.h;
  }
  function arrive(state) {
    var p = state.prayer, k = state.king;
    if (p.phase !== 'going') return;
    p.phase = 'kneeling'; p.kneelT = 1.4;
    k.shrineVisits++; k.lastShrineVisitAt = state.time;
    k.faith = clamp(k.faith + (SC.research &&
      SC.research.has(state, 'theology') ? 3.0 : 1.6), 0, 100);
    k.action = 'shrine'; k.actionPhase = 'wait'; k.waitT = 999;
    k.job = 'Praying at the shrine'; k.moving = false; k.path = null;
    p.current = buildPrayer(state, p.pendingKind || 'periodic',
                            p.pendingContext);
    p.pendingKind = null; p.pendingContext = null;
    log(state, '🙏 ' + k.name + ' kneels at your shrine: “' +
      p.current.title + '.” He awaits your counsel.', 'god');
  }

  function detectTrigger(state) {
    var p = state.prayer, f = facts(state);
    var sinceResolved = state.time - p.lastResolvedAt;
    // v1.4: the cooldown is the real prayer rate limiter (trade/event
    // prayers saturate it) — a pious king returns to the shrine sooner.
    var cooled = sinceResolved >= (has(state, 'pious')
      ? CFG.PRAYER.COOLDOWN_SECONDS * 0.6 : CFG.PRAYER.COOLDOWN_SECONDS);
    // Founding prayer: early on day 1, so the god meets the system fast.
    if (!p.foundingDone && state.time >= CFG.PRAYER.FOUNDING_AT) {
      p.foundingDone = true;
      return 'founding';
    }
    if (!p.foundingDone) return null;
    // Crisis breaks the cooldown (once per in-game day at most).
    if (f.food < 28 && state.time - p.lastCrisisAt > CFG.DAY_SECONDS) {
      p.lastCrisisAt = state.time;
      return 'food_low';
    }
    if (!cooled) return null;
    // Queued diplomacy moments get the next prayer slot; ordinary
    // triggers must not keep resetting the cooldown ahead of them.
    // v1.4: but a periodic prayer overdue by half a day is the king's
    // own devotion — diplomacy cannot starve it forever.
    if (has(state, 'pious') &&
        state.time >= p.nextPeriodicAt + CFG.DAY_SECONDS * 0.5)
      return 'periodic';
    if (state.diplomacy && state.diplomacy.pendingPrayers &&
        state.diplomacy.pendingPrayers.length) return null;
    if (state.discovered.iron && !p.seen.iron) { p.seen.iron = true; return 'discovery_iron'; }
    if (state.discovered.gold && !p.seen.gold) { p.seen.gold = true; return 'discovery_gold'; }
    if (f.farms > p.seen.farm) {
      var firstFarm = p.seen.farm === 0; p.seen.farm = f.farms;
      if (firstFarm) return 'milestone_farm';
    }
    if (f.towers > p.seen.watchtower) {
      var firstTower = p.seen.watchtower === 0; p.seen.watchtower = f.towers;
      if (firstTower) return 'milestone_tower';
    }
    if (!p.seen.housingMilestone && f.housing >= 20) {
      p.seen.housingMilestone = true; return 'milestone_housing';
    }
    // Problem prayers repeat at most every ~1.5 days per kind, so a
    // lingering worry does not become a prayer every cooldown.
    var repeatOk = function (kind) {
      return state.time - (p.lastKindAt[kind] || -999) >
        CFG.DAY_SECONDS * 1.5;
    };
    if (f.unrest >= 65 && repeatOk('unrest')) return 'unrest';
    if (f.food < 50 && repeatOk('food_low')) return 'food_low';
    if (f.housing <= f.pop && repeatOk('housing_full')) return 'housing_full';
    var targets = { food: SC.king.stockTarget(state, 'food'),
                    wood: SC.king.stockTarget(state, 'wood'),
                    stone: SC.king.stockTarget(state, 'stone') };
    var noConstruction = !state.buildings.some(function (b) { return !b.done; });
    if (noConstruction && f.food >= targets.food * 0.98 &&
        f.wood >= targets.wood * 0.98 && f.stone >= targets.stone * 0.98 &&
        repeatOk('stores_full'))
      return 'stores_full';
    if ((state.king.mood === 'Worried' || state.king.mood === 'Furious') &&
        state.day >= 2 && repeatOk('mood'))
      return 'mood';
    if (state.day >= 3 && noConstruction &&
        state.time - p.lastBuildingDoneAt > CFG.DAY_SECONDS * 1.6 &&
        f.food > 70 && repeatOk('idle_drift'))
      return 'idle_drift';
    if (state.time >= p.nextPeriodicAt) return 'periodic';
    return null;
  }

  // ---------- compliance ----------
  // Transparent score: base + faith + trust + trait alignment, with
  // pious/stubborn adjustments and a little randomness.
  function compliance(state, option, rng) {
    var p = state.prayer, k = state.king;
    var factors = [];
    var score = 58;
    var faithPart = (k.faith - 50) * 0.55;
    var trustPart = (p.trust - 50) * 0.45;
    var alignPart = option.align * 9;
    score += faithPart + trustPart + alignPart;
    if (has(state, 'pious')) { score += 8; factors.push('his piety inclines him to listen'); }
    if (has(state, 'stubborn')) { score -= 14; factors.push('his stubborn streak resists'); }
    if (has(state, 'lazy') && option.decree !== 'rest' && option.decree !== 'shrine') {
      score -= 6; factors.push('it sounds like work, and he is lazy');
    }
    if (option.align >= 2) factors.push('your counsel suits his nature');
    else if (option.align <= -2) factors.push('your counsel cuts against his nature');
    if (k.faith >= 65) factors.push('his faith in you is strong (' + Math.round(k.faith) + ')');
    else if (k.faith <= 30) factors.push('his faith in you is weak (' + Math.round(k.faith) + ')');
    if (p.trust >= 65) factors.push('your past counsel has earned his trust (' + Math.round(p.trust) + ')');
    else if (p.trust <= 35) factors.push('your past counsel has cost you his trust (' + Math.round(p.trust) + ')');
    score += (rng || state.rng).range(-12, 12);
    var outcome = score >= 62 ? 'follow' : score >= 42 ? 'partly' : 'ignore';
    return { score: Math.round(score), outcome: outcome, factors: factors };
  }

  // ---------- applying counsel ----------
  function metricValue(state, metric, context) {
    var f = facts(state);
    if (metric === 'relations' && context && context.rival && SC.rivals)
      return Math.round(SC.rivals.relation(state, 0, context.rival));
    if (metric === 'research' && SC.research) {
      var rs2 = SC.research.researchOf(state, 0);
      return +(rs2.known.length + SC.research.progressFrac(state, 0)).toFixed(3);
    }
    return { food: f.food, wood: f.wood, stone: f.stone,
             iron: f.iron, gold: f.gold, relations: 0,
             housing: f.housing - f.pop, buildings: f.buildings,
             explored: f.explored, rests: f.rests, faith: f.faith,
             happiness: f.happiness, unrest: f.unrest, safety: f.safety,
             pop: f.pop }[metric];
  }
  function applyBoost(state, boost, seconds, scale) {
    clearBoost(state);
    if (!boost) return;
    var amt = Math.round(boost.amt * scale);
    state.king.mods.stockTargets[boost.res] += amt;
    state.prayer.boost = { res: boost.res, amt: amt,
                           until: state.time + seconds };
  }
  function clearBoost(state) {
    var b = state.prayer && state.prayer.boost;
    if (!b) return;
    state.king.mods.stockTargets[b.res] -= b.amt;
    state.prayer.boost = null;
  }
  function forceDecree(state, option, outcome) {
    var full = outcome === 'follow';
    var duration = CFG.PRAYER.COUNSEL_SECONDS * (full ? 1 : 0.45);
    var why = full ? 'by your divine counsel, gladly obeyed'
                   : 'by your divine counsel, half-heartedly';
    SC.king.issueDecree(state, option.decree,
      { duration: duration, why: why, counsel: true,
        celebrateSeconds: full ? 22 : 10 });
    applyBoost(state, option.boost, duration, full ? 1 : 0.5);
    if (option.leaning === 'devotion') {
      var faithGain = (full ? 6 : 3) * (SC.research &&
        SC.research.has(state, 'theology') ? 1.6 : 1);
      state.king.faith = clamp(state.king.faith + faithGain, 0, 100);
      state.king.waitT = full ? 8 : 4;
    }
    return duration;
  }

  // Shaping: sustained followed counsel crosses thresholds and changes
  // who he is. Slow by design (3 followed counsels of one leaning).
  var TRANSFORM = {
    mercy:    { gain: 'kind',      remove: 'cruel',
                text: 'Your counsel has softened {name} — he is Kind now.' },
    war:      { gain: 'warlike',   remove: null,
                text: 'Your counsel has hardened {name} — he is Warlike now.' },
    devotion: { gain: 'pious',     remove: null,
                text: 'Your counsel has kindled {name} — he is Pious now.' },
    wealth:   { gain: 'greedy',    remove: 'generous',
                text: 'Your counsel has gilded {name} — he is Greedy now.' },
    growth:   { gain: 'ambitious', remove: 'cautious',
                text: 'Your counsel has fired {name} — he is Ambitious now.' }
  };
  function applyShaping(state, option, outcome) {
    var p = state.prayer;
    var axis = LEANINGS[option.leaning].axis;
    p.axes[axis] += outcome === 'follow' ? 12 : 6;
    // Opposite counsel erodes the opposite pull.
    if (axis === 'mercy') p.axes.war = Math.max(0, p.axes.war - 6);
    if (axis === 'war') p.axes.mercy = Math.max(0, p.axes.mercy - 6);
    if (axis === 'wealth') p.axes.mercy = Math.max(0, p.axes.mercy - 4);
    if (p.axes[axis] < CFG.PRAYER.SHAPE_THRESHOLD) return null;
    var t = TRANSFORM[axis];
    var k = state.king;
    if (has(state, t.gain) && !(t.remove && has(state, t.remove))) {
      p.axes[axis] = CFG.PRAYER.SHAPE_THRESHOLD - 12; // already so; keep simmering
      return null;
    }
    var traits = k.traits.filter(function (id) {
      return id !== t.remove && id !== t.gain;
    });
    traits.unshift(t.gain); // dominant: epithet follows
    if (traits.length > 5) traits = traits.slice(0, 5); // kings carry 3-5 traits
    p.boost = null; // mods are recomputed below; boost does not carry
    SC.king.setTraits(state, traits);
    if (axis === 'devotion') {
      k.faithBaseline = clamp(k.faithBaseline + 8, 0, 100);
      k.faith = clamp(k.faith + 8, 0, 100);
    }
    p.axes[axis] = 12; // the change is made; further counsel deepens it
    var msg = t.text.replace('{name}', k.name);
    log(state, '✨ ' + msg, 'god');
    return msg;
  }

  function answer(state, choice) {
    var p = state.prayer, k = state.king;
    if (!p || p.phase !== 'open' || !p.current) return null;
    var prayer = p.current;
    var outcome;
    if (choice === 'silent' || choice === null || choice === undefined) {
      var faithDelta = has(state, 'pious') ? -3
                     : has(state, 'stubborn') ? 1 : -1;
      k.faith = clamp(k.faith + faithDelta, 0, 100);
      SC.king.issueDecree(state); // he decides alone
      var silentDiplo = (DIPLO_KINDS[prayer.kind] && SC.rivals)
        ? SC.rivals.kingDecidesDiplomacy(state, prayer) : '';
      outcome = { result: 'silent', prayerKind: prayer.kind,
        title: 'Silence from above',
        text: (has(state, 'pious')
          ? k.name + ' waits… and hears nothing. He bows his head, ' +
            'unheard, and rules as he sees fit. (Faith ' + faithDelta + ')'
          : has(state, 'stubborn')
          ? k.name + ' shrugs at the silence — he preferred his own ' +
            'counsel anyway. (Faith +' + faithDelta + ')'
          : k.name + ' hears only wind. He rises and decides alone. ' +
            '(Faith ' + faithDelta + ')') +
            (silentDiplo ? ' ' + silentDiplo : ''),
        decree: k.decree ? k.decree.id : null };
      if (state.stats) state.stats.counselSilence =
        (state.stats.counselSilence || 0) + 1;
      log(state, '🤫 You stay silent. ' + outcome.text, 'god');
      p.history.push({ day: state.day, kind: prayer.kind, title: prayer.title,
                       advice: 'Stayed silent', leaning: null, result: 'silent' });
    } else {
      var option = typeof choice === 'number' ? prayer.options[choice]
        : prayer.options.filter(function (o) { return o.leaning === choice; })[0] ||
          prayer.options[0];
      var roll = compliance(state, option);
      if (state.stats) {
        var statKey = roll.outcome === 'follow' ? 'counselFollowed'
          : roll.outcome === 'partly' ? 'counselPartly' : 'counselIgnored';
        state.stats[statKey] = (state.stats[statKey] || 0) + 1;
      }
      var why = roll.factors.length ? roll.factors.join('; ') : 'the moment moved him';
      if (roll.outcome === 'ignore') {
        SC.king.issueDecree(state); // his own brain decides instead
        var ignoreDiplo = (DIPLO_KINDS[prayer.kind] && SC.rivals)
          ? SC.rivals.kingDecidesDiplomacy(state, prayer) : '';
        outcome = { result: 'ignore', prayerKind: prayer.kind,
          title: 'He bows — and disobeys',
          text: k.name + ' hears your counsel (“' + option.label + '”) ' +
            'but will not follow it: ' + why + '. Instead he decrees: ' +
            k.decree.label + '.' +
            (ignoreDiplo ? ' ' + ignoreDiplo : ''),
          decree: k.decree.id, score: roll.score };
        log(state, '👑 ' + outcome.text, 'god');
      } else {
        var duration = forceDecree(state, option, roll.outcome);
        var effectMsg = '';
        if (option.effect && option.effect.indexOf('research:') === 0 &&
            SC.research) {
          var techId2 = option.effect.slice('research:'.length);
          SC.research.nudge(state, techId2);
          SC.research.start(state, 0, techId2);
          effectMsg = 'A scholar is set to study ' +
            SC.research.TECHS[techId2].name + '.';
        } else if (option.effect && option.effect.indexOf('diplo:') === 0 &&
            SC.rivals && SC.rivals.applyCounselEffect)
          effectMsg = SC.rivals.applyCounselEffect(state, option,
                        roll.outcome, prayer.context);
        else if (option.effect && SC.events && SC.events.applyCounselEffect)
          effectMsg = SC.events.applyCounselEffect(state, option, roll.outcome);
        var transformMsg = applyShaping(state, option, roll.outcome);
        outcome = { result: roll.outcome, prayerKind: prayer.kind,
          title: roll.outcome === 'follow' ? 'He obeys gladly'
                                           : 'He follows, half-heartedly',
          text: (roll.outcome === 'follow'
            ? k.name + ' obeys gladly — ' + why + '. '
            : k.name + ' bows, but only half his heart is in it: ' + why +
              '. The decree will be brief. ') +
            'Decree: ' + SC.king.DECREES[option.decree].label + '.' +
            (effectMsg ? ' ' + effectMsg : '') +
            (transformMsg ? ' ✨ ' + transformMsg : ''),
          decree: option.decree, score: roll.score, duration: duration,
          transform: transformMsg };
        log(state, '🙏 ' + outcome.text.replace(/ ✨ .*$/, ''), 'god');
        p.judgements.push({
          dueAt: state.time + CFG.PRAYER.JUDGE_SECONDS,
          metric: option.metric,
          baseline: metricValue(state, option.metric, prayer.context),
          context: prayer.context,
          label: option.label, leaning: option.leaning,
          result: roll.outcome, day: state.day
        });
      }
      p.history.push({ day: state.day, kind: prayer.kind, title: prayer.title,
                       advice: option.label, leaning: option.leaning,
                       result: roll.outcome });
    }
    if (p.history.length > 30) p.history.splice(0, p.history.length - 30);
    p.phase = 'none'; p.current = null; p.resolved++;
    p.lastResolvedAt = state.time;
    // v1.4: a periodic (or founding) prayer resets the periodic
    // timer fully; other prayers only push it part-way — trade/event
    // prayers used to starve it forever, so a pious king never
    // actually out-prayed anyone.
    if (prayer.kind === 'periodic' || prayer.kind === 'founding' ||
        p.nextPeriodicAt > 90000)
      p.nextPeriodicAt = state.time + periodicInterval(state);
    else
      p.nextPeriodicAt = Math.max(p.nextPeriodicAt,
        state.time + periodicInterval(state) *
          (has(state, 'pious') ? 0.5 : 0.85));
    p.lastOutcome = outcome;
    if (k.actionPhase === 'wait' && k.waitT > 30) k.waitT = 2.5;
    return outcome;
  }

  // ---------- judging past counsel ----------
  var JUDGE = { // [goodGain, badLoss] per metric, over ~1 in-game day
    food: [6, -18], wood: [10, -25], stone: [8, -20], housing: [1, -1],
    buildings: [1, -1], explored: [60, 5], rests: [2, 0], faith: [2, -4],
    happiness: [3, -8], safety: [4, -10], pop: [1, -1],
    relations: [6, -16], iron: [4, -4], gold: [4, -6],
    research: [0.25, -0.1]
  };
  // Metrics where DOWN is good: [goodDrop, badRise].
  var JUDGE_INVERSE = { unrest: [-8, 12] };
  function processJudgements(state, force) {
    var p = state.prayer;
    if (!p) return;
    for (var i = p.judgements.length - 1; i >= 0; i--) {
      var j = p.judgements[i];
      if (!force && state.time < j.dueAt) continue;
      p.judgements.splice(i, 1);
      var now = metricValue(state, j.metric, j.context);
      var gain = now - j.baseline;
      var verdict;
      if (JUDGE_INVERSE[j.metric]) {
        var ith = JUDGE_INVERSE[j.metric];
        verdict = gain <= ith[0] ? 'good' : gain >= ith[1] ? 'bad' : 'neutral';
      } else {
        var th = JUDGE[j.metric] || [1, -1];
        verdict = gain >= th[0] ? 'good' : gain <= th[1] ? 'bad' : 'neutral';
      }
      var theoMul = SC.research && SC.research.has(state, 'theology')
        ? 1.5 : 1;
      var trustDelta = Math.round((verdict === 'good' ? 7
        : verdict === 'bad' ? -7 : 1) * (verdict === 'bad' ? 1 : theoMul));
      var faithDelta = Math.round((verdict === 'good' ? 4
        : verdict === 'bad' ? -4 : 0) * (verdict === 'bad' ? 1 : theoMul));
      p.trust = clamp(p.trust + trustDelta, 0, 100);
      state.king.faith = clamp(state.king.faith + faithDelta, 0, 100);
      var metricName = { food: 'food in store', wood: 'wood in store',
        stone: 'stone in store', housing: 'spare housing',
        buildings: 'finished buildings', explored: 'known tiles',
        rests: 'rest breaks taken', faith: 'his faith',
        happiness: 'village happiness', unrest: 'unrest',
        safety: 'village safety', pop: 'population',
        relations: 'relations with the neighbours',
        iron: 'iron in store', gold: 'gold in store',
        research: 'knowledge gained' }[j.metric];
      log(state, verdict === 'good'
        ? '✨ Your counsel bore fruit: ' + metricName + ' went ' +
          j.baseline + ' → ' + now + ' since “' + j.label + '” ' +
          state.king.firstName + ' trusts your voice more. (Trust +' +
          trustDelta + ', now ' + Math.round(p.trust) + ')'
        : verdict === 'bad'
        ? '🌧️ Your counsel soured: ' + metricName + ' went ' + j.baseline +
          ' → ' + now + ' since “' + j.label + '” ' +
          state.king.firstName + ' trusts your voice less. (Trust ' +
          trustDelta + ', now ' + Math.round(p.trust) + ')'
        : 'Your counsel held steady: ' + metricName + ' ' + j.baseline +
          ' → ' + now + '. (Trust +' + trustDelta + ')', 'god');
      j.verdict = verdict; j.now = now; j.gain = gain;
      p.lastJudgement = j;
    }
  }

  // ---------- tick (called from ai.tick) ----------
  function tick(state, dt) {
    var p = state.prayer;
    if (!p) return;
    processJudgements(state, false);
    if (p.boost && state.time >= p.boost.until) clearBoost(state);
    // Track building completions for idle-drift / milestones.
    if (state.stats.built > p.builtSeen) {
      p.builtSeen = state.stats.built;
      p.lastBuildingDoneAt = state.time;
    }
    if (p.phase === 'going') {
      if (kingAtShrine(state) && !state.king.moving) arrive(state);
      return;
    }
    if (p.phase === 'kneeling') {
      p.kneelT -= dt;
      if (p.kneelT <= 0) {
        p.phase = 'open';
        if (SC.sound) SC.sound.play('prayer');
        maybeAutoAnswer(state);
      }
      return;
    }
    if (p.phase === 'open') { maybeAutoAnswer(state); return; }
    p.checkT -= dt;
    if (p.checkT <= 0) {
      p.checkT = 1;
      var kind = detectTrigger(state);
      if (kind) startPrayer(state, kind);
    }
  }
  // Headless safety: auto-answer mode (tests) or fast-forward resolves
  // prayers instead of deadlocking on a card nobody can tap. In normal
  // play neither is set and the card waits for Cat, sim paused.
  function maybeAutoAnswer(state) {
    var p = state.prayer;
    if (p.phase !== 'open') return;
    if (p.autoPray !== null && p.autoPray !== undefined) {
      var choice = typeof p.autoPray === 'function'
        ? p.autoPray(p.current) : p.autoPray;
      answer(state, choice === 'first' ? 0 : choice);
    } else if (state._fastForward) {
      answer(state, 'silent');
    }
  }

  SC.prayer = {
    LEANINGS: LEANINGS, AXES: AXES, AXIS_LABEL: AXIS_LABEL,
    SITUATIONS: SITUATIONS,
    initState: initState, reset: reset, tick: tick,
    forcePrayer: forcePrayer, requestPrayer: requestPrayer,
    answer: answer, arrive: arrive,
    compliance: compliance, alignment: alignment,
    processJudgements: processJudgements, facts: facts,
    kingAtShrine: kingAtShrine
  };
})();
