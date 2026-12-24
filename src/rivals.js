/* SHRINE & CROWN — rivals.js  (Stage 5: rival villages, trade, alliances, war)
   Three neighbouring villages with their own rulers (same trait system),
   a lighter-but-real economy, visible villagers, and a diplomacy layer
   over all four villages (index 0 = the player). Caravans, raiding
   parties and war armies are visible units that march the map.
   The god cannot influence rivals at all — only the player's king hears
   counsel, at first contact / offers / war / betrayal / peace prayers.
   Pure logic: browser + Node. Loaded after events.js, before economy.js;
   state is created in economy.createGame via initState. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};
  var CFG = SC.CFG;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function log(state, msg, kind) { SC.economy.log(state, msg, kind || 'diplomacy'); }
  function banner(state, text, kind) {
    if (SC.people) SC.people.setBanner(state, text, kind || 'diplomacy', 16);
  }
  function hasTraits(traits, id) { return traits.indexOf(id) >= 0; }
  function tileCenter(tx, ty) { return SC.economy.tileCenter(tx, ty); }

  var VILLAGE_NAMES = ['Emberfall', 'Thornwick', 'Stonehollow', 'Mistvale',
    'Goldmere', 'Wolfden', 'Ravenmoor', 'Highmere', 'Ashford', 'Briarholt'];
  var BANNERS = [
    { color: '#c9403d', name: 'crimson' },
    { color: '#3d6fc9', name: 'azure' },
    { color: '#8a4fc9', name: 'violet' },
    { color: '#3da35d', name: 'green' },
    { color: '#d97b2b', name: 'amber' },
    { color: '#2b9db3', name: 'teal' }
  ];
  var RES = ['food', 'wood', 'stone', 'iron', 'gold'];

  // ---------- village adapters (0 = player, 1..3 = rivals) ----------
  function rival(state, idx) { return state.rivals[idx - 1] || null; }
  function villageName(state, idx) {
    return idx === 0 ? 'your village' : rival(state, idx).name;
  }
  function villageTitle(state, idx) {
    return idx === 0 ? 'Your village' : rival(state, idx).name;
  }
  function rulerOf(state, idx) {
    return idx === 0 ? state.king : rival(state, idx).ruler;
  }
  function traitsOf(state, idx) { return rulerOf(state, idx).traits; }
  function stockOf(state, idx) {
    return idx === 0 ? state.stock : rival(state, idx).stock;
  }
  function popOf(state, idx) {
    return idx === 0 ? SC.economy.population(state) : Math.round(rival(state, idx).pop);
  }
  function centerOf(state, idx) {
    if (idx === 0) return state.map.start;
    var r = rival(state, idx);
    return { x: r.x, y: r.y };
  }
  function buildingsOf(state, idx) {
    if (idx === 0) return state.buildings;
    return state.rivalBuildings.filter(function (b) { return b.owner === idx; });
  }
  function countBuildings(state, idx, type) {
    return buildingsOf(state, idx).filter(function (b) {
      return b.type === type && b.done;
    }).length;
  }
  function housingOf(state, idx) {
    if (idx === 0) return SC.economy.housingCap(state);
    return countBuildings(state, idx, 'house') * 4;
  }
  function militiaOf(state, idx) {
    if (idx === 0)
      return state.peasants.filter(function (p) { return p.militia; }).length;
    return Math.round(rival(state, idx).militia);
  }
  function strengthOf(state, idx) {
    var stock = stockOf(state, idx);
    var ironBonus = 1 + Math.min(0.45, (stock.iron || 0) / 160);
    // Stage 6 research: forged spears + fortified towers.
    var ironwork = SC.research && SC.research.has(state, 'ironworking', idx)
      ? 1.35 : 1;
    var towerEach = SC.research && SC.research.has(state, 'fortification', idx)
      ? 3.6 : 2.3;
    var towers = countBuildings(state, idx, 'watchtower');
    var adults = idx === 0
      ? state.peasants.filter(function (p) {
          return !SC.people || SC.people.isAdult(p);
        }).length
      : popOf(state, idx) * 0.8;
    return +(militiaOf(state, idx) * 1.7 * ironBonus * ironwork *
             SC.buildings.effects(state, idx).militiaStrength *
             SC.buildings.effects(state, idx).cavalry +
             towers * towerEach +
             adults * 0.34 +
             (SC.walls ? SC.walls.strengthAdd(state, idx) : 0)).toFixed(1);
  }
  function distance(state, a, b) {
    var ca = centerOf(state, a), cb = centerOf(state, b);
    return Math.hypot(ca.x - cb.x, ca.y - cb.y);
  }
  function discovered(state, idx) {
    return idx === 0 || rival(state, idx).discovered;
  }

  // ---------- relations ----------
  function rel(state, a, b) { return state.diplomacy.relations[a][b]; }
  function addRel(state, a, b, delta) {
    var d = state.diplomacy;
    d.relations[a][b] = clamp(d.relations[a][b] + delta, -100, 100);
    d.relations[b][a] = d.relations[a][b];
    return d.relations[a][b];
  }
  // v1.5 rival memory: grudges + trade dependence shape decisions.
  function memory(state) {
    var d = state.diplomacy;
    if (!d.memory) {
      var z = function () { return [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]; };
      d.memory = { grudge: z(), trades: z(), raidsSuffered: [0,0,0,0] };
    }
    return d.memory;
  }
  function noteGrudge(state, victim, offender, amt) {
    var m = memory(state);
    m.grudge[victim][offender] =
      clamp(m.grudge[victim][offender] + amt, 0, 60);
    m.raidsSuffered[victim]++;
  }
  function allied(state, a, b) { return !!state.diplomacy.alliances[a][b]; }
  function warKey(a, b) { return Math.min(a, b) + '-' + Math.max(a, b); }
  function atWar(state, a, b) { return !!state.diplomacy.wars[warKey(a, b)]; }
  function relationState(state, a, b) {
    if (atWar(state, a, b)) return 'War';
    if (allied(state, a, b)) return 'Allied';
    var r = rel(state, a, b);
    if (r <= -35) return 'Hostile';
    if (r >= 28) return 'Trade partners';
    return 'Neutral';
  }
  function dlog(state, text, a, b) {
    var d = state.diplomacy;
    d.log.push({ day: state.day, text: text });
    if (d.log.length > 60) d.log.shift();
    d.lastAction = text;
    if (a !== undefined && a !== 0 && b !== undefined && b !== 0 &&
        rival(state, a)) rival(state, a).lastAction = text;
    if (b !== undefined && b !== 0 && rival(state, b))
      rival(state, b).lastAction = text;
    // The god hears of player diplomacy always, and of rival diplomacy
    // only once both villages are known (rumours).
    if (a === 0 || b === 0) log(state, text, 'diplomacy');
    else if (a !== undefined && b !== undefined &&
             discovered(state, a) && discovered(state, b))
      log(state, 'Rumour: ' + text, 'diplomacy');
  }

  // ---------- creation ----------
  function addRivalBuilding(state, idx, type, x, y) {
    var def = CFG.BUILDINGS[type];
    var r = rival(state, idx);
    var fp = SC.footprint(state, type);
    var b = { id: state.nextId++, type: type, name: def.name, x: x, y: y,
              w: fp.w, h: fp.h, done: true,
              hp: (SC.research && SC.research.has(state, 'masonry', idx)) ? 130 : 100,
              burningUntil: 0,
              progress: def.buildSeconds, buildSeconds: def.buildSeconds,
              housing: def.housing, builderId: null, owner: idx,
              color: r.color };
    state.rivalBuildings.push(b);
    SC.economy.rebuildBlocked(state);
    return b;
  }
  function siteFree(state, x, y, w, h) {
    var m = state.map;
    for (var yy = y; yy < y + h; yy++)
      for (var xx = x; xx < x + w; xx++) {
        if (xx < 1 || yy < 1 || xx >= m.w - 1 || yy >= m.h - 1) return false;
        var i = yy * m.w + xx;
        if (m.terrain[i] === SC.T.WATER || m.terrain[i] === SC.T.SAND) return false;
        if (m.node[i] !== SC.N.NONE) return false;
        if (state.blocked && state.blocked[i]) return false;
      }
    return true;
  }
  function findRivalSite(state, idx, type) {
    // v1.2: rivals use the same zoned village planner as the player
    // (plaza, streets, neighbourhoods) so their towns look planned too.
    if (SC.ai && SC.ai.planSite) {
      var planned = SC.ai.planSite(state, idx, type);
      if (planned) return planned;
    }
    var def = SC.footprint(state, type), c = centerOf(state, idx);
    var best = null, bestScore = -1e9;
    for (var r = 6; r <= 22; r++)
      for (var y = c.y - r; y <= c.y + r; y++)
        for (var x = c.x - r; x <= c.x + r; x++) {
          if (Math.max(Math.abs(x - c.x), Math.abs(y - c.y)) !== r) continue;
          if (!siteFree(state, x, y, def.w, def.h)) continue;
          var fertile = 0;
          for (var yy = y; yy < y + def.h; yy++)
            for (var xx = x; xx < x + def.w; xx++)
              if (state.map.terrain[yy * state.map.w + xx] === SC.T.FERTILE) fertile++;
          var score = -r * 3 + state.rng.next() * 3 +
            (type === 'farm' ? fertile * 6 : 0);
          if (type === 'farm' && fertile < 8) score -= 40;
          if (score > bestScore) { bestScore = score; best = { x: x, y: y }; }
        }
    return best;
  }

  function initState(state) {
    var rng = SC.rng.make('rivals:' + state.seed);
    var sites = state.map.rivalSites || [];
    var names = rng.shuffle(VILLAGE_NAMES.slice());
    var banners = rng.shuffle(BANNERS.slice());
    state.rivals = [];
    state.rivalBuildings = [];
    var usedRulerNames = [state.king.firstName];
    sites.slice(0, CFG.RIVALS.COUNT).forEach(function (site, i) {
      var idx = i + 1;
      var ruler = null, tries = 0;
      do {
        ruler = SC.king.generate(state.seed + ':rival' + idx + ':' + tries);
        tries++;
      } while (usedRulerNames.indexOf(ruler.firstName) >= 0 && tries < 14);
      usedRulerNames.push(ruler.firstName);
      ruler.age = 25 + rng.int(0, 18);
      // Local deposits shape what they can mine/trade.
      var ironNear = 0, goldNear = 0, m = state.map;
      for (var y = site.y - 32; y <= site.y + 32; y++)
        for (var x = site.x - 32; x <= site.x + 32; x++) {
          if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue;
          var nd = m.node[y * m.w + x];
          if (nd === SC.N.IRON) ironNear++;
          if (nd === SC.N.GOLD) goldNear++;
        }
      var r = {
        index: idx, name: names[i], color: banners[i].color,
        colorName: banners[i].name, x: site.x, y: site.y,
        ruler: ruler, pop: 6, militia: hasTraits(ruler.traits, 'warlike') ||
          hasTraits(ruler.traits, 'paranoid') ? 2 : 1,
        stock: { food: 115, wood: 75, stone: 38, iron: ironNear ? 8 : 0,
                 gold: goldNear ? 5 : 0 },
        happiness: 64, unrest: 6, discovered: false, discoveredDay: null,
        ironNear: ironNear, goldNear: goldNear,
        buildT: rng.range(0.5, 1.2), decisionT: rng.range(1.0, 2.0),
        lastAction: 'Smoke rises beyond the fog.',
        agents: [], successions: 0
      };
      state.rivals.push(r);
      // Starting village, mirroring the player's shape.
      addRivalBuilding(state, idx, 'townhall', site.x - 3, site.y - 6);
      addRivalBuilding(state, idx, 'shrine', site.x + 4, site.y - 6);
      addRivalBuilding(state, idx, 'house', site.x - 8, site.y - 2);
      addRivalBuilding(state, idx, 'house', site.x + 6, site.y + 3);
      addRivalBuilding(state, idx, 'house', site.x - 7, site.y + 5);
      var farmSite = findRivalSite(state, idx, 'farm');
      if (farmSite) addRivalBuilding(state, idx, 'farm', farmSite.x, farmSite.y);
      // Visible villagers + the ruler at the town hall.
      for (var a = 0; a < CFG.RIVALS.AGENTS_PER_VILLAGE; a++) {
        var c = tileCenter(site.x + rng.int(-8, 8), site.y + rng.int(-4, 8));
        r.agents.push({ id: state.nextId++, name: SC.names.peasant(rng, []),
          owner: idx, color: r.color, sprite: 'peasant' + (1 + (a % 3)),
          x: c.x, y: c.y, tx: c.x, ty: c.y, waitT: rng.range(0, 4),
          bob: rng.range(0, 6.28), facing: 1, moving: false, isRuler: false });
      }
      var rc = tileCenter(site.x + 2, site.y - 2);
      r.agents.push({ id: state.nextId++, name: ruler.name, owner: idx,
        color: r.color, sprite: 'king', x: rc.x, y: rc.y, tx: rc.x, ty: rc.y,
        waitT: 2, bob: 0, facing: 1, moving: false, isRuler: true });
    });

    var n = state.rivals.length + 1;
    var relations = [], alliances = [];
    for (var a = 0; a < n; a++) {
      relations.push([]); alliances.push([]);
      for (var b = 0; b < n; b++) {
        relations[a].push(0); alliances[a].push(false);
      }
    }
    state.diplomacy = {
      relations: relations, alliances: alliances, wars: {},
      parties: [], log: [], lastAction: 'No neighbours known yet.',
      threatLevel: 0, pendingPrayers: [], pairCooldown: {},
      playerDecisionT: 1.6, checkT: 0.5, partySeq: 0,
      counts: { trades: 0, gifts: 0, alliances: 0, betrayals: 0,
                raids: 0, wars: 0, battles: 0, peaces: 0, tributes: 0 }
    };
    for (var i = 0; i < n; i++)
      for (var j = i + 1; j < n; j++) {
        var base = rng.int(-8, 12);
        [i, j].forEach(function (v) {
          var t = traitsOf(state, v);
          if (hasTraits(t, 'kind') || hasTraits(t, 'generous')) base += 6;
          if (hasTraits(t, 'warlike') || hasTraits(t, 'cruel')) base -= 8;
          if (hasTraits(t, 'greedy')) base -= 4;
          if (hasTraits(t, 'paranoid')) base -= 5;
        });
        if (distance(state, i, j) < 76) base -= 5; // close borders rub
        relations[i][j] = relations[j][i] = clamp(base, -45, 45);
      }
    SC.economy.rebuildBlocked(state);
    return state.diplomacy;
  }

  // ---------- discovery ----------
  function directionHint(state, idx) {
    var c = centerOf(state, idx), s = state.map.start;
    var dx = c.x - s.x, dy = c.y - s.y;
    var ns = dy < -12 ? 'north' : dy > 12 ? 'south' : '';
    var ew = dx < -12 ? 'west' : dx > 12 ? 'east' : '';
    return (ns + ew) || 'nearby';
  }
  function discoverRival(state, rivalIndex, how) {
    var r = state.rivals[rivalIndex];
    if (!r || r.discovered) return false;
    r.discovered = true;
    r.discoveredDay = state.day;
    // Scouts/caravans report the village: lift fog around it.
    var m = state.map;
    for (var yy = r.y - 18; yy <= r.y + 18; yy++)
      for (var xx = r.x - 18; xx <= r.x + 18; xx++) {
        if (xx < 0 || yy < 0 || xx >= m.w || yy >= m.h) continue;
        if (Math.hypot(xx - r.x, yy - r.y) <= 19) {
          var ei = yy * m.w + xx;
          if (!state.explored[ei]) {
            state.explored[ei] = 1;
            state.exploredCount = (state.exploredCount || 0) + 1;
          }
        }
      }
    r.lastAction = 'First contact with your village.';
    var msg = '🧭 First contact: ' + r.name + ' (' + r.colorName +
      ' banners) lies to the ' + directionHint(state, r.index) +
      ', ruled by ' + r.ruler.name + ' — ' +
      SC.king.traitNames(r.ruler).join(', ') + '.';
    dlog(state, msg, 0, r.index);
    banner(state, '🧭 First contact — ' + r.name + ', ruled by ' +
      r.ruler.name, 'diplomacy');
    queuePrayer(state, 'first_contact', { rival: r.index, how: how || 'scouts' }, false);
    return true;
  }
  function checkDiscovery(state) {
    state.rivals.forEach(function (r, i) {
      if (r.discovered) return;
      var m = state.map, seen = false;
      for (var y = r.y - 14; y <= r.y + 14 && !seen; y++)
        for (var x = r.x - 14; x <= r.x + 14; x++) {
          if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue;
          if (Math.hypot(x - r.x, y - r.y) <= 15 &&
              state.explored[y * m.w + x]) { seen = true; break; }
        }
      if (!seen) {
        seen = state.peasants.some(function (p) {
          return Math.hypot(p.x / CFG.TILE - r.x, p.y / CFG.TILE - r.y) < 18;
        });
      }
      if (seen) discoverRival(state, i, 'scouts');
    });
  }

  // ---------- prayer queue (key diplomatic moments) ----------
  function queuePrayer(state, kind, context, crisis) {
    var d = state.diplomacy;
    if (d.pendingPrayers.some(function (q) {
          return q.kind === kind && q.context.rival === context.rival;
        })) return;
    var entry = { kind: kind, context: context, crisis: !!crisis };
    if (crisis) {
      // Crises jump ahead of ordinary queued moments (Stage 6 fix:
      // a war prayer could starve behind first-contact/trade offers).
      var at = 0;
      while (at < d.pendingPrayers.length && d.pendingPrayers[at].crisis) at++;
      d.pendingPrayers.splice(at, 0, entry);
    } else d.pendingPrayers.push(entry);
  }
  function tickPrayerQueue(state) {
    var d = state.diplomacy;
    if (!d.pendingPrayers.length || !state.prayer ||
        state.prayer.phase !== 'none' || !state.prayer.foundingDone) return;
    var qi = 0;
    for (var i = 0; i < d.pendingPrayers.length; i++)
      if (d.pendingPrayers[i].crisis) { qi = i; break; }
    var q = d.pendingPrayers[qi];
    if (SC.prayer.requestPrayer(state, q.kind, q.crisis, q.context))
      d.pendingPrayers.splice(qi, 1);
  }

  // ---------- parties: caravans, raids, armies ----------
  function townhallTile(state, idx) {
    var th = buildingsOf(state, idx).filter(function (b) {
      return b.type === 'townhall';
    })[0];
    var c = centerOf(state, idx);
    return th ? { x: th.x + Math.floor(th.w / 2), y: th.y + th.h } : { x: c.x, y: c.y + 4 };
  }
  function partyPath(state, from, to) {
    var a = townhallTile(state, from), b = townhallTile(state, to);
    var path = null;
    if (SC.ai && SC.ai.findPath) {
      path = SC.ai.findPath(state, a.x, a.y, b.x, b.y);
      if (!path) {
        // Target tile may be blocked; try its neighbours.
        var offs = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
        for (var i = 0; i < offs.length && !path; i++)
          path = SC.ai.findPath(state, a.x, a.y, b.x + offs[i][0], b.y + offs[i][1]);
      }
    }
    if (!path || !path.length) {
      // Straight-line fallback (bridges/fords in spirit): sampled tiles.
      path = [];
      var steps = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y)));
      for (var s = 1; s <= steps; s++)
        path.push({ x: Math.round(a.x + (b.x - a.x) * s / steps),
                    y: Math.round(a.y + (b.y - a.y) * s / steps) });
    }
    return path;
  }
  function spawnParty(state, kind, from, to, opts) {
    opts = opts || {};
    var d = state.diplomacy;
    if (d.parties.length >= CFG.RIVALS.MAX_PARTIES && !opts.force) return null;
    var path = partyPath(state, from, to);
    // v1.4: raiders/armies cannot path through an intact ring —
    // they march to the outside of the nearest gate and besiege it.
    if (kind !== 'caravan' && SC.walls && SC.walls.isIntact(state, to)) {
      var atk = SC.walls.attackTarget(state, to, townhallTile(state, from));
      if (atk && SC.ai && SC.ai.findPath) {
        var a0 = townhallTile(state, from);
        var sp = SC.ai.findPath(state, a0.x, a0.y, atk.outside.x, atk.outside.y);
        if (sp && sp.length) path = sp;
      }
    }
    var start = tileCenter(townhallTile(state, from).x, townhallTile(state, from).y);
    var count = opts.count || (kind === 'caravan' ? 2 : 4);
    var units = [];
    for (var i = 0; i < count; i++) {
      units.push({ x: start.x + (i % 3 - 1) * 22, y: start.y + Math.floor(i / 3) * 22,
                   hp: 100, sprite: 'peasant' + (1 + (i % 3)),
                   bob: state.rng.range(0, 6.28), facing: 1, moving: true });
    }
    var party = {
      id: ++d.partySeq, kind: kind, from: from, to: to,
      phase: 'marching', path: path, pathI: 0, dist: 0,
      x: start.x, y: start.y, units: units,
      speed: kind === 'caravan'
        ? 96 * SC.buildings.effects(state, from).caravanSpeed : 84,
      wagon: kind === 'caravan', // v1.5 visible merchant wagon
      guards: kind === 'caravan' &&
        (countBuildings(state, from, 'barracks') > 0 ||
         countBuildings(state, from, 'stables') > 0) ? 1 : 0,
      raidT: state.rng.range(25, 70), facing: 1,
      cargo: opts.cargo || null, payment: opts.payment || null,
      loot: {}, battleT: 0, rounds: 0,
      pool: 0, poolMax: 0, defPool: 0, defPoolMax: 0,
      color: from === 0 ? '#ffd34d' : rival(state, from).color,
      warKey: opts.warKey || null, tribute: !!opts.tribute
    };
    d.parties.push(party);
    return party;
  }
  function moveParty(state, party, dt) {
    var target = party.path[party.pathI];
    if (!target) return true;
    var c = tileCenter(target.x, target.y);
    var dx = c.x - party.x, dy = c.y - party.y;
    var dist = Math.hypot(dx, dy), step = party.speed * dt;
    if (dist <= step) {
      party.x = c.x; party.y = c.y; party.pathI++;
      if (party.pathI >= party.path.length) return true;
    } else {
      party.x += dx / dist * step; party.y += dy / dist * step;
    }
    if (dx < -1) party.facing = -1; else if (dx > 1) party.facing = 1;
    party.units.forEach(function (u, i) {
      var back = i * 26;
      var ux = party.x - (dist ? dx / dist * back : 0) + (i % 2 ? 14 : -14);
      var uy = party.y - (dist ? dy / dist * back : 0) + (i % 3) * 9;
      u.facing = ux < u.x - 1 ? -1 : ux > u.x + 1 ? 1 : u.facing;
      u.x += (ux - u.x) * Math.min(1, dt * 3.2);
      u.y += (uy - u.y) * Math.min(1, dt * 3.2);
      u.bob += dt * 9; u.moving = true;
    });
    return false;
  }
  function removeParty(state, party) {
    var i = state.diplomacy.parties.indexOf(party);
    if (i >= 0) state.diplomacy.parties.splice(i, 1);
  }
  function sendHome(state, party) {
    party.phase = 'returning';
    // Path from where the party stands (outside a held gate, or
    // inside after a breach — out through the gap/gate) home.
    var home = townhallTile(state, party.from);
    var px = Math.floor(party.x / CFG.TILE), py = Math.floor(party.y / CFG.TILE);
    var path = SC.ai && SC.ai.findPath
      ? SC.ai.findPath(state, px, py, home.x, home.y) : null;
    party.path = (path && path.length) ? path
      : partyPath(state, party.to, party.from);
    party.pathI = 0;
    var tmp = party.from; party.from = party.to; party.to = tmp;
  }

  function deliverCargo(state, party) {
    // Cargo was deducted from the sender at departure.
    var cargo = party.cargo;
    if (!cargo) return;
    var recv = stockOf(state, party.to);
    recv[cargo.res] = (recv[cargo.res] || 0) + cargo.amt;
    if (party.kind === 'caravan' && cargo.trade) {
      var pay = party.payment;
      var payer = stockOf(state, party.to);
      var paid = Math.min(payer[pay.res] || 0, pay.amt);
      payer[pay.res] -= paid;
      party.cargo = { res: pay.res, amt: paid, trade: false, payment: true };
      addRel(state, party.from, party.to, allied(state, party.from, party.to) ? 9 : 7);
      dlog(state, '🐴 Trade caravan: ' + villageTitle(state, party.from) +
        ' delivered ' + cargo.amt + ' ' + cargo.res + ' to ' +
        villageName(state, party.to) + ' for ' + paid + ' ' + pay.res + '.',
        party.from, party.to);
    } else if (cargo.gift) {
      addRel(state, party.from, party.to, 11);
      dlog(state, '🎁 ' + villageTitle(state, party.from) + ' sends a gift of ' +
        cargo.amt + ' ' + cargo.res + ' to ' + villageName(state, party.to) +
        '. Relations warm.', party.from, party.to);
      party.cargo = null;
    } else if (cargo.tribute) {
      addRel(state, party.from, party.to, 4);
      dlog(state, '🪙 Tribute delivered: ' + cargo.amt + ' ' + cargo.res +
        ' from ' + villageName(state, party.from) + ' to ' +
        villageName(state, party.to) + '.', party.from, party.to);
      party.cargo = null;
    } else {
      party.cargo = null;
    }
  }

  // ---------- battle ----------
  function startBattle(state, party) {
    if (SC.sound) SC.sound.play('battle');
    party.phase = 'battling';
    party.battleT = 0; party.rounds = 0;
    var ironBonus = 1 + Math.min(0.45, (stockOf(state, party.from).iron || 0) / 160);
    party.poolMax = party.pool = party.units.length * 26 * ironBonus;
    var defStr = strengthOf(state, party.to);
    party.defPoolMax = party.defPool =
      Math.max(18, defStr * (party.kind === 'raid' ? 5.2 : 6.4) *
        (party.breachedWall ? 1.15 : 1)); // fighting at the breach
    if (SC.walls) SC.walls.noteRaid(state, party.to);
    party.defendersStart = militiaOf(state, party.to);
    if (party.to === 0) {
      state.village.trauma = clamp(state.village.trauma + 16, 0, 45);
      state.peasants.forEach(function (p) {
        if (!p.militia && (!SC.people || SC.people.isAdult(p)))
          p.fleeUntil = state.time + 14;
      });
      banner(state, (party.kind === 'raid' ? '⚔️ RAID! ' : '⚔️ BATTLE! ') +
        villageTitle(state, party.from) + ' attacks your village!', 'war');
    }
    if (party.from === 0)
      banner(state, '⚔️ Your militia attacks ' + villageName(state, party.to) + '!', 'war');
    dlog(state, '⚔️ Battle at ' + villageName(state, party.to) + ': ' +
      party.units.length + ' attackers from ' + villageName(state, party.from) +
      ' against strength ' + defStr + ' (' + militiaOf(state, party.to) +
      ' militia).', party.from, party.to);
  }
  function applyDefenderCasualties(state, party, deaths) {
    if (deaths <= 0) return 0;
    var idx = party.to;
    if (idx === 0) {
      // Pop floor: the village is mauled, never wiped out in Stage 5.
      var adults = state.peasants.filter(function (p) {
        return SC.people.isAdult(p) && !p.leaving;
      }).sort(function (a, b) {
        return (b.militia ? 1 : 0) - (a.militia ? 1 : 0);
      });
      var maxDeaths = Math.max(0, Math.min(state.peasants.length - 3,
        state.peasants.length <= 9 ? 1 : 2));
      var n = Math.min(deaths, maxDeaths, adults.length);
      for (var i = 0; i < n; i++)
        SC.people.killPerson(state, adults[i], 'battle');
      // Survivors of the militia are wounded, not all dead.
      state.peasants.forEach(function (p) {
        if (p.militia) p.health = clamp(p.health - 18, 12, 100);
      });
      return n;
    }
    var r = rival(state, idx);
    var maxD = Math.max(0, Math.min(Math.round(r.pop) - 3,
      r.pop <= 9 ? 1 : 2));
    var nd = Math.min(deaths, maxD);
    r.pop = Math.max(3, r.pop - nd);
    r.militia = Math.max(0, r.militia - nd);
    r.happiness = clamp(r.happiness - nd * 5, 5, 98);
    r.unrest = clamp(r.unrest + nd * 4, 0, 100);
    return nd;
  }
  function damageBuildings(state, party, severe) {
    var list = buildingsOf(state, party.to).filter(function (b) {
      return b.done && b.type !== 'townhall';
    });
    if (!list.length) return null;
    var b = state.rng.pick(list);
    b.hp = Math.max(severe ? 22 : 38, (b.hp === undefined ? 100 : b.hp) -
      (severe ? 46 : 28));
    if (party.to !== 0 && severe && b.hp <= 24 &&
        countBuildings(state, party.to, b.type) > 1) {
      var i = state.rivalBuildings.indexOf(b);
      if (i >= 0) state.rivalBuildings.splice(i, 1);
      SC.economy.rebuildBlocked(state);
      return b.name + ' burned';
    }
    return b.name + ' damaged';
  }
  function finishBattle(state, party) {
    var d = state.diplomacy;
    d.counts.battles++;
    if (state.stats) state.stats.battles = (state.stats.battles || 0) + 1;
    var atkAlive = Math.max(0, Math.ceil(party.pool / 26));
    var atkDead = party.units.length - atkAlive;
    var defFracLost = 1 - party.defPool / Math.max(1, party.defPoolMax);
    var defDeaths = Math.round(defFracLost *
      Math.max(1, party.defendersStart || 1) * 0.8);
    var attackerWon = party.defPool <= party.defPoolMax * 0.36 &&
                      party.pool > party.poolMax * 0.30;
    var realDefDeaths = applyDefenderCasualties(state, party, defDeaths);
    // Attacker casualties come out of their militia/population.
    if (party.from !== 0 && atkDead > 0) {
      var ar = rival(state, party.from);
      ar.militia = Math.max(0, ar.militia - atkDead);
      ar.pop = Math.max(3, ar.pop - Math.floor(atkDead / 2));
    } else if (party.from === 0 && atkDead > 0) {
      var mine = state.peasants.filter(function (p) { return p.militia; });
      var maxD = Math.max(0, state.peasants.length - 3);
      for (var i = 0; i < Math.min(atkDead, mine.length, maxD); i++)
        SC.people.killPerson(state, mine[i], 'battle');
    }
    var lootText = '';
    var stock = stockOf(state, party.to);
    var lootFrac = attackerWon ? (party.kind === 'war' ? 0.26 : 0.17)
                                : (party.kind === 'raid' ? 0.05 : 0.02);
    ['food', 'wood', 'gold'].forEach(function (res) {
      var amt = Math.floor((stock[res] || 0) * lootFrac *
        (res === 'gold' ? 0.8 : 1));
      if (party.to === 0 && res === 'food')
        amt = Math.min(amt, Math.max(0, Math.floor(stock.food) - 24));
      if (amt > 0) {
        stock[res] -= amt;
        party.loot[res] = (party.loot[res] || 0) + amt;
      }
    });
    if (attackerWon && party.to === 0 && SC.living) {
      var stolenAnimals = SC.living.stealLivestock(state, 2);
      if (stolenAnimals.length)
        party.lootTextExtra = ' They drove off your ' +
          stolenAnimals.join(' and ') + '.';
    }
    var lootBits = Object.keys(party.loot).filter(function (r) {
      return party.loot[r] > 0;
    }).map(function (r) { return party.loot[r] + ' ' + r; });
    if (lootBits.length) lootText = ' They fled/took ' + lootBits.join(', ') + '.';
    if (party.lootTextExtra) lootText += party.lootTextExtra;
    var dmg = attackerWon ? damageBuildings(state, party, party.kind === 'war') : null;
    addRel(state, party.from, party.to, party.kind === 'war' ? -10 : -12);
    if (party.to === 0) {
      state.village.trauma = clamp(state.village.trauma + 12, 0, 45);
      state.village.morale = clamp(state.village.morale +
        (attackerWon ? -10 : 8), -25, 25);
      if (!attackerWon) state.village.loyaltyMod += 4;
    }
    if (state.stats && party.kind === 'war') {
      if ((party.from === 0 && attackerWon) ||
          (party.to === 0 && !attackerWon))
        state.stats.warsWon = (state.stats.warsWon || 0) + 1;
      else if (party.from === 0 || party.to === 0)
        state.stats.warsLost = (state.stats.warsLost || 0) + 1;
    }
    var war = party.warKey ? d.wars[party.warKey] : null;
    if (war) {
      war.exhaustion += attackerWon ? 26 : 18;
      if (attackerWon === (war.a === party.from)) war.score += 1;
      else war.score -= 1;
    }
    dlog(state, '⚔️ Battle at ' + villageName(state, party.to) + ': ' +
      (attackerWon
        ? villageTitle(state, party.from) + ' prevailed'
        : villageTitle(state, party.to) + ' held') +
      ' — ' + realDefDeaths + ' defender(s) fell, ' + atkDead +
      ' attacker(s) fell.' + lootText + (dmg ? ' ' + dmg + '.' : ''),
      party.from, party.to);
    if (party.to === 0 || party.from === 0)
      banner(state, attackerWon && party.to === 0
        ? '⚔️ Your village was mauled — loot taken, but the town hall stands.'
        : party.to === 0 ? '🛡️ Your militia held the village!'
        : attackerWon ? '⚔️ Victory at ' + villageName(state, party.to) + '!'
                      : '⚔️ Your attack was repelled.', 'war');
    party.units = party.units.slice(0, Math.max(1, atkAlive));
    party.cargo = null;
    sendHome(state, party);
  }
  function tickBattle(state, party, dt) {
    party.battleT -= dt;
    party.units.forEach(function (u) {
      u.bob += dt * 11;
      u.x += Math.sin(state.time * 3 + u.bob) * dt * 7;
      u.y += Math.cos(state.time * 2.6 + u.bob) * dt * 5;
    });
    if (party.battleT > 0) return;
    party.battleT = 1.15;
    party.rounds++;
    var defStr = strengthOf(state, party.to);
    var atkPower = Math.max(1, party.pool / 26) * 7.5;
    var defPower = Math.max(2, defStr) * (party.kind === 'raid' ? 1.95 : 2.25) *
      (party.breachedWall ? 1.15 : 1) *
      (party.to === 0 && SC.walls &&
       state.time < SC.walls.of(state, 0).manUntil ? 1.15 : 1);
    party.defPool -= atkPower * state.rng.range(0.75, 1.25);
    party.pool -= defPower * state.rng.range(0.75, 1.25);
    var alive = clamp(Math.ceil(party.pool / 26), 0, party.units.length);
    party.units.forEach(function (u, i) { u.hp = i < alive ? 70 : 0; });
    if (party.pool <= party.poolMax * 0.30 ||
        party.defPool <= party.defPoolMax * 0.36 || party.rounds >= 8)
      finishBattle(state, party);
  }
  // v1.4 siege: attackers batter the nearest gate/segment while
  // defenders shoot from the wall. Rout (pool <= 30%) or 50s of
  // failure = walls held, no loot. Breach = battle inside at the
  // gap, defenders fighting with a wall bonus.
  function startSiege(state, party) {
    var pt = { x: Math.floor(party.x / CFG.TILE),
               y: Math.floor(party.y / CFG.TILE) };
    var atk = SC.walls.attackTarget(state, party.to, pt);
    if (!atk) { startBattle(state, party); return; }
    if (SC.sound) SC.sound.play('battle');
    party.phase = 'sieging';
    party.siegeT = 0; party.battleT = 0; party.rounds = 0;
    party.siegeSeg = { x: atk.seg.x, y: atk.seg.y };
    var ironBonus = 1 + Math.min(0.45, (stockOf(state, party.from).iron || 0) / 160);
    party.poolMax = party.pool = party.units.length * 26 * ironBonus;
    var defStr = strengthOf(state, party.to);
    party.defPoolMax = party.defPool =
      Math.max(18, defStr * (party.kind === 'raid' ? 5.2 : 6.4));
    party.defendersStart = militiaOf(state, party.to);
    SC.walls.noteRaid(state, party.to);
    if (party.to === 0) {
      SC.walls.of(state, 0).siegeGate = atk.seg;
      state.village.trauma = clamp(state.village.trauma + 9, 0, 45);
      state.peasants.forEach(function (p) {
        if (!p.militia && (!SC.people || SC.people.isAdult(p)))
          p.fleeUntil = state.time + 14;
      });
      banner(state, '🛡️ SIEGE! ' + villageTitle(state, party.from) +
        ' is battering your ' +
        (atk.seg.kind === 'gate' ? 'gate' : 'wall') + '!', 'war');
    }
    if (party.from === 0)
      banner(state, '🛡️ Your militia besieges the walls of ' +
        villageName(state, party.to) + '!', 'war');
    dlog(state, '🛡️ Siege at ' + villageName(state, party.to) + ': ' +
      party.units.length + ' attackers batter the ' +
      (atk.seg.kind === 'gate' ? 'gate' : 'wall') + ' (' +
      Math.round(atk.seg.hp) + ' hp) against strength ' + defStr + '.',
      party.from, party.to);
  }
  function finishSiegeHeld(state, party) {
    var d = state.diplomacy;
    d.counts.battles++;
    if (state.stats) state.stats.battles = (state.stats.battles || 0) + 1;
    var atkAlive = Math.max(0, Math.ceil(party.pool / 26));
    var atkDead = party.units.length - atkAlive;
    if (party.from !== 0 && atkDead > 0) {
      var ar = rival(state, party.from);
      ar.militia = Math.max(0, ar.militia - atkDead);
      ar.pop = Math.max(3, ar.pop - Math.floor(atkDead / 2));
    } else if (party.from === 0 && atkDead > 0) {
      var mine = state.peasants.filter(function (p) { return p.militia; });
      var maxD = Math.max(0, state.peasants.length - 3);
      for (var i = 0; i < Math.min(atkDead, mine.length, maxD); i++)
        SC.people.killPerson(state, mine[i], 'battle');
    }
    addRel(state, party.from, party.to, -8);
    if (party.to === 0) {
      SC.walls.of(state, 0).siegeGate = null;
      state.village.morale = clamp(state.village.morale + 9, -25, 25);
      state.village.loyaltyMod += 4;
    }
    var war = party.warKey ? d.wars[party.warKey] : null;
    if (war) {
      war.exhaustion += 14;
      if (war.a === party.to) war.score += 1; else war.score -= 1;
    }
    dlog(state, '🛡️ The walls of ' + villageName(state, party.to) +
      ' held — ' + villageTitle(state, party.from) + ' broke off ' +
      'the siege, ' + atkDead + ' attacker(s) fallen, no loot taken.',
      party.from, party.to);
    if (party.to === 0 || party.from === 0)
      banner(state, party.to === 0
        ? '🛡️ The walls held! The attackers flee empty-handed.'
        : '🛡️ Their walls held — your attack is repelled.', 'war');
    party.units = party.units.slice(0, Math.max(1, atkAlive));
    party.cargo = null;
    sendHome(state, party);
  }
  function tickSiege(state, party, dt) {
    party.siegeT += dt;
    party.units.forEach(function (u) {
      u.bob += dt * 11;
      u.x += Math.sin(state.time * 3 + u.bob) * dt * 7;
      u.y += Math.cos(state.time * 2.6 + u.bob) * dt * 5;
    });
    var found = SC.walls.segmentAt(state, party.siegeSeg.x, party.siegeSeg.y);
    var seg = found ? found.seg : null;
    if (!seg || seg.hp <= 0) { // already breached: pour inside
      party.breachedWall = true;
      if (party.to === 0) SC.walls.of(state, 0).siegeGate = null;
      var th = townhallTile(state, party.to);
      var pt = { x: Math.floor(party.x / CFG.TILE),
                 y: Math.floor(party.y / CFG.TILE) };
      var path = SC.ai.findPath(state, pt.x, pt.y, th.x, th.y);
      party.path = (path && path.length) ? path
        : partyPath(state, party.from, party.to);
      party.pathI = 0; party.phase = 'marching';
      return;
    }
    var ironBonus = 1 + Math.min(0.45, (stockOf(state, party.from).iron || 0) / 160);
    var alive = Math.max(1, party.pool / 26);
    SC.walls.damageSegment(state, party.to, seg,
      alive * 1.6 * ironBonus * dt, 'battered down');
    var defStr = strengthOf(state, party.to);
    var manMul = party.to === 0 &&
      state.time < SC.walls.of(state, 0).manUntil ? 1.35 : 1;
    party.pool -= Math.max(2, defStr) * 0.55 * manMul * dt *
      state.rng.range(0.85, 1.15);
    var aliveN = clamp(Math.ceil(party.pool / 26), 0, party.units.length);
    party.units.forEach(function (u, i) { u.hp = i < aliveN ? 70 : 0; });
    if (seg.hp <= 0) return; // breach handled next tick (pour inside)
    if (party.pool <= party.poolMax * 0.30 || party.siegeT > 50)
      finishSiegeHeld(state, party);
  }
  function tickParties(state, dt) {
    var d = state.diplomacy;
    d.parties.slice().forEach(function (party) {
      // v1.5: merchant wagons can be waylaid on the road.
      if (party.kind === 'caravan' && party.phase === 'marching' &&
          party.cargo && party.cargo.amt > 0) {
        party.raidT = (party.raidT === undefined ? 40 : party.raidT) - dt;
        if (party.raidT <= 0) {
          party.raidT = state.rng.range(45, 95);
          var warRisk = Object.keys(d.wars).length > 0 ? 0.05 : 0;
          var pRaid = (0.055 + warRisk) * (party.guards ? 0.35 : 1);
          if (state.rng.chance(pRaid)) {
            var stolen = Math.max(1, Math.floor(party.cargo.amt * 0.4));
            party.cargo.amt -= stolen;
            state.diplomacy.counts.wagonRaids =
              (state.diplomacy.counts.wagonRaids || 0) + 1;
            if (state.stats) state.stats.wagonRaids =
              (state.stats.wagonRaids || 0) + 1;
            dlog(state, '🐴 Bandits waylaid the wagon from ' +
              villageName(state, party.from) + ' and made off with ' +
              stolen + ' ' + party.cargo.res + '.' +
              (party.guards ? ' The guard drove them off before worse.'
                            : ' No guard rode with it.'),
              party.from, party.to);
            if (party.from === 0 || party.to === 0)
              banner(state, '🐴 Your trade wagon was raided on the road!',
                'warn');
          }
        }
      }
      if (party.phase === 'marching') {
        // v1.4: a ring completed mid-march still stops raiders —
        // if their road now leads inside an intact ring, divert
        // them to the outside of the nearest gate.
        if (party.kind !== 'caravan' && !party.breachedWall && SC.walls &&
            SC.walls.isIntact(state, party.to)) {
          var ring = SC.walls.of(state, party.to).ring;
          var ptx = Math.floor(party.x / CFG.TILE);
          var pty = Math.floor(party.y / CFG.TILE);
          if (ring && !SC.walls.insideRing(ring, ptx, pty)) {
            var crosses = false;
            for (var pi = party.pathI; pi < party.path.length; pi++) {
              if (SC.walls.insideRing(ring, party.path[pi].x,
                                      party.path[pi].y)) {
                crosses = true; break;
              }
            }
            if (crosses) {
              var atk = SC.walls.attackTarget(state, party.to,
                                              { x: ptx, y: pty });
              if (atk) {
                var np = SC.ai.findPath(state, ptx, pty,
                                        atk.outside.x, atk.outside.y);
                if (np && np.length) { party.path = np; party.pathI = 0; }
              }
            }
          }
        }
        if (moveParty(state, party, dt)) {
          // Arrival reveals the sender to the player (and vice versa).
          if (party.to === 0 && party.from !== 0)
            discoverRival(state, party.from - 1, 'arrival');
          if (party.from === 0 && party.to !== 0)
            discoverRival(state, party.to - 1, 'arrival');
          if (party.kind === 'caravan') {
            if (party.from === 0 || party.to === 0)
              dlog(state, '🐴 The merchant wagon from ' +
                villageName(state, party.from) + ' rolls into ' +
                villageName(state, party.to) + ' through the gate.',
                party.from, party.to);
            deliverCargo(state, party);
            if (party.cargo) sendHome(state, party);
            else removeParty(state, party);
          } else if (SC.walls && SC.walls.isIntact(state, party.to) &&
                     !SC.walls.insideRing(SC.walls.of(state, party.to).ring,
                       Math.floor(party.x / CFG.TILE),
                       Math.floor(party.y / CFG.TILE))) {
            startSiege(state, party); // intact ring: batter the gate
          } else {
            startBattle(state, party);
          }
        }
      } else if (party.phase === 'sieging') {
        tickSiege(state, party, dt);
      } else if (party.phase === 'battling') {
        tickBattle(state, party, dt);
      } else if (party.phase === 'returning') {
        if (moveParty(state, party, dt)) {
          // Loot/payment lands in the home stores.
          var home = stockOf(state, party.to);
          Object.keys(party.loot || {}).forEach(function (res) {
            home[res] = (home[res] || 0) + party.loot[res];
          });
          if (party.cargo && party.cargo.payment) {
            home[party.cargo.res] = (home[party.cargo.res] || 0) + party.cargo.amt;
          }
          removeParty(state, party);
        }
      }
    });
  }

  // ---------- diplomatic actions ----------
  function surplusRes(state, idx) {
    var s = stockOf(state, idx);
    var best = 'food', bestScore = -1e9;
    RES.forEach(function (res) {
      var target = { food: 130, wood: 90, stone: 50, iron: 30, gold: 22 }[res] *
        Math.max(1, popOf(state, idx) / 8);
      var score = (s[res] || 0) - target;
      if (score > bestScore) { bestScore = score; best = res; }
    });
    return best;
  }
  function deficitRes(state, idx, exclude) {
    var s = stockOf(state, idx);
    var best = 'food', bestScore = 1e9;
    RES.forEach(function (res) {
      if (res === exclude) return;
      var target = { food: 140, wood: 95, stone: 55, iron: 32, gold: 24 }[res] *
        Math.max(1, popOf(state, idx) / 8);
      var score = (s[res] || 0) / target;
      if (score < bestScore) { bestScore = score; best = res; }
    });
    return best;
  }
  function tradeTerms(state, a, b) {
    var giveRes = surplusRes(state, a);
    var getRes = deficitRes(state, b, giveRes);
    if (getRes === giveRes) getRes = giveRes === 'food' ? 'wood' : 'food';
    var giveAmt = Math.max(8, Math.min(46,
      Math.floor((stockOf(state, a)[giveRes] || 0) * 0.22)));
    var value = { food: 1, wood: 1.15, stone: 1.5, iron: 2.6, gold: 4 };
    var rate = value[giveRes] / value[getRes];
    var greedy = hasTraits(traitsOf(state, a), 'greedy') ? 1.28
               : hasTraits(traitsOf(state, a), 'generous') ? 0.82 : 1;
    if (allied(state, a, b)) greedy *= 0.92; // alliance trade bonus
    var roads = (SC.research && SC.research.has(state, 'trade_roads', a)
      ? 1.2 : 1) * SC.buildings.effects(state, a).tradeMul; // + v1.2 market
    var getAmt = Math.max(5, Math.round(giveAmt * rate * greedy * roads));
    return { giveRes: giveRes, giveAmt: giveAmt, getRes: getRes, getAmt: getAmt };
  }
  function doTrade(state, a, b, terms) {
    var generated = !terms;
    terms = terms || tradeTerms(state, a, b);
    if (generated) {
      // Never trade away what the village itself needs.
      var target = { food: 130, wood: 90, stone: 50, iron: 30, gold: 22 }[terms.giveRes];
      if ((stockOf(state, a)[terms.giveRes] || 0) - terms.giveAmt < target * 0.5)
        return null;
    }
    var stock = stockOf(state, a);
    var amt = Math.min(stock[terms.giveRes] || 0, terms.giveAmt);
    if (amt < 5) return null;
    stock[terms.giveRes] -= amt;
    var party = spawnParty(state, 'caravan', a, b, {
      count: 2,
      cargo: { res: terms.giveRes, amt: amt, trade: true },
      payment: { res: terms.getRes, amt: terms.getAmt }
    });
    if (!party) { stock[terms.giveRes] += amt; return null; }
    state.diplomacy.counts.trades++;
    var mem = memory(state);
    mem.trades[a][b]++; mem.trades[b][a]++;
    if (state.stats) state.stats.trades = (state.stats.trades || 0) + 1;
    dlog(state, '🐴 ' + villageTitle(state, a) + ' sends a merchant wagon to ' +
      villageName(state, b) + ': ' + amt + ' ' + terms.giveRes + ' for ' +
      terms.getAmt + ' ' + terms.getRes + '.', a, b);
    return party;
  }
  function doGift(state, a, b, res, amt) {
    res = res || (stockOf(state, a).gold >= 12 ? 'gold' : 'food');
    if (res === 'food' && stockOf(state, a).food < 130) return null;
    if (res === 'gold' && stockOf(state, a).gold < 14) return null;
    amt = amt || (res === 'gold' ? 10 : 34);
    amt = Math.min(stockOf(state, a)[res] || 0, amt);
    if (amt < 4) return null;
    stockOf(state, a)[res] -= amt;
    var party = spawnParty(state, 'caravan', a, b, {
      count: 1, cargo: { res: res, amt: amt, gift: true }
    });
    if (!party) { stockOf(state, a)[res] += amt; return null; }
    state.diplomacy.counts.gifts++;
    if (state.stats) state.stats.gifts = (state.stats.gifts || 0) + 1;
    dlog(state, '🎁 ' + villageTitle(state, a) + ' sends gifts to ' +
      villageName(state, b) + '.', a, b);
    return party;
  }
  function formAlliance(state, a, b) {
    var d = state.diplomacy;
    if (allied(state, a, b) || atWar(state, a, b)) return false;
    d.alliances[a][b] = d.alliances[b][a] = true;
    addRel(state, a, b, 22);
    d.counts.alliances++;
    if (state.stats) state.stats.alliances = (state.stats.alliances || 0) + 1;
    dlog(state, '🤝 ALLIANCE: ' + villageTitle(state, a) + ' and ' +
      villageName(state, b) + ' swear mutual defence and fair trade.', a, b);
    if (a === 0 || b === 0)
      banner(state, '🤝 Alliance with ' + villageName(state, a === 0 ? b : a) + '!',
        'alliance');
    return true;
  }
  function breakAlliance(state, a, b) {
    state.diplomacy.alliances[a][b] = state.diplomacy.alliances[b][a] = false;
  }
  function launchRaid(state, a, b, opts) {
    opts = opts || {};
    if (b === 0 && state.time < CFG.RIVALS.GRACE_DAYS * CFG.DAY_SECONDS &&
        !opts.force) return null; // early grace
    if (b === 0 && !opts.force && popOf(state, 0) < 6) return null;
    var strength = strengthOf(state, a);
    var count = clamp(Math.round(2 + militiaOf(state, a) * 0.55 +
      (hasTraits(traitsOf(state, a), 'warlike') ? 1 : 0)), 3, 9);
    var party = spawnParty(state, 'raid', a, b, { count: count, force: opts.force });
    if (!party) return null;
    state.diplomacy.counts.raids++;
    noteGrudge(state, b, a, 14);
    if (state.stats) state.stats.raids = (state.stats.raids || 0) + 1;
    addRel(state, a, b, -8);
    pairCool(state, a, b, b === 0 ? 4.2 : 3.1);
    dlog(state, '⚔️ ' + villageTitle(state, a) + ' sends raiders against ' +
      villageName(state, b) + ' (' + count + ' spears, strength ' +
      strength + ').', a, b);
    if (b === 0) banner(state, '⚔️ Raiders from ' + villageName(state, a) +
      ' are marching on your village!', 'war');
    if (SC.walls) SC.walls.noteThreat(state, b);
    return party;
  }
  function launchArmy(state, a, b, war) {
    var count = clamp(Math.round(4 + militiaOf(state, a) * 0.8), 5, 13);
    var party = spawnParty(state, 'war', a, b,
      { count: count, warKey: warKey(a, b), force: true });
    if (!party) return null;
    dlog(state, '⚔️ An army of ' + count + ' marches from ' +
      villageName(state, a) + ' against ' + villageName(state, b) + '.', a, b);
    if (b === 0) {
      banner(state, '⚔️ Army sighted — ' + villageName(state, a) +
        ' marches on your village!', 'war');
      queuePrayer(state, 'army_sighted', { rival: a }, true);
    }
    if (SC.walls) SC.walls.noteThreat(state, b);
    return party;
  }
  function declareWar(state, a, b, reason, opts) {
    opts = opts || {};
    var d = state.diplomacy;
    if (atWar(state, a, b)) return false;
    if (b === 0 && state.time < CFG.RIVALS.GRACE_DAYS * CFG.DAY_SECONDS &&
        !opts.force) {
      // Early grace: threats and hostility, but no war on the player yet.
      addRel(state, a, b, -18);
      dlog(state, '⚔️ ' + villageTitle(state, a) + ' rattles spears at your ' +
        'border, but the young village is left in peace — for now.', a, b);
      return false;
    }
    breakAlliance(state, a, b);
    var war = { a: a, b: b, sinceDay: state.day, sinceTime: state.time,
                exhaustion: 0, score: 0, nextWaveAt: state.time + 6,
                reason: reason || 'old grudges' };
    d.wars[warKey(a, b)] = war;
    d.counts.wars++;
    if (state.stats) state.stats.wars = (state.stats.wars || 0) + 1;
    addRel(state, a, b, -55);
    dlog(state, '⚔️ WAR: ' + villageTitle(state, a) + ' declares war on ' +
      villageName(state, b) + ' (' + war.reason + ').', a, b);
    if (a === 0 || b === 0) {
      banner(state, b === 0
        ? '⚔️ WAR — ' + villageName(state, a) + ' declares war on you!'
        : '⚔️ WAR — your king declares war on ' + villageName(state, b) + '!',
        'war');
      if (b === 0) queuePrayer(state, 'war_declared', { rival: a }, true);
    }
    // Allies may honour mutual defence.
    for (var i = 0; i < state.rivals.length + 1; i++) {
      if (i === a || i === b || !allied(state, i, b)) continue;
      var t = traitsOf(state, i);
      var honour = 0.45 + (hasTraits(t, 'kind') ? 0.2 : 0) +
        (hasTraits(t, 'warlike') ? 0.2 : 0) -
        (hasTraits(t, 'cautious') ? 0.18 : 0) -
        (hasTraits(t, 'lazy') ? 0.2 : 0);
      if (state.rng.chance(clamp(honour, 0.05, 0.9)) &&
          !(a === 0 && state.time < CFG.RIVALS.GRACE_DAYS * CFG.DAY_SECONDS)) {
        dlog(state, '🤝 ' + villageTitle(state, i) + ' honours its alliance ' +
          'with ' + villageName(state, b) + ' and declares war on ' +
          villageName(state, a) + '.', i, a);
        declareWar(state, i, a, 'alliance honoured', { force: opts.force });
      }
    }
    return true;
  }
  function makePeace(state, a, b, tributeFrom, tributeRes, tributeAmt) {
    var d = state.diplomacy;
    if (!atWar(state, a, b)) return false;
    delete d.wars[warKey(a, b)];
    d.counts.peaces++;
    if (state.stats && (a === 0 || b === 0))
      state.stats.peaces = (state.stats.peaces || 0) + 1;
    addRel(state, a, b, 26);
    dlog(state, '🕊️ PEACE between ' + villageName(state, a) + ' and ' +
      villageName(state, b) + '.', a, b);
    if (a === 0 || b === 0)
      banner(state, '🕊️ Peace with ' + villageName(state, a === 0 ? b : a) + '.',
        'alliance');
    if (tributeFrom !== undefined && tributeAmt > 0)
      payTribute(state, tributeFrom, tributeFrom === a ? b : a,
                 tributeRes || 'food', tributeAmt);
    return true;
  }
  function payTribute(state, from, to, res, amt) {
    res = res || (stockOf(state, from).gold >= amt ? 'gold' : 'food');
    amt = Math.min(stockOf(state, from)[res] || 0, amt);
    if (amt <= 0) return null;
    stockOf(state, from)[res] -= amt;
    var party = spawnParty(state, 'caravan', from, to, {
      count: 1, cargo: { res: res, amt: amt, tribute: true }, force: true
    });
    state.diplomacy.counts.tributes++;
    if (state.stats) {
      if (from === 0) state.stats.tributePaid = (state.stats.tributePaid || 0) + amt;
      if (to === 0) state.stats.tributeTaken = (state.stats.tributeTaken || 0) + amt;
    }
    addRel(state, from, to, 6);
    dlog(state, '🪙 ' + villageTitle(state, from) + ' pays tribute to ' +
      villageName(state, to) + ': ' + amt + ' ' + res + '.', from, to);
    return party;
  }
  function demandTribute(state, a, b, opts) {
    opts = opts || {};
    var amt = opts.amt || clamp(Math.round(popOf(state, b) * 4), 22, 70);
    var res = stockOf(state, b).gold >= amt * 0.5 ? 'gold' : 'food';
    if (res === 'gold') amt = Math.round(amt * 0.45);
    dlog(state, '🪙 ' + villageTitle(state, a) + ' demands tribute from ' +
      villageName(state, b) + ': ' + amt + ' ' + res + '.', a, b);
    if (b === 0 && !opts.force) {
      banner(state, '🪙 ' + villageName(state, a) + ' demands tribute!', 'diplomacy');
      queuePrayer(state, 'tribute_demand',
        { rival: a, amt: amt, res: res }, true);
      return 'offered';
    }
    var t = traitsOf(state, b);
    var payChance = 0.45 +
      (strengthOf(state, a) > strengthOf(state, b) * 1.25 ? 0.25 : -0.15) +
      (hasTraits(t, 'cautious') ? 0.22 : 0) +
      (hasTraits(t, 'kind') ? 0.1 : 0) -
      (hasTraits(t, 'warlike') ? 0.3 : 0) -
      (hasTraits(t, 'stubborn') ? 0.28 : 0) -
      (hasTraits(t, 'greedy') ? 0.18 : 0);
    if (opts.forcePay || state.rng.chance(clamp(payChance, 0.03, 0.95))) {
      payTribute(state, b, a, res, amt);
      return 'paid';
    }
    addRel(state, a, b, -20);
    dlog(state, '✊ ' + villageTitle(state, b) + ' refuses tribute to ' +
      villageName(state, a) + '.', b, a);
    if (state.rng.chance(0.55)) declareWar(state, a, b, 'tribute refused', opts);
    else launchRaid(state, a, b, opts);
    return 'refused';
  }
  function betray(state, a, b, opts) {
    opts = opts || {};
    if (!allied(state, a, b) && !opts.force) return false;
    breakAlliance(state, a, b);
    addRel(state, a, b, -68);
    state.diplomacy.counts.betrayals++;
    if (state.stats) state.stats.betrayals = (state.stats.betrayals || 0) + 1;
    dlog(state, '🗡️ BETRAYAL: ' + villageTitle(state, a) + ' breaks its ' +
      'alliance with ' + villageName(state, b) + ' and raids them!', a, b);
    if (b === 0) {
      banner(state, '🗡️ BETRAYAL — ' + villageName(state, a) +
        ' breaks the alliance!', 'war');
      queuePrayer(state, 'betrayal', { rival: a }, true);
    }
    launchRaid(state, a, b, opts);
    return true;
  }

  // ---------- offers to the player (prayer moments) ----------
  function offerTrade(state, a) {
    var terms = tradeTerms(state, a, 0);
    dlog(state, '🐴 ' + villageTitle(state, a) + ' offers trade: ' +
      terms.giveAmt + ' ' + terms.giveRes + ' for ' + terms.getAmt + ' ' +
      terms.getRes + '.', a, 0);
    queuePrayer(state, 'trade_offer',
      { rival: a, terms: terms }, false);
  }
  function offerAlliance(state, a) {
    dlog(state, '🤝 ' + villageTitle(state, a) +
      ' proposes an alliance of mutual defence.', a, 0);
    banner(state, '🤝 ' + villageName(state, a) + ' proposes an alliance!',
      'alliance');
    queuePrayer(state, 'alliance_offer', { rival: a }, false);
  }
  function offerPeace(state, a, war) {
    var terms = peaceTerms(state, a, 0, war);
    dlog(state, '🕊️ ' + villageTitle(state, a) + ' sues for peace' +
      (terms.tributeAmt ? ' (tribute: ' + terms.tributeAmt + ' ' +
        terms.tributeRes + ' from ' + villageName(state, terms.tributeFrom) + ')'
        : '') + '.', a, 0);
    queuePrayer(state, 'peace_offer',
      { rival: a, terms: terms }, true);
  }
  function peaceTerms(state, a, b, war) {
    war = war || state.diplomacy.wars[warKey(a, b)];
    var score = war ? war.score : 0; // + means war.a is winning
    var aWinning = war && war.a === a ? score > 0 : score < 0;
    var bWinning = war && war.b === b ? score > 0 : score < 0;
    if (aWinning && !bWinning)
      return { tributeFrom: b, tributeRes: 'food', tributeAmt: 42 };
    if (bWinning && !aWinning)
      return { tributeFrom: a, tributeRes: 'food', tributeAmt: 42 };
    return { tributeFrom: null, tributeRes: 'food', tributeAmt: 0 };
  }

  // ---------- decision brains ----------
  function pairReady(state, a, b) {
    var key = warKey(a, b);
    return state.time >= (state.diplomacy.pairCooldown[key] || 0);
  }
  function pairCool(state, a, b, days) {
    state.diplomacy.pairCooldown[warKey(a, b)] =
      state.time + days * CFG.DAY_SECONDS;
  }
  function decide(state, actor) {
    var d = state.diplomacy;
    var t = traitsOf(state, actor);
    var targets = [];
    for (var i = 0; i <= state.rivals.length; i++) {
      if (i === actor) continue;
      if (actor === 0 && !discovered(state, i)) continue;
      targets.push(i);
    }
    if (!targets.length) return null;
    // Wars first: sue for peace when exhausted / losing.
    for (var wi = 0; wi < targets.length; wi++) {
      var wt = targets[wi];
      if (!atWar(state, actor, wt)) continue;
      var war = d.wars[warKey(actor, wt)];
      var losing = (war.a === actor && war.score < 0) ||
                   (war.b === actor && war.score > 0);
      if (war.exhaustion > 45 || (losing && war.exhaustion > 24) ||
          state.time - war.sinceTime > CFG.DAY_SECONDS * 5) {
        if (wt === 0) offerPeace(state, actor, war);
        else {
          var terms = peaceTerms(state, actor, wt, war);
          var accept = 0.55 + war.exhaustion / 160 +
            (hasTraits(traitsOf(state, wt), 'kind') ? 0.2 : 0) -
            (hasTraits(traitsOf(state, wt), 'warlike') ? 0.25 : 0);
          if (state.rng.chance(clamp(accept, 0.1, 0.95)))
            makePeace(state, actor, wt, terms.tributeFrom,
                      terms.tributeRes, terms.tributeAmt);
          else war.exhaustion += 12;
        }
        return 'peace';
      }
    }
    // Score candidate actions against each target.
    var cands = [];
    targets.forEach(function (target) {
      if (!pairReady(state, actor, target)) return;
      var r = rel(state, actor, target);
      var strA = strengthOf(state, actor), strB = strengthOf(state, target);
      var ratio = strA / Math.max(1, strB);
      var rich = (stockOf(state, target).food + stockOf(state, target).gold * 3) >
                 (stockOf(state, actor).food + stockOf(state, actor).gold * 3) * 1.15;
      function add(action, score) {
        if (score > 0) cands.push({ action: action, target: target,
                                    score: score * state.rng.range(0.8, 1.25) });
      }
      if (atWar(state, actor, target)) return;
      if (allied(state, actor, target)) {
        add('trade', 1.5 + (hasTraits(t, 'greedy') ? 0.7 : 0));
        add('gift', hasTraits(t, 'generous') || hasTraits(t, 'kind') ? 0.8 : 0.15);
        // Betrayal: only the treacherous, only when it pays.
        if ((hasTraits(t, 'greedy') || hasTraits(t, 'warlike') ||
             hasTraits(t, 'ambitious')) && ratio > 1.12 && rich &&
            state.day > CFG.RIVALS.GRACE_DAYS)
          add('betray', 0.55 + (ratio - 1.1));
        return;
      }
      add('trade', (r > -25 ? 1.15 : 0.25) +
        Math.min(0.6, memory(state).trades[actor][target] * 0.12) +
        (hasTraits(t, 'greedy') ? 0.75 : 0) +
        (hasTraits(t, 'generous') ? 0.35 : 0) -
        (hasTraits(t, 'paranoid') ? 0.45 : 0));
      add('gift', (hasTraits(t, 'generous') ? 0.62 : 0) +
        (hasTraits(t, 'kind') ? 0.45 : 0) +
        (hasTraits(t, 'pious') ? 0.3 : 0) + (r > 0 ? 0.2 : 0));
      if (r > 8) add('alliance', 0.95 +
        (hasTraits(t, 'cautious') ? 0.55 : 0) +
        (hasTraits(t, 'kind') ? 0.4 : 0) +
        (hasTraits(t, 'paranoid') ? 0.35 : 0) -
        (hasTraits(t, 'warlike') ? 0.3 : 0));
      if (ratio > 1.45 && (hasTraits(t, 'greedy') || hasTraits(t, 'ambitious') ||
          hasTraits(t, 'warlike')))
        add('tribute', 0.55 + (ratio - 1.45) * 0.7);
      var mem2 = memory(state);
      var grudge = mem2.grudge[actor][target];
      var dependence = Math.min(1, mem2.trades[actor][target] / 4);
      // Opportunism: a breached wall or starving village invites
      // raiders who would not dare a strong one.
      var weak = 0;
      if (SC.walls && SC.walls.of(state, target).breachT > 0) weak += 0.55;
      if (stockOf(state, target).food < popOf(state, target) * 4) weak += 0.3;
      if (state.day > CFG.RIVALS.GRACE_DAYS && r < (actor === 0 ? -42 : target === 0 ? -28 : -22) &&
          (hasTraits(t, 'warlike') || hasTraits(t, 'cruel') ||
           hasTraits(t, 'greedy')) && ratio > 1.0)
        add('raid', (0.5 + (-r - 28) / 55 + (ratio - 1.0) * 0.6 +
          grudge / 45 + weak) * (1 - dependence * 0.55));
      if (state.day > CFG.RIVALS.GRACE_DAYS + 1 && r < (actor === 0 ? -62 : -50) &&
          ratio > 1.12 && (hasTraits(t, 'warlike') ||
          hasTraits(t, 'ambitious') || hasTraits(t, 'cruel')))
        add('war', 0.7 + (-r - 50) / 45);
      // First approach to an unknown player village: a caravan finds you.
      // No tribute/war/raid demands on a village they have not met.
      if (target === 0 && !discovered(state, actor)) {
        cands = cands.filter(function (c) {
          return c.target !== 0 || c.action === 'trade';
        });
        if (state.day >= 5) add('trade', 1.3);
      }
    });
    if (!cands.length) return null;
    cands.sort(function (a, b) { return b.score - a.score; });
    var pick = cands[0];
    if (pick.score < 0.42) return null;
    var target = pick.target;
    // Stage 6 balance: longer pair cooldowns (was trade 2.4d) —
    // harness saw 33 trades/25d and runaway hoarding.
    pairCool(state, actor, target,
      pick.action === 'trade' ? 4.4 : pick.action === 'gift' ? 3.4
      : pick.action === 'alliance' ? 3.2 : 3.8);
    switch (pick.action) {
      case 'trade':
        if (target === 0) offerTrade(state, actor);
        else doTrade(state, actor, target);
        break;
      case 'gift': doGift(state, actor, target); break;
      case 'alliance':
        if (target === 0) offerAlliance(state, actor);
        else {
          var tt = traitsOf(state, target);
          var acceptP = 0.35 + rel(state, actor, target) / 130 +
            (hasTraits(tt, 'kind') || hasTraits(tt, 'cautious') ? 0.22 : 0) -
            (hasTraits(tt, 'warlike') ? 0.18 : 0) -
            (hasTraits(tt, 'paranoid') ? 0.12 : 0);
          if (state.rng.chance(clamp(acceptP, 0.05, 0.92)))
            formAlliance(state, actor, target);
          else {
            addRel(state, actor, target, -4);
            dlog(state, villageTitle(state, target) +
              ' declines an alliance with ' + villageName(state, actor) + '.',
              target, actor);
          }
        }
        break;
      case 'tribute': demandTribute(state, actor, target); break;
      case 'raid': launchRaid(state, actor, target); break;
      case 'war': declareWar(state, actor, target, 'border grudges and ambition'); break;
      case 'betray': betray(state, actor, target); break;
    }
    return pick.action;
  }

  // ---------- rival economy / growth ----------
  function rivalEconomy(state, r, dtDays) {
    var t = r.ruler.traits;
    var farms = countBuildings(state, r.index, 'farm');
    var housing = housingOf(state, r.index);
    var workers = Math.max(1, r.pop * 0.82 - r.militia * 0.55);
    var pace = hasTraits(t, 'industrious') ? 1.14
             : hasTraits(t, 'lazy') ? 0.78
             : hasTraits(t, 'cruel') ? 1.07 : 1;
    var seasonMul = state.eventMods ? state.eventMods.yieldMul : 1;
    if (SC.research) SC.research.tickRival(state, r, dtDays);
    var cropMul = SC.research && SC.research.has(state, 'crop_rotation', r.index)
      ? 1.35 : 1;
    var foodProd = (farms * 20 + workers * 2.8) * pace * seasonMul * cropMul *
      (hasTraits(t, 'kind') || hasTraits(t, 'generous') ? 1.08 : 1);
    var eat = r.pop * CFG.EAT_PER_PERSON_DAY *
      (state.eventMods ? state.eventMods.foodUseMul : 1);
    var rfx = SC.buildings.effects(state, r.index); // v1.2 buildings
    r.stock.food = clamp(r.stock.food + (foodProd - eat) * dtDays, 0, 620);
    if (r.stock.food > rfx.foodCap)
      r.stock.food -= (r.stock.food - rfx.foodCap) *
        CFG.FOOD_SPOIL_PER_DAY * rfx.spoilMul * dtDays;
    r.stock.wood = clamp(r.stock.wood + workers * 3.1 * pace *
      rfx.woodYield * dtDays - r.pop * 0.35 * dtDays, 0, 520);
    // v1.5: rivals obey the same rule — no quarry/mine, no stone,
    // iron or gold from bare rock.
    var quarries = countBuildings(state, r.index, 'quarry');
    var mines = countBuildings(state, r.index, 'mine');
    if (quarries) r.stock.stone = clamp(r.stock.stone +
      workers * 1.45 * pace * rfx.mineYield * dtDays, 0, 420);
    if (mines && r.ironNear) r.stock.iron = clamp(r.stock.iron +
      workers * 0.5 * pace * rfx.mineYield * dtDays, 0, 220);
    if (mines && r.goldNear) r.stock.gold = clamp(r.stock.gold +
      workers * 0.32 * pace * rfx.mineYield * dtDays, 0, 220);
    // Hunting/fishing/livestock trickle mirrors the player's.
    r.stock.food = clamp(r.stock.food + workers * 0.55 * pace * dtDays, 0, 620);
    r.stock.gold = clamp(r.stock.gold + rfx.goldPerDay * dtDays, 0, 220);
    // Happiness / unrest (simplified mirror of people.js).
    var foodDays = r.stock.food / Math.max(1, r.pop * CFG.EAT_PER_PERSON_DAY);
    var atWarNow = Object.keys(state.diplomacy.wars).some(function (k) {
      var w = state.diplomacy.wars[k];
      return w.a === r.index || w.b === r.index;
    });
    var happyTarget = 56 +
      (foodDays >= 2.5 ? 13 : foodDays >= 1.2 ? 4 : foodDays >= 0.5 ? -12 : -27) +
      (r.pop <= housing ? 7 : -14) +
      (hasTraits(t, 'kind') ? 8 : 0) + (hasTraits(t, 'generous') ? 6 : 0) -
      (hasTraits(t, 'cruel') ? 15 : 0) - (hasTraits(t, 'greedy') ? 5 : 0) -
      (atWarNow ? 13 : 0) + countBuildings(state, r.index, 'watchtower') * 3 +
      rfx.happiness;
    r.happiness += (clamp(happyTarget, 4, 97) - r.happiness) *
      Math.min(1, dtDays * 0.55);
    r.unrest = clamp(72 - r.happiness * 0.85 +
      (hasTraits(t, 'cruel') ? 10 : 0) - rfx.unrestEase, 0, 100);
    // Population growth / decline.
    if (r.stock.food > r.pop * 9 && r.pop < housing &&
        r.pop < CFG.RIVALS.POP_CAP && r.happiness > 47) {
      var birthP = 0.34 * (hasTraits(t, 'kind') ? 1.25 : 1) *
        (hasTraits(t, 'cruel') ? 0.6 : 1);
      if (state.rng.chance(birthP * dtDays)) r.pop += 1;
    }
    if (r.stock.food <= 0 && state.rng.chance(0.05 * dtDays) && r.pop > 3)
      r.pop -= 1;
    if (r.unrest > 78 && state.rng.chance(0.04 * dtDays) && r.pop > 4)
      r.pop -= 1; // people drift away from a hated ruler
    // Militia drifts toward the ruler's desired strength.
    var threat = 0;
    for (var i = 0; i <= state.rivals.length; i++) {
      if (i === r.index) continue;
      if (atWar(state, r.index, i)) threat += 0.22;
      else if (rel(state, r.index, i) < -35) threat += 0.08;
    }
    var want = clamp(Math.round(r.pop * (
      (hasTraits(t, 'warlike') ? 0.40 : hasTraits(t, 'paranoid') ? 0.36
       : hasTraits(t, 'ambitious') ? 0.27 : hasTraits(t, 'cruel') ? 0.29
       : hasTraits(t, 'kind') ? 0.14 : hasTraits(t, 'generous') ? 0.12
       : hasTraits(t, 'lazy') ? 0.10 : 0.20) + threat)), 1,
      14 + rfx.militiaCapBonus) + rfx.militiaCapBonus;
    if (r.militia < want && state.rng.chance(
        (rfx.barracks ? 1.0 : 0.5) * dtDays + 0.02)) r.militia++;
    else if (r.militia > want + 2 && state.rng.chance(0.3 * dtDays)) r.militia--;
    // Ruler ages; succession mirrors the player's.
    r.ruler.age += dtDays;
    if (r.ruler.age > 62 &&
        state.rng.chance((r.ruler.age - 62) * 0.02 * dtDays)) {
      var old = r.ruler;
      r.successions++;
      r.ruler = SC.king.generate(state.seed + ':rival' + r.index +
        ':succ' + r.successions);
      r.ruler.age = 24 + state.rng.int(0, 14);
      var agent = r.agents.filter(function (a) { return a.isRuler; })[0];
      if (agent) agent.name = r.ruler.name;
      if (r.discovered)
        dlog(state, '👑 ' + old.name + ' of ' + r.name + ' has died. ' +
          r.ruler.name + ' takes that throne — ' +
          SC.king.traitNames(r.ruler).join(', ') + '.', r.index, 0);
    }
    // Building: trait-flavoured priorities, real costs, visible growth.
    r.buildT -= dtDays;
    if (r.buildT <= 0) {
      r.buildT = state.rng.range(0.8, 1.5) *
        (hasTraits(t, 'industrious') ? 0.6 : hasTraits(t, 'lazy') ? 1.8 : 1);
      var houses = countBuildings(state, r.index, 'house');
      var towers = countBuildings(state, r.index, 'watchtower');
      var type = null;
      if (r.pop > housing - 2 && houses < 10) type = 'house';
      else if (farms < Math.max(1, Math.ceil(r.pop / 7)) && farms < 4) type = 'farm';
      else if ((hasTraits(t, 'warlike') || hasTraits(t, 'paranoid') || threat > 0.1) &&
               towers < 2) type = 'watchtower';
      else if (houses < 10 && (hasTraits(t, 'ambitious') || r.pop > housing - 5))
        type = 'house';
      else if (farms < 4) type = 'farm';
      // v1.5: quarry/mine first (same rules as the player), then
      // stables/dock join the expansion pool.
      var quarries2 = countBuildings(state, r.index, 'quarry');
      var mines2 = countBuildings(state, r.index, 'mine');
      if (!quarries2 && r.pop >= 6) type = 'quarry';
      else if (!mines2 && (r.ironNear || r.goldNear) && r.pop >= 8)
        type = 'mine';
      // v1.2: expansion buildings, trait-weighted like the player's
      // king (same decree weights), caps + prereqs honoured. Often
      // pre-empts another house/farm once the village is established.
      if (r.pop >= 8 && type !== 'quarry' && type !== 'mine' &&
          state.rng.chance(type ? 0.62 : 1)) {
        var bestType = null, bestScore = 0.55;
        CFG.NEW_BUILDINGS.forEach(function (bt) {
          if (countBuildings(state, r.index, bt) >= CFG.BUILDINGS[bt].cap)
            return;
          if (bt === 'smithy' && !r.ironNear && r.stock.iron < 10) return;
          if (bt === 'library' && r.pop < 10) return;
          var w = 1;
          t.forEach(function (tid) {
            var dw = (SC.king.TRAITS[tid].mods.decree || {})['build_' + bt];
            if (dw) w *= dw;
          });
          var score = Math.sqrt(w) * state.rng.range(0.8, 1.2);
          if (bt === 'granary' && r.stock.food > 200) score *= 1.5;
          if (bt === 'tavern' && r.unrest > 35) score *= 1.5;
          if (bt === 'barracks' && threat > 0.1) score *= 1.6;
          if (bt === 'market' && r.discovered) score *= 1.3;
          if (score > bestScore) { bestScore = score; bestType = bt; }
        });
        if (bestType) type = bestType;
      }
      if (type) {
        var baseCost = CFG.BUILDINGS[type].cost, cost = {};
        var costMul = SC.research && SC.research.has(state, 'masonry', r.index)
          ? 0.8 : 1;
        Object.keys(baseCost).forEach(function (k) {
          cost[k] = Math.max(1, Math.round(baseCost[k] * costMul));
        });
        var afford = Object.keys(cost).every(function (k) {
          return r.stock[k] >= cost[k];
        });
        if (afford) {
          var site = null, rDeposit = null;
          if ((type === 'quarry' || type === 'mine') && SC.living) {
            var ress2 = type === 'quarry' ? ['stone'] : ['iron', 'gold'];
            for (var rj = 0; rj < ress2.length && !site; rj++) {
              var ds2 = SC.living.depositSite(state, r.index, ress2[rj],
                { ignoreExplored: true, maxDist: 70 });
              if (ds2) {
                site = ds2;
                rDeposit = { res: ress2[rj], amt: ds2.amt,
                             maxAmt: ds2.amt, tx: ds2.tx, ty: ds2.ty };
              }
            }
          } else {
            site = findRivalSite(state, r.index, type);
          }
          if (site) {
            Object.keys(cost).forEach(function (k) { r.stock[k] -= cost[k]; });
            var rb2 = addRivalBuilding(state, r.index, type, site.x, site.y);
            if (rb2 && rDeposit) rb2.deposit = rDeposit;
            if (r.discovered)
              dlog(state, (CFG.BUILDINGS[type].icon || '🏠') + ' ' + r.name +
                ' raises a new ' + CFG.BUILDINGS[type].name.toLowerCase() + '.',
                r.index, 0);
          }
        }
      }
    }
  }
  function tickAgents(state, r, dt) {
    r.agents.forEach(function (a) {
      if (a.waitT > 0) { a.waitT -= dt; a.moving = false; return; }
      var dx = a.tx - a.x, dy = a.ty - a.y;
      var dist = Math.hypot(dx, dy);
      if (dist < 4) {
        var tx2 = clamp(r.x + state.rng.int(-12, 12), 2, state.map.w - 3);
        var ty2 = clamp(r.y + state.rng.int(-8, 12), 2, state.map.h - 3);
        // v1.4: villagers live inside their ring — never wander
        // through the wall.
        var wring = SC.walls ? SC.walls.of(state, r.index).ring : null;
        if (wring) {
          tx2 = clamp(tx2, wring.x0 + 1, wring.x1 - 1);
          ty2 = clamp(ty2, wring.y0 + 1, wring.y1 - 1);
        }
        var c = tileCenter(tx2, ty2);
        a.tx = c.x; a.ty = c.y;
        a.waitT = state.rng.range(1.5, a.isRuler ? 7 : 4.5);
        a.moving = false;
        return;
      }
      var speed = a.isRuler ? 60 : 76;
      a.x += dx / dist * speed * dt;
      a.y += dy / dist * speed * dt;
      a.facing = dx < -1 ? -1 : dx > 1 ? 1 : a.facing;
      a.bob += dt * 9; a.moving = true;
    });
  }

  // ---------- player militia ----------
  function tickPlayerMilitia(state, dt) {
    var d = state.diplomacy;
    var adults = state.peasants.filter(function (p) {
      return SC.people.isAdult(p) && !p.sick && !p.leaving &&
             p.status !== 'refusing' && p.status !== 'marching';
    });
    var militia = adults.filter(function (p) { return p.militia; });
    var decree = state.king.decree && state.king.decree.id;
    var baseFrac = SC.king.has(state.king, 'warlike') ||
                   SC.king.has(state.king, 'paranoid') ? 0.30
                 : SC.king.has(state.king, 'kind') ||
                   SC.king.has(state.king, 'generous') ? 0.10 : 0.18;
    var barracksBonus = SC.buildings.effects(state, 0).militiaCapBonus;
    var want = Math.round(clamp(adults.length *
      (baseFrac + d.threatLevel * 0.34 +
       (decree === 'raise_militia' ? 0.22 : 0)), 0, 12 + barracksBonus)) +
      (d.threatLevel >= 0.25 || decree === 'raise_militia'
        ? barracksBonus : 0);
    // Peacetime: spears down, hands to work. A token guard only once
    // the village is established; real musters need threat or decree.
    if (d.threatLevel < 0.25 && decree !== 'raise_militia') {
      var guard = state.day >= 5
        ? (SC.king.has(state.king, 'warlike') ||
           SC.king.has(state.king, 'paranoid') ? 2 : 1) : 0;
      want = Math.min(want, guard);
    }
    d._militiaT = (d._militiaT || 0) - dt;
    if (d._militiaT > 0) return;
    d._militiaT = barracksBonus ? 1.25 : 2.5; // barracks musters faster
    if (militia.length < want) {
      var recruit = adults.filter(function (p) { return !p.militia; })
        .sort(function (a, b) { return b.health - a.health; })[0];
      if (recruit) {
        recruit.militia = true;
        // v1.6: release any construction site he was building,
        // or it freezes with progress 0 forever.
        state.buildings.forEach(function (b) {
          if (b.builderId === recruit.id) b.builderId = null;
        });
        if (recruit.task && recruit.task.type === 'build')
          recruit.task = null;
        recruit.job = 'Soldier';
        recruit.task = null; recruit.carry = null; recruit.waitT = 0;
        log(state, '⚔️ ' + recruit.name + ' takes up a spear in the ' +
          'militia (' + (militia.length + 1) + ' strong).', 'diplomacy');
      }
    } else if (militia.length > want + 1 && decree !== 'raise_militia') {
      var demob = militia[militia.length - 1];
      demob.militia = false; demob.job = 'Idle'; demob.task = null;
      log(state, demob.name + ' lays down the spear and returns to work.',
        'diplomacy');
    }
  }
  function computeThreat(state) {
    var d = state.diplomacy, threat = 0;
    state.rivals.forEach(function (r) {
      if (atWar(state, 0, r.index)) threat += 0.55;
      else if (rel(state, 0, r.index) < -35) threat += 0.22;
      else if (rel(state, 0, r.index) < -15) threat += 0.08;
    });
    d.parties.forEach(function (p) {
      if (p.to === 0 && p.kind !== 'caravan') threat += 0.4;
    });
    d.threatLevel = clamp(threat, 0, 1);
    return d.threatLevel;
  }

  // ---------- wars tick ----------
  function tickWars(state, dt) {
    var d = state.diplomacy;
    Object.keys(d.wars).forEach(function (key) {
      var war = d.wars[key];
      war.exhaustion += dt / CFG.DAY_SECONDS * 9;
      if (state.time >= war.nextWaveAt) {
        war.nextWaveAt = state.time + CFG.DAY_SECONDS *
          state.rng.range(0.8, 1.4);
        // The stronger / more warlike side presses the attack.
        var aStr = strengthOf(state, war.a), bStr = strengthOf(state, war.b);
        var attacker = aStr >= bStr ? war.a : war.b;
        var defender = attacker === war.a ? war.b : war.a;
        if (!(defender === 0 &&
              (state.time < CFG.RIVALS.GRACE_DAYS * CFG.DAY_SECONDS ||
               popOf(state, 0) < 5)))
          launchArmy(state, attacker, defender, war);
        else war.exhaustion += 10;
      }
      // Exhaustion ends wars even if nobody sues formally.
      if (war.exhaustion > 115) {
        var terms = peaceTerms(state, war.a, war.b, war);
        if (war.b === 0 || war.a === 0) {
          var other = war.a === 0 ? war.b : war.a;
          offerPeace(state, other, war);
          war.exhaustion = 82; // await the answer; ask again later
        } else {
          makePeace(state, war.a, war.b, terms.tributeFrom,
                    terms.tributeRes, terms.tributeAmt);
        }
      }
    });
  }

  // ---------- counsel (prayer integration) ----------
  function counselOptions(state, kind, context) {
    context = context || {};
    var idx = context.rival;
    var name = idx ? villageName(state, idx) : 'the neighbours';
    var ruler = idx ? rulerOf(state, idx).name : 'their ruler';
    switch (kind) {
      case 'first_contact': return [
        { leaning: 'mercy', decree: 'rest', metric: 'relations',
          effect: 'diplo:greet_gift',
          label: 'Greet ' + name + ' with gifts — friendship begins with generosity.' },
        { leaning: 'wealth', decree: 'stockpile_wood', metric: 'relations',
          effect: 'diplo:greet_trade',
          label: 'Open trade with ' + name + ' — let caravans speak first.' },
        { leaning: 'defence', decree: 'fortify', metric: 'safety',
          effect: 'diplo:keep_distance',
          label: 'Keep your distance and fortify — trust is earned, not given.' },
        { leaning: 'war', decree: 'raise_militia', metric: 'relations',
          effect: 'diplo:demand_tribute',
          label: 'Demand tribute from ' + name + ' — let them know who is stronger.' }
      ];
      case 'trade_offer': {
        var t = context.terms || {};
        return [
          { leaning: 'wealth', decree: 'stockpile_wood', metric: 'relations',
            effect: 'diplo:accept_trade',
            label: 'Accept the trade: ' + t.giveAmt + ' ' + t.giveRes +
              ' for ' + t.getAmt + ' ' + t.getRes + '.' },
          { leaning: 'mercy', decree: 'rest', metric: 'relations',
            effect: 'diplo:accept_trade_gift',
            label: 'Accept, and add a gift — ' + name + ' will remember kindness.' },
          { leaning: 'defence', decree: 'stockpile_stone', metric: 'safety',
            effect: 'diplo:reject_trade',
            label: 'Decline politely — your stores are your own.' },
          { leaning: 'war', decree: 'raise_militia', metric: 'relations',
            effect: 'diplo:demand_tribute',
            label: 'Answer with a demand: tribute, not trade, from ' + name + '.' }
        ];
      }
      case 'alliance_offer': return [
        { leaning: 'mercy', decree: 'rest', metric: 'relations',
          effect: 'diplo:accept_alliance',
          label: 'Swear the alliance with ' + name + ' — two banners, one shield.' },
        { leaning: 'wealth', decree: 'stockpile_wood', metric: 'relations',
          effect: 'diplo:accept_alliance_trade',
          label: 'Accept, and seal it with a trade caravan at once.' },
        { leaning: 'defence', decree: 'fortify', metric: 'safety',
          effect: 'diplo:decline_alliance',
          label: 'Decline and fortify — your village stands alone.' },
        { leaning: 'exploration', decree: 'scout', metric: 'explored',
          effect: 'diplo:delay_alliance',
          label: 'Delay: scout their lands first, then decide.' }
      ];
      case 'war_declared':
      case 'army_sighted': {
        // v1.4: counsel speaks of the actual walls — man them,
        // sally out, repair them, or raise a palisade in haste.
        var wInf = SC.walls ? SC.walls.info(state, 0) : { tier: 0 };
        var defenceOpt = wInf.tier > 0
          ? { leaning: 'defence', decree: 'fortify', metric: 'safety',
              effect: 'diplo:man_walls',
              label: 'Man the walls — militia on the ' +
                (wInf.tier >= 2 ? 'stone' : 'palisade') +
                ', gates barred. Let ' + name + ' break on them.' }
          : { leaning: 'defence', decree: 'raise_palisade',
              metric: 'safety', effect: 'diplo:raise_palisade_now',
              label: 'Raise a palisade and defend the village — ' +
                'timber between your people and ' + name + '.' };
        var thirdOpt = (wInf.breached > 0 || wInf.damaged >= 2)
          ? { leaning: 'growth', decree: 'repair_walls', metric: 'safety',
              effect: 'diplo:repair_walls_now',
              label: 'Repair the walls at once — a gap is an ' +
                'invitation ' + name + ' will accept.' }
          : kind === 'war_declared'
          ? { leaning: 'wealth', decree: 'mine_gold', metric: 'relations',
              effect: 'diplo:offer_tribute_peace',
              label: 'Offer tribute for peace — gold is cheaper than graves.' }
          : { leaning: 'wealth', decree: 'mine_gold', metric: 'food',
              effect: 'diplo:hide_stores_diplo',
              label: 'Hide the stores — let their army find empty barns.' };
        return [
          { leaning: 'war', decree: 'raise_militia', metric: 'safety',
            effect: 'diplo:meet_field',
            label: wInf.tier > 0
              ? 'Sally out — meet ' + name + ' in the field before ' +
                'they reach the walls.'
              : 'Raise every spear — meet ' + name + ' in the field.' },
          defenceOpt,
          thirdOpt,
          { leaning: 'mercy', decree: 'rest', metric: 'relations',
            effect: 'diplo:call_allies',
            label: 'Call on your allies and comfort your people.' }
        ];
      }
      case 'betrayal': return [
        { leaning: 'war', decree: 'raise_militia', metric: 'relations',
          effect: 'diplo:declare_war',
          label: 'Answer betrayal with war — ' + name + ' will pay.' },
        { leaning: 'defence', decree: 'fortify', metric: 'safety',
          effect: 'diplo:defend_village',
          label: 'Fortify and endure — revenge can wait for strength.' },
        { leaning: 'mercy', decree: 'rest', metric: 'happiness',
          effect: 'diplo:forgive_betrayal',
          label: 'Forgive, publicly — mercy shames traitors better than spears.' },
        { leaning: 'wealth', decree: 'mine_gold', metric: 'gold',
          effect: 'diplo:demand_reparations',
          label: 'Demand reparations from ' + ruler + ' for the broken oath.' }
      ];
      case 'peace_offer': {
        var terms = context.terms || {};
        var tributeText = terms.tributeAmt
          ? ' (tribute ' + terms.tributeAmt + ' ' + terms.tributeRes +
            ' from ' + villageName(state, terms.tributeFrom) + ')'
          : ' (no tribute)';
        return [
          { leaning: 'mercy', decree: 'rest', metric: 'relations',
            effect: 'diplo:accept_peace',
            label: 'Accept peace with ' + name + tributeText + '.' },
          { leaning: 'wealth', decree: 'mine_gold', metric: 'gold',
            effect: 'diplo:accept_peace_hard',
            label: 'Accept, but demand harder terms — make them pay for war.' },
          { leaning: 'war', decree: 'raise_militia', metric: 'safety',
            effect: 'diplo:reject_peace',
            label: 'Reject peace — the war is not finished.' },
          { leaning: 'defence', decree: 'fortify', metric: 'safety',
            effect: 'diplo:reject_peace_fortify',
            label: 'Reject for now and fortify — negotiate from strength.' }
        ];
      }
      case 'tribute_demand': return [
        { leaning: 'wealth', decree: 'mine_gold', metric: 'relations',
          effect: 'diplo:pay_tribute',
          label: 'Pay the tribute (' + context.amt + ' ' + context.res +
            ') — peace is worth the price.' },
        { leaning: 'defence', decree: 'fortify', metric: 'safety',
          effect: 'diplo:refuse_tribute_fortify',
          label: 'Refuse and fortify — let them come and take it.' },
        { leaning: 'war', decree: 'raise_militia', metric: 'relations',
          effect: 'diplo:refuse_tribute_war',
          label: 'Refuse with spears — answer the demand with war.' },
        { leaning: 'mercy', decree: 'rest', metric: 'relations',
          effect: 'diplo:pay_half_gift',
          label: 'Pay half, with gifts and kind words — pride on both sides saved.' }
      ];
      default: return null;
    }
  }
  function applyCounselEffect(state, option, outcome, context) {
    if (!option.effect || option.effect.indexOf('diplo:') !== 0) return '';
    var action = option.effect.slice(6);
    var idx = context && context.rival;
    if (!idx) return '';
    var full = outcome === 'follow';
    var scale = full ? 1 : 0.55;
    var name = villageName(state, idx);
    switch (action) {
      case 'greet_gift':
        doGift(state, 0, idx, state.stock.gold >= 8 ? 'gold' : 'food',
               Math.round((state.stock.gold >= 8 ? 8 : 30) * scale) || 5);
        addRel(state, 0, idx, 6 * scale);
        return 'Gifts ride to ' + name + '.';
      case 'greet_trade':
        doTrade(state, 0, idx);
        addRel(state, 0, idx, 4 * scale);
        return 'A trade caravan sets out for ' + name + '.';
      case 'keep_distance':
        addRel(state, 0, idx, -4);
        return 'Distance kept; the watch is doubled.';
      case 'demand_tribute':
        demandTribute(state, 0, idx);
        return 'Your demand rides to ' + name + '.';
      case 'accept_trade': {
        var terms = context.terms;
        if (terms) doTrade(state, idx, 0, terms);
        addRel(state, 0, idx, 5 * scale);
        return 'The trade is accepted; their caravan will come.';
      }
      case 'accept_trade_gift': {
        var t2 = context.terms;
        if (t2) doTrade(state, idx, 0, t2);
        doGift(state, 0, idx, 'food', Math.round(22 * scale) || 10);
        addRel(state, 0, idx, 8 * scale);
        return 'Trade accepted, with a gift besides.';
      }
      case 'reject_trade':
        addRel(state, 0, idx, -5);
        dlog(state, 'Your king declines trade with ' + name + '.', 0, idx);
        return 'The offer is declined.';
      case 'accept_alliance':
        formAlliance(state, 0, idx);
        return 'The alliance is sworn.';
      case 'accept_alliance_trade':
        formAlliance(state, 0, idx);
        doTrade(state, 0, idx);
        return 'Alliance sworn and sealed with trade.';
      case 'decline_alliance':
        addRel(state, 0, idx, -7);
        dlog(state, 'Your king declines the alliance with ' + name + '.', 0, idx);
        return 'The alliance is declined.';
      case 'delay_alliance':
        addRel(state, 0, idx, -2);
        return 'Scouts ride out; the answer waits.';
      case 'meet_field':
        state.diplomacy._fieldBonusUntil = state.time + CFG.DAY_SECONDS;
        return 'Every spear is mustered.';
      case 'defend_village':
        state.village.trauma = Math.max(0, state.village.trauma - 8);
        return 'The village braces behind its defences.';
      case 'man_walls':
        if (SC.walls) {
          SC.walls.of(state, 0).manUntil =
            state.time + CFG.DAY_SECONDS * (full ? 1.2 : 0.7);
          var atk2 = SC.walls.attackTarget(state, 0,
            { x: Math.floor(state.map.start.x), y: state.map.h - 3 });
          if (atk2) SC.walls.of(state, 0).siegeGate = atk2.seg;
        }
        state.village.trauma = Math.max(0, state.village.trauma - 8);
        return 'Militia man the walls, gates barred and watched.';
      case 'raise_palisade_now':
        if (SC.walls) SC.walls.startProject(state, 0, 'build');
        return 'Builders rush to raise the palisade.';
      case 'repair_walls_now':
        if (SC.walls) SC.walls.startProject(state, 0, 'repair');
        return 'Builders swarm the damaged wall with timber and stone.';
      case 'offer_tribute_peace': {
        var amt = Math.round(46 * scale);
        if (makePeace(state, 0, idx, 0, 'food', amt))
          return 'Tribute buys peace with ' + name + '.';
        payTribute(state, 0, idx, 'food', amt);
        return 'Tribute is sent to ' + name + '.';
      }
      case 'call_allies': {
        var called = 0;
        state.rivals.forEach(function (r) {
          if (allied(state, 0, r.index) && !atWar(state, r.index, idx)) {
            declareWar(state, r.index, idx, 'alliance honoured');
            called++;
          }
        });
        state.village.morale = clamp(state.village.morale + 6, -25, 25);
        return called ? 'Your allies answer the call!'
                      : 'No ally answers — your people steady themselves.';
      }
      case 'hide_stores_diplo':
        state.village.trauma = Math.max(0, state.village.trauma - 7);
        return 'Stores are hidden in pits and cellars.';
      case 'declare_war':
        declareWar(state, 0, idx, 'betrayal answered', { force: true });
        return 'War is declared on ' + name + '.';
      case 'forgive_betrayal':
        addRel(state, 0, idx, 18 * scale);
        state.village.morale = clamp(state.village.morale + 5, -25, 25);
        dlog(state, 'Your king publicly forgives ' + name +
          ' — mercy after betrayal.', 0, idx);
        return 'Forgiveness is proclaimed.';
      case 'demand_reparations':
        demandTribute(state, 0, idx, { amt: 55 });
        return 'Reparations are demanded.';
      case 'accept_peace': {
        var terms = context.terms || {};
        makePeace(state, 0, idx, terms.tributeFrom, terms.tributeRes,
                  terms.tributeAmt);
        return 'Peace is made with ' + name + '.';
      }
      case 'accept_peace_hard': {
        var t3 = context.terms || {};
        var from = t3.tributeFrom === 0 ? 0 : idx;
        makePeace(state, 0, idx, from, 'food',
                  Math.round((t3.tributeAmt || 30) * (from === 0 ? 0.6 : 1.5)));
        return 'Peace, on harder terms.';
      }
      case 'reject_peace':
      case 'reject_peace_fortify': {
        var war = state.diplomacy.wars[warKey(0, idx)];
        if (war) war.exhaustion = Math.max(0, war.exhaustion - 25);
        addRel(state, 0, idx, -8);
        dlog(state, 'Your king rejects peace with ' + name + '.', 0, idx);
        return 'Peace is rejected; the war goes on.';
      }
      case 'pay_tribute':
        payTribute(state, 0, idx, context.res, Math.round(context.amt * scale));
        return 'Tribute is paid to ' + name + '.';
      case 'pay_half_gift':
        payTribute(state, 0, idx, context.res,
                   Math.max(4, Math.round(context.amt * 0.5 * scale)));
        addRel(state, 0, idx, 6 * scale);
        return 'Half paid, with kind words.';
      case 'refuse_tribute_fortify':
        addRel(state, 0, idx, -14);
        dlog(state, 'Your king refuses tribute to ' + name + '.', 0, idx);
        if (state.rng.chance(0.5)) launchRaid(state, idx, 0);
        return 'Tribute refused; the village fortifies.';
      case 'refuse_tribute_war':
        declareWar(state, 0, idx, 'tribute refused with spears', { force: true });
        return 'War answers the demand.';
      default: return '';
    }
  }
  // Silence / ignored counsel: the king decides by his own nature.
  function kingDecidesDiplomacy(state, prayer) {
    var context = prayer.context || {};
    var idx = context.rival;
    if (!idx) return '';
    var t = state.king.traits;
    var name = villageName(state, idx);
    switch (prayer.kind) {
      case 'first_contact':
        if (hasTraits(t, 'kind') || hasTraits(t, 'generous') ||
            hasTraits(t, 'pious')) {
          doGift(state, 0, idx, 'food', 26);
          return 'He greets ' + name + ' with gifts, as is his nature.';
        }
        if (hasTraits(t, 'greedy') || hasTraits(t, 'warlike')) {
          demandTribute(state, 0, idx);
          return 'He demands tribute from ' + name + ', as is his nature.';
        }
        addRel(state, 0, idx, -2);
        return 'He keeps his distance from ' + name + '.';
      case 'trade_offer':
        if (rel(state, 0, idx) > -25 || hasTraits(t, 'greedy')) {
          if (context.terms) doTrade(state, idx, 0, context.terms);
          return 'He accepts the trade on his own judgement.';
        }
        addRel(state, 0, idx, -4);
        return 'He declines the trade.';
      case 'alliance_offer':
        if (rel(state, 0, idx) > 12 || hasTraits(t, 'kind') ||
            hasTraits(t, 'cautious')) {
          formAlliance(state, 0, idx);
          return 'He swears the alliance with ' + name + '.';
        }
        addRel(state, 0, idx, -6);
        return 'He declines the alliance.';
      case 'peace_offer': {
        var war = state.diplomacy.wars[warKey(0, idx)];
        var losing = war && ((war.a === 0 && war.score < 0) ||
                             (war.b === 0 && war.score > 0));
        if (losing || hasTraits(t, 'kind') || hasTraits(t, 'cautious') ||
            hasTraits(t, 'lazy')) {
          var terms = context.terms || {};
          makePeace(state, 0, idx, terms.tributeFrom, terms.tributeRes,
                    terms.tributeAmt);
          return 'He makes peace with ' + name + '.';
        }
        if (war) war.exhaustion = Math.max(0, war.exhaustion - 20);
        return 'He rejects peace and fights on.';
      }
      case 'tribute_demand':
        if (strengthOf(state, idx) > strengthOf(state, 0) * 1.2 ||
            hasTraits(t, 'cautious')) {
          payTribute(state, 0, idx, context.res, context.amt);
          return 'He pays the tribute, prudently.';
        }
        addRel(state, 0, idx, -14);
        if (state.rng.chance(0.5)) launchRaid(state, idx, 0);
        return 'He refuses the tribute.';
      case 'war_declared':
      case 'army_sighted':
      case 'betrayal':
        return 'He musters the militia and rules as he sees fit.';
      default: return '';
    }
  }

  // ---------- main tick ----------
  function tick(state, dt) {
    var d = state.diplomacy;
    if (!d) return;
    var dtDays = dt / CFG.DAY_SECONDS;
    computeThreat(state);
    tickPlayerMilitia(state, dt);
    state.rivals.forEach(function (r) {
      rivalEconomy(state, r, dtDays);
      tickAgents(state, r, dt);
      r.decisionT -= dtDays;
      if (r.decisionT <= 0) {
        var t = r.ruler.traits;
        r.decisionT = state.rng.range(CFG.RIVALS.DECISION_MIN_DAYS,
                                      CFG.RIVALS.DECISION_MAX_DAYS) *
          (hasTraits(t, 'lazy') ? 1.7 : hasTraits(t, 'industrious') ? 0.65 : 1);
        decide(state, r.index);
      }
    });
    d.playerDecisionT -= dtDays;
    if (d.playerDecisionT <= 0) {
      d.playerDecisionT = state.rng.range(0.9, 1.5);
      decide(state, 0);
    }
    // Relations drift toward trait baselines; shared enemies warm ties.
    d._driftT = (d._driftT || 0) - dt;
    if (d._driftT <= 0) {
      d._driftT = 6;
      for (var a = 0; a <= state.rivals.length; a++)
        for (var b = a + 1; b <= state.rivals.length; b++) {
          if (atWar(state, a, b)) continue;
          var base = 0;
          [a, b].forEach(function (v) {
            var t = traitsOf(state, v);
            if (hasTraits(t, 'kind') || hasTraits(t, 'generous')) base += 8;
            if (hasTraits(t, 'warlike') || hasTraits(t, 'cruel')) base -= 8;
            if (hasTraits(t, 'greedy')) base -= 5;
            if (hasTraits(t, 'paranoid')) base -= 6;
          });
          if (allied(state, a, b)) base += 30;
          if (distance(state, a, b) < 76) base -= 6;
          for (var c = 0; c <= state.rivals.length; c++) {
            if (c !== a && c !== b && atWar(state, a, c) && atWar(state, b, c))
              base += 12; // shared enemy
          }
          var cur = rel(state, a, b);
          addRel(state, a, b, clamp(base - cur, -1.2, 1.2) * 0.35);
        }
      checkDiscovery(state);
    }
    tickWars(state, dt);
    tickParties(state, dt);
    tickPrayerQueue(state);
    computeThreat(state);
  }

  // ---------- snapshot + hooks ----------
  function snapshotData(state) {
    var d = state.diplomacy;
    return {
      rivals: state.rivals.map(function (r) {
        return {
          index: r.index, name: r.name, color: r.color,
          colorName: r.colorName, x: r.x, y: r.y,
          ruler: r.ruler.name, rulerTraits: r.ruler.traits.slice(),
          pop: Math.round(r.pop), militia: Math.round(r.militia),
          stock: { food: Math.floor(r.stock.food), wood: Math.floor(r.stock.wood),
                   stone: Math.floor(r.stock.stone), iron: Math.floor(r.stock.iron),
                   gold: Math.floor(r.stock.gold) },
          buildings: buildingsOf(state, r.index).map(function (b) {
            return b.type;
          }),
          strength: strengthOf(state, r.index),
          happiness: Math.round(r.happiness), unrest: Math.round(r.unrest),
          discovered: r.discovered,
          relation: Math.round(rel(state, 0, r.index)),
          relationState: relationState(state, 0, r.index),
          lastAction: r.lastAction,
          research: r.research ? { known: r.research.known.slice(),
            current: r.research.current } : { known: [], current: null },
          walls: SC.walls ? SC.walls.snapshotData(state)[r.index] : null,
          direction: directionHint(state, r.index),
          distance: Math.round(distance(state, 0, r.index))
        };
      }),
      relations: d.relations.map(function (row) {
        return row.map(function (v) { return Math.round(v); });
      }),
      relationStates: d.relations.map(function (row, a) {
        return row.map(function (_, b) {
          return a === b ? '—' : relationState(state, a, b);
        });
      }),
      wars: Object.keys(d.wars).map(function (k) {
        var w = d.wars[k];
        return { a: w.a, b: w.b, sinceDay: w.sinceDay,
                 exhaustion: Math.round(w.exhaustion), score: w.score };
      }),
      parties: d.parties.map(function (p) {
        return { kind: p.kind, from: p.from, to: p.to, phase: p.phase,
                 units: p.units.length, x: Math.round(p.x), y: Math.round(p.y) };
      }),
      playerStrength: strengthOf(state, 0),
      playerWalls: SC.walls ? SC.walls.snapshotData(state)[0] : null,
      playerMilitia: militiaOf(state, 0),
      threatLevel: +d.threatLevel.toFixed(2),
      counts: d.counts,
      diplomacyLog: d.log.slice(-12)
    };
  }
  function forceDiplomacy(state, a, b, action) {
    switch (action) {
      case 'trade': return doTrade(state, a, b);
      case 'gift': return doGift(state, a, b);
      case 'alliance': return formAlliance(state, a, b);
      case 'betrayal': case 'betray': return betray(state, a, b, { force: true });
      case 'tribute': return demandTribute(state, a, b, { force: true });
      case 'raid': return launchRaid(state, a, b, { force: true });
      case 'war': return declareWar(state, a, b, 'forced by test', { force: true });
      case 'peace': return makePeace(state, a, b);
      default: return null;
    }
  }

  SC.rivals = {
    initState: initState, tick: tick,
    counselOptions: counselOptions, applyCounselEffect: applyCounselEffect,
    kingDecidesDiplomacy: kingDecidesDiplomacy,
    discoverRival: discoverRival, checkDiscovery: checkDiscovery,
    relation: rel, relationState: relationState, addRel: addRel,
    allied: allied, atWar: atWar,
    strengthOf: strengthOf, militiaOf: militiaOf, popOf: popOf,
    villageName: villageName, villageTitle: villageTitle,
    directionHint: directionHint, distance: distance,
    doTrade: doTrade, doGift: doGift, formAlliance: formAlliance,
    betray: betray, demandTribute: demandTribute, payTribute: payTribute,
    declareWar: declareWar, makePeace: makePeace, launchRaid: launchRaid,
    forceDiplomacy: forceDiplomacy, snapshotData: snapshotData,
    queuePrayer: queuePrayer
  };
})();
