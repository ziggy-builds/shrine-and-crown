/* SHRINE & CROWN — walls.js (v1.4 Walls & Defences)
   Palisade -> stone wall ring around every village core, built
   segment by segment by real builders (player) or in aggregate
   (rivals). The ring encloses the core (town hall, shrine, civic,
   houses, granary/market/tavern/library/well/barracks/smithy and
   watchtowers near the core); farms and the sawmill stay outside
   where fields and forest belong. Gates sit where the planner's
   main and cross streets leave the ring.

   Pathfinding truth: finished wall/corner segments are blocked
   tiles (economy.rebuildBlocked calls applyBlocked below). Gate
   tiles stay walkable, so villagers, caravans and travelers route
   through gates with the ordinary A*. Hostile parties are the
   exception: rivals.js intercepts them outside an intact ring
   and they must batter a gate/segment down (siege) before they
   can path inside. An unfinished or breached ring has real gaps
   and raiders walk straight in.

   Extend rule: a new, larger ring is built OUTSIDE the old one
   while the old ring still protects the village; when the new
   ring completes, the old segments are taken down (timber/stone
   reused in the new work — no refund, no gap in defence, nobody
   is ever trapped: gates are always walkable for friendlies).

   Stone upgrade needs Fortification research (documented in the
   tech description, King panel and Help). */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};
  var CFG = SC.CFG;

  // Tuning (also surfaced in Help / King panel).
  var WALL = {
    // hit points per segment kind, by tier (1 palisade, 2 stone)
    HP: { 1: { wall: 70, corner: 70, gate: 110 },
          2: { wall: 180, corner: 180, gate: 240 } },
    // pay-as-you-go cost when a builder starts a segment
    COST: { 1: { wall: { wood: 1 }, corner: { wood: 1 }, gate: { wood: 4 } },
            2: { wall: { stone: 1, wood: 1 }, corner: { stone: 1, wood: 1 },
                 gate: { stone: 4, wood: 1 } } },
    REPAIR_COST: { 1: { wood: 1 }, 2: { stone: 1 } },
    BUILD_SECONDS: { wall: 7, corner: 7, gate: 14 },
    UPGRADE_SECONDS: { wall: 9, corner: 9, gate: 16 },
    REPAIR_SECONDS: 6,
    MARGIN: 4,          // tiles of breathing room around the core
    MIN_HALF_X: 14, MIN_HALF_Y: 13,
    MAX_HALF: 32,
    CORNER_CUT: 3,      // rounded corners (diagonal steps)
    STRENGTH: { 1: 3.5, 2: 6 }  // intact-ring addition to strengthOf
  };
  var CORE_EXCLUDE = { farm: 1, sawmill: 1, stables: 1, quarry: 1, mine: 1, dock: 1 }; // fields/forest live outside

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function log(state, msg, kind) {
    if (SC.economy) SC.economy.log(state, msg, kind || 'build');
  }
  function banner(state, text, kind) {
    state.banner = { text: text, kind: kind || 'war', at: state.time };
  }
  function villageName(state, idx) {
    if (idx === 0) return 'Your village';
    var r = (state.rivals || [])[idx - 1];
    return r ? r.name : 'A rival village';
  }
  function stockOf(state, idx) {
    if (idx === 0) return state.stock;
    var r = (state.rivals || [])[idx - 1];
    return r ? r.stock : state.stock;
  }
  function traitsOf(state, idx) {
    if (idx === 0) return state.king ? state.king.traits : [];
    var r = (state.rivals || [])[idx - 1];
    return r && r.ruler ? r.ruler.traits : [];
  }
  function hasTrait(state, idx, id) {
    return traitsOf(state, idx).indexOf(id) >= 0;
  }

  // ---------- state ----------
  function blankVillage() {
    return { tier: 0, ring: null, segments: [], pending: null,
             project: null, threatAt: -1e9, lastRaidAt: -1e9,
             damagedAt: 0, manUntil: 0, siegeGate: null,
             checkT: 20, rivalProgress: 0, completedDay: 0 };
  }
  function ensure(state) {
    if (!state.walls) state.walls = {};
    for (var i = 0; i <= (state.rivals || []).length; i++) {
      if (!state.walls[i]) state.walls[i] = blankVillage();
      var w = state.walls[i];
      if (!w.segments) w.segments = [];
      if (w.tier === undefined) w.tier = w.segments.length ? 1 : 0;
    }
    return state.walls;
  }
  function of(state, idx) {
    ensure(state);
    return state.walls[idx] || blankVillage();
  }

  // ---------- ring geometry ----------
  function coreBounds(state, idx) {
    var list = SC.buildings.list(state, idx);
    var layout = SC.ai ? SC.ai.villageLayout(state, idx) : { cx: 0, cy: 0 };
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, any = false;
    list.forEach(function (b) {
      if (CORE_EXCLUDE[b.type]) return;
      // Watchtowers sit toward the perimeter by design; including
      // them would drag the ring out to meet every tower. A tower
      // inside the ring is integrated, a far one stays an outpost
      // (the planner pulls new towers to the ring edge instead).
      if (b.type === 'watchtower') return;
      any = true;
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w - 1); y1 = Math.max(y1, b.y + b.h - 1);
    });
    if (!any) {
      x0 = layout.cx - 6; x1 = layout.cx + 6;
      y0 = layout.cy - 6; y1 = layout.cy + 6;
    }
    return { x0: x0, y0: y0, x1: x1, y1: y1, cx: layout.cx, cy: layout.cy };
  }
  // Planned ring rectangle for a village (optionally forced bigger
  // than `minRing`, for Extend). Deterministic, no RNG.
  function planRing(state, idx, minRing) {
    var S = SC.scaleOf(state);
    var core = coreBounds(state, idx);
    var margin = S === 2 ? 5 : 3;
    var halfX = Math.max(Math.round(WALL.MIN_HALF_X * S / 2),
                         core.cx - core.x0 + margin,
                         core.x1 - core.cx + margin);
    var halfY = Math.max(Math.round(WALL.MIN_HALF_Y * S / 2),
                         core.cy - core.y0 + margin,
                         core.y1 - core.cy + margin);
    halfX = Math.min(halfX, WALL.MAX_HALF);
    halfY = Math.min(halfY, WALL.MAX_HALF);
    var ring = { x0: core.cx - halfX, x1: core.cx + halfX,
                 y0: core.cy - halfY, y1: core.cy + halfY };
    if (minRing) { // extend: strictly larger than the standing ring
      ring.x0 = Math.min(ring.x0, minRing.x0 - 3);
      ring.x1 = Math.max(ring.x1, minRing.x1 + 3);
      ring.y0 = Math.min(ring.y0, minRing.y0 - 3);
      ring.y1 = Math.max(ring.y1, minRing.y1 + 3);
    }
    // Keep off the map edge and grow past any building sitting on
    // the perimeter line (a farm on the line would be walled
    // through — push the line out instead, a few tries).
    var m = state.map;
    for (var tries = 0; tries < 5; tries++) {
      ring.x0 = Math.max(2, ring.x0); ring.y0 = Math.max(2, ring.y0);
      ring.x1 = Math.min(m.w - 3, ring.x1); ring.y1 = Math.min(m.h - 3, ring.y1);
      var clash = false;
      var list = SC.buildings.list(state, idx);
      for (var i = 0; i < list.length && !clash; i++) {
        var b = list[i];
        for (var y = b.y; y < b.y + b.h && !clash; y++)
          for (var x = b.x; x < b.x + b.w; x++)
            if (onPerimeter(ring, x, y)) { clash = true; break; }
      }
      if (!clash) break;
      ring.x0 -= 2; ring.x1 += 2; ring.y0 -= 2; ring.y1 += 2;
    }
    ring.x0 = Math.max(ring.x0, core.cx - WALL.MAX_HALF);
    ring.x1 = Math.min(ring.x1, core.cx + WALL.MAX_HALF);
    ring.y0 = Math.max(ring.y0, core.cy - WALL.MAX_HALF);
    ring.y1 = Math.min(ring.y1, core.cy + WALL.MAX_HALF);
    return ring;
  }
  function onPerimeter(ring, x, y) {
    return x >= ring.x0 && x <= ring.x1 && y >= ring.y0 && y <= ring.y1 &&
           (x === ring.x0 || x === ring.x1 || y === ring.y0 || y === ring.y1);
  }
  function insideRing(ring, x, y) {
    return !!ring && x > ring.x0 && x < ring.x1 && y > ring.y0 && y < ring.y1;
  }
  // Perimeter tiles with rounded (diagonal-cut) corners, gates
  // where the streets exit. Returns segment descriptors.
  function planSegments(state, idx, ring, tier) {
    var S = SC.scaleOf(state);
    var layout = SC.ai.villageLayout(state, idx);
    var cx = layout.cx, cy = layout.cy;
    var cut = S === 2 ? WALL.CORNER_CUT : 2;
    var tiles = {}; // "x,y" -> {x,y,kind,orient}
    function put(x, y, kind, orient) {
      tiles[x + ',' + y] = { x: x, y: y, kind: kind, orient: orient };
    }
    var x, y, i;
    for (x = ring.x0 + cut; x <= ring.x1 - cut; x++) {
      put(x, ring.y0, 'wall', 'h'); put(x, ring.y1, 'wall', 'h');
    }
    for (y = ring.y0 + cut; y <= ring.y1 - cut; y++) {
      put(ring.x0, y, 'wall', 'v'); put(ring.x1, y, 'wall', 'v');
    }
    for (i = 1; i < cut; i++) { // diagonal corner steps
      put(ring.x0 + cut - i, ring.y0 + i, 'corner', 'c');
      put(ring.x1 - cut + i, ring.y0 + i, 'corner', 'c');
      put(ring.x0 + cut - i, ring.y1 - i, 'corner', 'c');
      put(ring.x1 - cut + i, ring.y1 - i, 'corner', 'c');
    }
    // Gates: main street (cx-(S-1)..cx+(S-1)) north + south;
    // cross street rows (cy+5S..cy+5S+S) west + east, falling back
    // to the centre row if the ring is too small to reach it.
    var gateHalf = S - 1;
    for (x = cx - gateHalf; x <= cx + gateHalf; x++) {
      if (tiles[x + ',' + ring.y0]) put(x, ring.y0, 'gate', 'h');
      if (tiles[x + ',' + ring.y1]) put(x, ring.y1, 'gate', 'h');
    }
    var crossRows = [];
    for (y = cy + 5 * S; y <= cy + 5 * S + S; y++) crossRows.push(y);
    if (!tiles[ring.x0 + ',' + crossRows[0]]) crossRows = [cy, cy + 1];
    crossRows.forEach(function (gy) {
      if (tiles[ring.x0 + ',' + gy]) put(ring.x0, gy, 'gate', 'v');
      if (tiles[ring.x1 + ',' + gy]) put(ring.x1, gy, 'gate', 'v');
    });
    var m = state.map;
    var buildings = SC.buildings.list(state, idx);
    return Object.keys(tiles).map(function (k) {
      var t = tiles[k];
      var water = m.terrain[t.y * m.w + t.x] === SC.T.WATER;
      // A building standing on the line forms part of the ring.
      var merged = buildings.some(function (b) {
        return t.x >= b.x && t.x < b.x + b.w &&
               t.y >= b.y && t.y < b.y + b.h;
      });
      return { x: t.x, y: t.y, kind: t.kind, orient: t.orient,
               tier: tier, done: water || merged, water: water,
               progress: 0, buildSeconds: WALL.BUILD_SECONDS[t.kind],
               hp: water ? 9999 : WALL.HP[tier][t.kind],
               maxHp: water ? 9999 : WALL.HP[tier][t.kind],
               builderId: null, paid: water || merged };
    }).sort(function (a, b) { return a.y - b.y || a.x - b.x; });
  }

  // ---------- queries ----------
  function allSegments(w) {
    return w.pending ? w.segments.concat(w.pending.segments) : w.segments;
  }
  function info(state, idx) {
    var w = of(state, idx);
    var segs = w.segments;
    var done = segs.filter(function (s) { return s.done; });
    var breached = done.filter(function (s) {
      return !s.water && s.hp <= 0;
    });
    var damaged = done.filter(function (s) {
      return !s.water && s.hp > 0 && s.hp < s.maxHp * 0.98;
    });
    var gates = done.filter(function (s) { return s.kind === 'gate'; });
    var pct = segs.length ? done.length / segs.length : 0;
    var intact = segs.length > 0 && pct >= 1 && breached.length === 0;
    return { tier: w.tier, ring: w.ring, segments: segs.length,
             done: done.length, pct: pct, intact: intact,
             breached: breached.length, damaged: damaged.length,
             gates: gates.length,
             gateHp: gates.length ? Math.round(gates.reduce(function (a, s) {
               return a + Math.max(0, s.hp) / s.maxHp; }, 0) / gates.length * 100) : 0,
             project: w.project ? w.project.type : null,
             pendingPct: w.pending && w.pending.segments.length
               ? w.pending.segments.filter(function (s) { return s.done; }).length /
                 w.pending.segments.length : 0,
             manned: state.time < (w.manUntil || 0) };
  }
  function isIntact(state, idx) { return info(state, idx).intact; }
  function strengthAdd(state, idx) {
    var inf = info(state, idx);
    if (!inf.segments) return 0;
    if (inf.intact) return WALL.STRENGTH[inf.tier] || 0;
    return inf.pct * 1.5;
  }
  function safetyAdd(state, idx) {
    var inf = info(state, idx);
    if (!inf.segments) return 0;
    return inf.intact ? (inf.tier >= 2 ? 14 : 10) : inf.pct * 5;
  }
  function segmentAt(state, x, y) {
    ensure(state);
    for (var i = 0; i <= (state.rivals || []).length; i++) {
      var segs = allSegments(state.walls[i]);
      for (var j = 0; j < segs.length; j++)
        if (segs[j].x === x && segs[j].y === y)
          return { idx: i, seg: segs[j] };
    }
    return null;
  }
  function canUpgrade(state, idx) {
    var w = of(state, idx);
    return w.tier === 1 && info(state, idx).pct >= 1 &&
           SC.research && SC.research.has(state, 'fortification', idx);
  }
  function needsExtend(state, idx) {
    var w = of(state, idx);
    if (!w.ring || w.project) return false;
    var core = coreBounds(state, idx);
    // A core building has grown outside the ring.
    if (core.x0 <= w.ring.x0 || core.y0 <= w.ring.y0 ||
        core.x1 >= w.ring.x1 || core.y1 >= w.ring.y1) return true;
    // Ring nearly full and housing pressure: room to grow needed.
    var list = SC.buildings.list(state, idx).filter(function (b) {
      return !CORE_EXCLUDE[b.type];
    });
    var area = (w.ring.x1 - w.ring.x0) * (w.ring.y1 - w.ring.y0);
    var used = list.reduce(function (a, b) { return a + (b.w + 2) * (b.h + 2); }, 0);
    if (used > area * 0.62) {
      var pop = idx === 0 ? SC.economy.population(state)
                          : SC.rivals ? SC.rivals.popOf(state, idx) : 0;
      var housing = idx === 0 ? SC.economy.housingCap(state) : pop + 4;
      if (housing - pop <= 4) return true;
    }
    return false;
  }
  function threatLevel(state, idx) {
    var w = of(state, idx);
    var t = 0;
    if (state.time - w.lastRaidAt < CFG.DAY_SECONDS * 3) t += 0.55;
    else if (state.time - w.lastRaidAt < CFG.DAY_SECONDS * 7) t += 0.3;
    if (state.time - w.threatAt < CFG.DAY_SECONDS * 2) t += 0.4;
    if (idx === 0 && state.diplomacy) t += state.diplomacy.threatLevel * 0.6;
    if (SC.rivals) {
      for (var i = 0; i <= (state.rivals || []).length; i++) {
        if (i === idx) continue;
        if (SC.rivals.atWar(state, idx, i)) t += 0.5;
        else if (SC.rivals.relation(state, idx, i) < -35) t += 0.2;
      }
    }
    return clamp(t, 0, 1.4);
  }
  function noteThreat(state, idx) { of(state, idx).threatAt = state.time; }
  function noteRaid(state, idx) {
    var w = of(state, idx);
    w.lastRaidAt = state.time; w.threatAt = state.time;
  }

  // ---------- projects ----------
  function costFor(seg, projectType) {
    if (projectType === 'repair') return WALL.REPAIR_COST[seg.tier];
    if (projectType === 'upgrade') return WALL.COST[2][seg.kind];
    return WALL.COST[seg.tier][seg.kind];
  }
  function canAfford(stock, cost) {
    return Object.keys(cost).every(function (k) {
      return (stock[k] || 0) >= cost[k];
    });
  }
  function pay(stock, cost) {
    Object.keys(cost).forEach(function (k) { stock[k] -= cost[k]; });
  }
  function startProject(state, idx, type) {
    var w = of(state, idx);
    if (w.project) return false;
    var name = villageName(state, idx);
    if (type === 'build') {
      if (w.tier > 0) return false;
      w.ring = planRing(state, idx, null);
      w.segments = planSegments(state, idx, w.ring, 1);
      w.tier = 1;
      w.project = { type: 'build', startedDay: state.day };
      log(state, '🪵 ' + name + ' begins raising a palisade — ' +
        w.segments.length + ' segments of pointed timber around the ' +
        'village core, gates where the streets run out. Farms stay ' +
        'outside the ring.', idx === 0 ? 'build' : 'diplomacy');
      if (idx === 0) banner(state, '🪵 The palisade rises — builders at work', 'build');
    } else if (type === 'upgrade') {
      if (!canUpgrade(state, idx)) return false;
      w.project = { type: 'upgrade', startedDay: state.day };
      w.segments.forEach(function (s) { s.paid = s.water; s.progress = 0; });
      log(state, '🧱 ' + name + ' begins replacing the palisade with ' +
        'stone walls, segment by segment — the old timber stands ' +
        'until each stone length is ready.', idx === 0 ? 'build' : 'diplomacy');
      if (idx === 0) banner(state, '🧱 Stone walls rising over the palisade', 'build');
    } else if (type === 'extend') {
      if (!w.ring) return false;
      var ring = planRing(state, idx, w.ring);
      w.pending = { ring: ring,
                    segments: planSegments(state, idx, ring, w.tier) };
      w.project = { type: 'extend', startedDay: state.day };
      log(state, '🪵 ' + name + ' outgrows its walls — a larger ring ' +
        'is marked out beyond the old. The old ring stands guard ' +
        'until the new one closes.', idx === 0 ? 'build' : 'diplomacy');
      if (idx === 0) banner(state, '🪵 Extending the walls to a larger ring', 'build');
    } else if (type === 'repair') {
      var hurt = w.segments.some(function (s) {
        return s.done && !s.water && s.hp < s.maxHp * 0.98;
      });
      if (!hurt) return false;
      w.project = { type: 'repair', startedDay: state.day };
      w.segments.forEach(function (s) {
        if (s.done && !s.water && s.hp < s.maxHp * 0.98) {
          s.paid = false; s.progress = 0;
        }
      });
      log(state, '🔨 ' + name + ' sets builders to repairing the ' +
        (w.tier >= 2 ? 'stone walls' : 'palisade') + '.',
        idx === 0 ? 'build' : 'diplomacy');
    } else return false;
    return true;
  }
  function projectWorkList(w) {
    if (!w.project) return [];
    if (w.project.type === 'build')
      return w.segments.filter(function (s) { return !s.done; });
    if (w.project.type === 'extend')
      return w.pending ? w.pending.segments.filter(function (s) {
        return !s.done; }) : [];
    if (w.project.type === 'upgrade')
      return w.segments.filter(function (s) {
        return !s.water && s.tier < 2; });
    if (w.project.type === 'repair')
      return w.segments.filter(function (s) {
        return s.done && !s.water && s.hp < s.maxHp * 0.98; });
    return [];
  }
  function finishSegment(state, idx, seg) {
    var w = of(state, idx);
    var type = w.project ? w.project.type : 'build';
    seg.builderId = null; seg.progress = 0;
    if (type === 'upgrade') {
      seg.tier = 2;
      seg.maxHp = WALL.HP[2][seg.kind]; seg.hp = seg.maxHp;
    } else if (type === 'repair') {
      seg.hp = seg.maxHp;
    } else {
      seg.done = true;
      seg.maxHp = WALL.HP[seg.tier][seg.kind]; seg.hp = seg.maxHp;
      // Clear the ground the segment stands on (felled trees and
      // quarried rock become part of the work).
      var m = state.map, i = seg.y * m.w + seg.x;
      if (m.node[i] !== SC.N.NONE) m.node[i] = SC.N.NONE;
    }
    if (SC.economy) SC.economy.rebuildBlocked(state);
    checkProjectDone(state, idx);
  }
  function checkProjectDone(state, idx) {
    var w = of(state, idx);
    if (!w.project || projectWorkList(w).length) return;
    var type = w.project.type, name = villageName(state, idx);
    w.project = null;
    if (type === 'extend' && w.pending) {
      // New ring closed: old segments come down, material reused.
      w.ring = w.pending.ring;
      w.segments = w.pending.segments;
      w.pending = null;
      if (SC.economy) SC.economy.rebuildBlocked(state);
      log(state, '🛡️ The new, larger ring around ' + name.toLowerCase() +
        ' is complete — the old wall comes down and its timber is ' +
        'reused. The whole core stands inside now.',
        idx === 0 ? 'build' : 'diplomacy');
      if (idx === 0) banner(state, '🛡️ The extended walls are complete!', 'build');
    } else if (type === 'build') {
      w.completedDay = state.day;
      log(state, '🛡️ The palisade around ' + name.toLowerCase() +
        ' is complete — pointed timber on every side, gates on the ' +
        'streets. Raiders must batter their way in now.',
        idx === 0 ? 'build' : 'diplomacy');
      if (idx === 0) banner(state, '🛡️ Palisade complete — the village is walled!', 'build');
    } else if (type === 'upgrade') {
      w.tier = 2; w.completedDay = state.day;
      log(state, '🏰 Stone walls now ring ' + name.toLowerCase() +
        ' — fire cannot touch them, and gates that would shrug off ' +
        'a raid.', idx === 0 ? 'build' : 'diplomacy');
      if (idx === 0) banner(state, '🏰 Stone walls complete!', 'build');
    } else if (type === 'repair') {
      log(state, '🔨 The walls of ' + name.toLowerCase() +
        ' are repaired and whole again.', idx === 0 ? 'build' : 'diplomacy');
      if (idx === 0) banner(state, '🔨 Walls repaired', 'build');
    }
  }

  // ---------- damage / breach ----------
  function damageSegment(state, idx, seg, dmg, cause) {
    if (!seg || seg.water || seg.hp <= 0) return false;
    var wasIntact = isIntact(state, idx);
    seg.hp -= dmg;
    var w = of(state, idx);
    w.damagedAt = state.time;
    if (seg.hp > 0) return false;
    seg.hp = 0;
    if (SC.economy) SC.economy.rebuildBlocked(state);
    var what = seg.kind === 'gate' ? 'gate' : 'wall';
    log(state, '💥 BREACH! The ' + what + ' of ' +
      villageName(state, idx).toLowerCase() + ' is smashed through' +
      (cause ? ' (' + cause + ')' : '') + ' — a gap gapes in the ring.',
      'war');
    if (idx === 0) banner(state, '💥 The ' + what + ' is breached!', 'war');
    if (wasIntact) noteRaid(state, idx);
    return true;
  }
  // Nearest gate (preferred) or segment to an approaching party,
  // with the outside tile they must stand on to batter it.
  function attackTarget(state, idx, fromTile) {
    var w = of(state, idx);
    var ring = w.ring;
    if (!ring) return null;
    var cands = w.segments.filter(function (s) {
      return s.done && !s.water && s.hp > 0;
    });
    if (!cands.length) return null;
    function outsideOf(s) {
      // Outward normal from the ring centre side the segment is on.
      if (s.y === ring.y0) return { x: s.x, y: s.y - 1 };
      if (s.y === ring.y1) return { x: s.x, y: s.y + 1 };
      if (s.x === ring.x0) return { x: s.x - 1, y: s.y };
      if (s.x === ring.x1) return { x: s.x + 1, y: s.y };
      var cx = (ring.x0 + ring.x1) / 2, cy = (ring.y0 + ring.y1) / 2;
      return { x: s.x + (s.x < cx ? -1 : 1), y: s.y + (s.y < cy ? -1 : 1) };
    }
    var best = null, bestScore = 1e9;
    cands.forEach(function (s) {
      var d = Math.hypot(s.x - fromTile.x, s.y - fromTile.y);
      var score = d - (s.kind === 'gate' ? 14 : 0); // gates are the weak point
      if (score < bestScore) { bestScore = score; best = s; }
    });
    return { seg: best, outside: outsideOf(best) };
  }
  function gateInsideTile(state, idx, seg) {
    var w = of(state, idx), ring = w.ring;
    if (!ring || !seg) return null;
    if (seg.y === ring.y0) return { x: seg.x, y: seg.y + 1 };
    if (seg.y === ring.y1) return { x: seg.x, y: seg.y - 1 };
    if (seg.x === ring.x0) return { x: seg.x + 1, y: seg.y };
    if (seg.x === ring.x1) return { x: seg.x - 1, y: seg.y };
    return { x: seg.x, y: seg.y };
  }

  // ---------- blocked tiles (called by economy.rebuildBlocked) ----------
  function applyBlocked(state, blocked) {
    if (!state.walls) return;
    var m = state.map;
    Object.keys(state.walls).forEach(function (k) {
      allSegments(state.walls[k]).forEach(function (s) {
        // Finished wall/corner segments block; gates stay walkable
        // for friendlies (hostiles are intercepted by rivals.js);
        // a breached segment (hp 0) is a real gap again.
        if (s.done && s.kind !== 'gate' && s.hp > 0 &&
            s.x >= 0 && s.y >= 0 && s.x < m.w && s.y < m.h)
          blocked[s.y * m.w + s.x] = 1;
      });
    });
  }

  // ---------- player builders (called from ai.decide / tickPeasant) ----------
  function builderCap(state) {
    return SC.economy.population(state) >= 12 ? 3 : 2;
  }
  function claimWork(state, p) {
    var w = of(state, 0);
    if (!w.project) return null;
    var active = state.peasants.filter(function (q) {
      return q !== p && q.task && q.task.type === 'wall';
    }).length;
    if (active >= builderCap(state)) return null;
    var work = projectWorkList(w);
    var t = SC.ai.tileOf(p);
    var best = null, bestD = 1e9;
    work.forEach(function (s) {
      if (s.builderId !== null && s.builderId !== p.id) {
        var holder = SC.people ? SC.people.personById(state, s.builderId) : null;
        if (holder && SC.people.ableToWork(holder)) return;
        s.builderId = null;
      }
      var d = Math.hypot(s.x - t.x, s.y - t.y);
      if (d < bestD) { bestD = d; best = s; }
    });
    if (!best) return null;
    if (!best.paid) {
      var cost = costFor(best, w.project.type);
      if (!canAfford(state.stock, cost)) return null; // gather first
      pay(state.stock, cost);
      best.paid = true;
      // Fell/quarry the segment's ground as work begins.
      var m = state.map, i = best.y * m.w + best.x;
      if (m.node[i] !== SC.N.NONE) {
        m.node[i] = SC.N.NONE;
        if (SC.economy) SC.economy.rebuildBlocked(state);
      }
    }
    best.builderId = p.id;
    return best;
  }
  function segmentByKey(state, key) {
    var w = of(state, 0);
    var segs = allSegments(w);
    for (var i = 0; i < segs.length; i++)
      if (segs[i].x + ',' + segs[i].y === key) return segs[i];
    return null;
  }
  function workSecondsFor(state, seg) {
    var w = of(state, 0);
    if (!w.project) return WALL.BUILD_SECONDS[seg.kind];
    if (w.project.type === 'upgrade') return WALL.UPGRADE_SECONDS[seg.kind];
    if (w.project.type === 'repair') return WALL.REPAIR_SECONDS;
    return WALL.BUILD_SECONDS[seg.kind];
  }

  // ---------- rival aggregate building + decisions ----------
  function rivalWantsWalls(state, idx) {
    var r = (state.rivals || [])[idx - 1];
    if (!r) return 0;
    var threat = threatLevel(state, idx);
    var score = 0.16 + threat * 0.75 +
      (hasTrait(state, idx, 'paranoid') ? 0.5 : 0) +
      (hasTrait(state, idx, 'warlike') ? 0.42 : 0) +
      (hasTrait(state, idx, 'cautious') ? 0.34 : 0) +
      (hasTrait(state, idx, 'ambitious') ? 0.2 : 0) +
      (hasTrait(state, idx, 'industrious') ? 0.18 : 0) -
      (hasTrait(state, idx, 'lazy') ? 0.42 : 0) -
      (hasTrait(state, idx, 'kind') ? 0.3 : 0) -
      (hasTrait(state, idx, 'generous') ? 0.28 : 0);
    if (r.pop < 8) score -= 0.35;
    if (state.day < 4) score -= 0.4;
    if (r.stock.wood < 60) score -= 0.25;
    return score;
  }
  function tickRival(state, idx, dt) {
    var w = of(state, idx);
    var r = (state.rivals || [])[idx - 1];
    if (!r) return;
    if (w.project) {
      // Aggregate builders: a segment every few seconds, paid
      // from the rival's real stock; pauses when they cannot pay.
      var work = projectWorkList(w);
      if (!work.length) { checkProjectDone(state, idx); return; }
      var rate = (1 + r.pop / 16) *
        (hasTrait(state, idx, 'industrious') ? 1.3
         : hasTrait(state, idx, 'lazy') ? 0.65 : 1);
      w.rivalProgress += dt * rate;
      var seg = work[0];
      var need = workSecondsForRival(w, seg);
      if (w.rivalProgress >= need) {
        var cost = seg.paid ? {} : costFor(seg, w.project.type);
        if (!canAfford(r.stock, cost)) { w.rivalProgress = need; return; }
        pay(r.stock, cost);
        seg.paid = true;
        w.rivalProgress = 0;
        finishSegment(state, idx, seg);
      }
      return;
    }
    w.checkT -= dt;
    if (w.checkT > 0) return;
    w.checkT = CFG.DAY_SECONDS * 0.8;
    var inf = info(state, idx);
    if (inf.breached > 0 || inf.damaged >= 3) {
      startProject(state, idx, 'repair'); return;
    }
    if (w.tier === 0) {
      if (state.rng.chance(clamp(rivalWantsWalls(state, idx), 0, 0.92)))
        startProject(state, idx, 'build');
    } else if (canUpgrade(state, idx)) {
      var up = 0.3 + threatLevel(state, idx) * 0.5 +
        (hasTrait(state, idx, 'paranoid') ? 0.3 : 0) +
        (hasTrait(state, idx, 'warlike') ? 0.25 : 0) -
        (hasTrait(state, idx, 'lazy') ? 0.3 : 0);
      if (r.stock.stone > 90 && state.rng.chance(clamp(up, 0, 0.9)))
        startProject(state, idx, 'upgrade');
    } else if (needsExtend(state, idx)) {
      if (state.rng.chance(0.55)) startProject(state, idx, 'extend');
    }
  }
  function workSecondsForRival(w, seg) {
    if (!w.project) return WALL.BUILD_SECONDS[seg.kind];
    if (w.project.type === 'upgrade') return WALL.UPGRADE_SECONDS[seg.kind];
    if (w.project.type === 'repair') return WALL.REPAIR_SECONDS;
    return WALL.BUILD_SECONDS[seg.kind];
  }

  // ---------- tick ----------
  function tick(state, dt) {
    ensure(state);
    for (var idx = 1; idx <= (state.rivals || []).length; idx++)
      tickRival(state, idx, dt);
    // Release segments whose builder was pulled away (militia
    // muster, sickness, refusal) so another builder can claim them.
    var w0 = of(state, 0);
    allSegments(w0).forEach(function (sg) {
      if (sg.builderId === null || sg.builderId === undefined) return;
      var holder = SC.people
        ? SC.people.personById(state, sg.builderId) : null;
      if (!holder || !holder.task || holder.task.type !== 'wall' ||
          holder.task.segKey !== sg.x + ',' + sg.y)
        sg.builderId = null;
    });
    // Player auto-repair: a breached ring left gaping for a day
    // gets patched even without a decree (villagers insist).
    var w = of(state, 0);
    if (w.project && !projectWorkList(w).length)
      checkProjectDone(state, 0); // work finished by other hands
    if (!w.project && w.tier > 0 && w.damagedAt &&
        state.time - w.damagedAt > CFG.DAY_SECONDS) {
      var inf = info(state, 0);
      if (inf.breached > 0) startProject(state, 0, 'repair');
    }
  }

  // ---------- test / staging hooks ----------
  function forceBuild(state, idx, tier) {
    var w = of(state, idx);
    w.ring = planRing(state, idx, null);
    w.segments = planSegments(state, idx, w.ring, tier || 1);
    w.tier = tier || 1;
    w.pending = null; w.project = null;
    w.segments.forEach(function (s) {
      s.done = true; s.paid = true;
      if (!s.water) { s.maxHp = WALL.HP[s.tier][s.kind]; s.hp = s.maxHp; }
      var m = state.map, i = s.y * m.w + s.x;
      if (m.node[i] !== SC.N.NONE) m.node[i] = SC.N.NONE;
    });
    if (SC.economy) SC.economy.rebuildBlocked(state);
    return info(state, idx);
  }
  function snapshotData(state) {
    ensure(state);
    var out = {};
    for (var i = 0; i <= (state.rivals || []).length; i++) {
      var inf = info(state, i);
      out[i] = { tier: inf.tier, segments: inf.segments, done: inf.done,
                 pct: +inf.pct.toFixed(2), intact: inf.intact,
                 breached: inf.breached, damaged: inf.damaged,
                 gates: inf.gates, gateHp: inf.gateHp,
                 project: inf.project,
                 ring: inf.ring ? { x0: inf.ring.x0, y0: inf.ring.y0,
                                    x1: inf.ring.x1, y1: inf.ring.y1 } : null };
    }
    return out;
  }

  SC.walls = {
    WALL: WALL, ensure: ensure, of: of, info: info, isIntact: isIntact,
    planRing: planRing, planSegments: planSegments,
    insideRing: insideRing, onPerimeter: onPerimeter,
    coreBounds: coreBounds, segmentAt: segmentAt,
    canUpgrade: canUpgrade, needsExtend: needsExtend,
    threatLevel: threatLevel, noteThreat: noteThreat, noteRaid: noteRaid,
    startProject: startProject, projectWorkList: projectWorkList,
    finishSegment: finishSegment, damageSegment: damageSegment,
    attackTarget: attackTarget, gateInsideTile: gateInsideTile,
    applyBlocked: applyBlocked, claimWork: claimWork,
    segmentByKey: segmentByKey, workSecondsFor: workSecondsFor,
    strengthAdd: strengthAdd, safetyAdd: safetyAdd,
    costFor: costFor, tick: tick, forceBuild: forceBuild,
    snapshotData: snapshotData
  };
})();
