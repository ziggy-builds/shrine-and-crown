/* SHRINE & CROWN — main.js
   Boot, game loop, camera/input (drag pan, pinch/wheel zoom, tap inspect,
   WASD/arrows). Exposes window.__SC test hooks (fastForward/snapshot). */
(function () {
  'use strict';
  var SC = window.SC = window.SC || {};
  var CFG = SC.CFG;

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var minimap = document.getElementById('minimap');
  var mmCtx = minimap.getContext('2d');
  var view = { w: 0, h: 0 };
  var state = null;
  var cam = { x: 0, y: 0, zoom: 1.4 };
  var speed = 1, paused = false;
  var prayerPausedUI = false, autoPraySetting = null;
  var selected = null, followId = null;
  var keys = {};

  function layout() {
    // Layout-viewport measures only; pixel heights set from JS (Cat's
    // file viewer collapses viewport units and lies about orientation).
    var w = document.documentElement.clientWidth || window.innerWidth;
    var h = document.documentElement.clientHeight || window.innerHeight;
    view.w = w; view.h = h;
    document.body.style.width = w + 'px';
    document.body.style.height = h + 'px';
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', layout);
  window.addEventListener('orientationchange', function () { setTimeout(layout, 60); });

  function centreOnVillage() {
    var s = state.map.start;
    cam.x = (s.x + 0.5) * CFG.TILE;
    cam.y = (s.y + 0.5) * CFG.TILE;
    // v1.3: frame ~15 tiles across on a phone (person ~28px,
    // tools readable), ~30 on desktop.
    cam.zoom = Math.max(0.6, Math.min(2.2, view.w / (15 * CFG.TILE)));
    if (view.w > 700) cam.zoom = Math.min(1.9, view.w / (30 * CFG.TILE));
  }
  function clampCam() {
    var m = state.map;
    cam.x = Math.max(0, Math.min(m.w * CFG.TILE, cam.x));
    cam.y = Math.max(0, Math.min(m.h * CFG.TILE, cam.y));
    cam.zoom = Math.max(0.04, Math.min(4.0, cam.zoom)); // whole 288 world .. village detail
  }

  function newWorld(seed) {
    if (seed === undefined || seed === null || seed === '') {
      seed = String(Math.floor(Math.random() * 900000) + 100000);
    }
    state = SC.economy.createGame(seed);
    if (state.prayer) state.prayer.autoPray = autoPraySetting;
    selected = null; followId = null; started = true;
    centreOnVillage();
    SC.ui.toast('👑 ' + state.king.name + ' takes the throne — ' +
      SC.king.traitNames(state.king).join(', ') + '.', 5200);
    SC.ui.update(state, selected, hooks);
  }

  // ---------- Stage 6: save / load / start flow ----------
  var started = false;        // a world has been chosen/continued
  var saveStatus = '';
  var saveConfirm = null;
  var lastAutosaveAt = 0, lastAutosaveDay = 0, autosaveQueued = false;
  function currentSummary() {
    return state && started ? SC.save.summaryOf(state) : null;
  }
  function autosaveNow(reason) {
    if (!state || !started || !SC.save) return null;
    var res = SC.save.saveAutosave(state, cam);
    lastAutosaveAt = performance.now();
    lastAutosaveDay = state.day;
    if (!res.ok && reason === 'manual') saveStatus = res.error;
    return res;
  }
  function applyLoaded(loaded, label) {
    state = loaded.state;
    if (state.prayer) state.prayer.autoPray = autoPraySetting;
    selected = null; followId = null;
    if (loaded.camera) {
      cam.x = loaded.camera.x; cam.y = loaded.camera.y;
      cam.zoom = loaded.camera.zoom || cam.zoom;
      clampCam();
    } else centreOnVillage();
    started = true;
    lastAutosaveDay = state.day;
    SC.ui.hideStart(); SC.ui.hideSave();
    SC.ui.toast('💾 ' + label + ' — Day ' + state.day + ', ' +
      state.king.name + ', pop ' + SC.economy.population(state) + '.', 5200);
    SC.ui.update(state, selected, hooks);
    return snapshot();
  }
  function openSavePanel(status) {
    if (status !== undefined) saveStatus = status;
    SC.ui.renderSave({
      slots: SC.save.allSlotSummaries(),
      autosave: SC.save.autosaveSummary(),
      status: saveStatus ||
        (SC.save.storageAvailable()
          ? 'Browser storage is working. Exported .json files still ' +
            'make the safest keepsake.'
          : '⚠️ This viewer does not persist browser storage — ' +
            'export a .json file to keep this world.'),
      confirm: saveConfirm,
      storageOk: SC.save.storageAvailable()
    });
  }
  function openStart(current) {
    SC.ui.renderStart({
      autosave: SC.save.autosaveSummary(),
      current: current ? currentSummary() : null,
      storageOk: SC.save.storageAvailable()
    });
  }
  function exportSave() {
    var text = SC.save.serializeToString(state, { camera: cam });
    var name = SC.save.exportFilename(state);
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url); a.remove();
      }, 400);
      saveStatus = '⬇ Exported ' + name + ' (' +
        Math.round(text.length / 1024) + ' KB). Keep that file — ' +
        'Import loads it back anywhere.';
    } catch (e) {
      saveStatus = 'Export was blocked by this viewer. Copy the save ' +
        'from the paste box instead after tapping Import pasted save ' +
        'with an empty box.';
    }
    openSavePanel();
  }
  function importSaveText(text) {
    if (!text || !String(text).trim()) {
      saveStatus = 'Paste a save JSON first, or use Import a save file.';
      openSavePanel(); return null;
    }
    try {
      var loaded = SC.save.parseSaveString(text);
      return applyLoaded(loaded, 'Imported save loaded');
    } catch (e) {
      saveStatus = '⚠️ ' + e.message + ' Your current world is untouched.';
      openSavePanel();
      return null;
    }
  }
  function saveAction(action, slot, paste) {
    slot = slot ? parseInt(slot, 10) : null;
    if (action === 'close') { saveConfirm = null; SC.ui.hideSave(); return; }
    if (action === 'save-auto') {
      var r = autosaveNow('manual');
      saveStatus = r && r.ok
        ? '💾 Autosaved — Day ' + state.day + ' (' +
          Math.round(r.bytes / 1024) + ' KB).'
        : (r ? r.error : 'Autosave failed.');
      openSavePanel(); return;
    }
    if (action === 'load-auto') {
      try {
        var loaded = SC.save.loadAutosave();
        if (loaded) applyLoaded(loaded, 'Autosave loaded');
      } catch (e) {
        saveStatus = '⚠️ ' + e.message; openSavePanel();
      }
      return;
    }
    if (action === 'save') {
      var existing = SC.save.slotSummary(slot);
      if (existing && !(saveConfirm && saveConfirm.action === 'save' &&
                        saveConfirm.slot === slot)) {
        saveConfirm = { action: 'save', slot: slot };
        saveStatus = 'Slot ' + slot + ' already holds Day ' +
          existing.day + ' (' + existing.king + '). Tap Overwrite? ' +
          'to replace it.';
        openSavePanel(); return;
      }
      saveConfirm = null;
      var res = SC.save.saveSlot(slot, state, cam);
      saveStatus = res.ok
        ? '💾 Saved to Slot ' + slot + ' — Day ' + state.day + ' (' +
          Math.round(res.bytes / 1024) + ' KB).'
        : res.error;
      openSavePanel(); return;
    }
    if (action === 'load') {
      try {
        var slotLoaded = SC.save.loadSlot(slot);
        if (slotLoaded) applyLoaded(slotLoaded, 'Slot ' + slot + ' loaded');
      } catch (e) {
        saveStatus = '⚠️ ' + e.message; openSavePanel();
      }
      return;
    }
    if (action === 'delete') {
      if (!(saveConfirm && saveConfirm.action === 'delete' &&
            saveConfirm.slot === slot)) {
        saveConfirm = { action: 'delete', slot: slot };
        saveStatus = 'Tap Delete? again to erase Slot ' + slot + '.';
        openSavePanel(); return;
      }
      saveConfirm = null;
      SC.save.deleteSlot(slot);
      saveStatus = '🗑 Slot ' + slot + ' deleted.';
      openSavePanel(); return;
    }
    if (action === 'export') { exportSave(); return; }
    if (action === 'import-file') {
      var fi = document.getElementById('import-file');
      if (fi) fi.click();
      return;
    }
    if (action === 'import-paste') { importSaveText(paste); return; }
  }
  function startAction(action, seed) {
    if (action === 'continue') {
      try {
        var loaded = SC.save.loadAutosave();
        if (loaded) { applyLoaded(loaded, 'Continued'); return; }
      } catch (e) {
        SC.ui.toast('⚠️ ' + e.message, 6000);
      }
      openStart(false); return;
    }
    if (action === 'resume') { SC.ui.hideStart(); return; }
    if (action === 'new') {
      SC.ui.hideStart();
      newWorld(seed && String(seed).trim() ? String(seed).trim() : undefined);
      started = true;
      lastAutosaveAt = performance.now(); lastAutosaveDay = state.day;
    }
  }
  window.addEventListener('beforeunload', function () {
    autosaveNow('unload');
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') autosaveNow('hidden');
  });

  var hooks = {
    togglePause: function () {
      paused = !paused;
      SC.ui.setSpeedUI(speed, paused);
    },
    setSpeed: function (s) {
      speed = s; paused = false;
      SC.ui.setSpeedUI(speed, paused);
    },
    newWorld: function () { openStart(true); },
    openSave: function () { saveConfirm = null; openSavePanel(''); },
    saveAction: saveAction,
    startAction: startAction,
    toggleSound: function () {
      var on = SC.sound.setEnabled(!SC.sound.isEnabled());
      SC.ui.setSoundUI(on);
      SC.ui.toast(on ? '🔊 Sound on — prayer chime, decree tick, ' +
        'event sting, battle thud.' : '🔇 Sound off.', 3200);
      if (on) SC.sound.play('prayer');
    },
    followKing: function () {
      followId = state.king.id;
      selected = { kind: 'person', id: state.king.id };
      SC.ui.update(state, selected, hooks);
      SC.ui.toast('👑 Following ' + state.king.name +
        ' — drag the map to let go.', 3200);
    },
    jumpVillage: function () {
      followId = null; centreOnVillage();
      SC.ui.toast('🏠 Your village.', 2200);
    },
    answerPrayer: function (choice) {
      var outcome = SC.prayer.answer(state, choice);
      if (outcome) SC.ui.showOutcome(outcome);
      SC.ui.update(state, selected, hooks);
      return outcome;
    },
    select: function (sel, follow) {
      selected = sel;
      followId = sel && follow && sel.kind === 'person' ? sel.id : null;
      if (sel && state) SC.ui.update(state, selected, hooks);
      if (!sel) SC.ui.update(state, null, hooks);
    }
  };

  // ---------- input: pan / pinch / tap ----------
  var pointers = new Map();
  var dragStart = null, pinchStart = null, moved = 0, downAt = 0;
  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      dragStart = { x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y };
      moved = 0; downAt = performance.now();
    } else if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      pinchStart = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
                     zoom: cam.zoom };
      dragStart = null;
    }
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinchStart) {
      var pts = Array.from(pointers.values());
      var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStart.d > 0) cam.zoom = pinchStart.zoom * d / pinchStart.d;
      clampCam();
      return;
    }
    if (dragStart) {
      var dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
      moved = Math.max(moved, Math.hypot(dx, dy));
      if (moved > 6) {
        followId = null;
        cam.x = dragStart.camX - dx / cam.zoom;
        cam.y = dragStart.camY - dy / cam.zoom;
        clampCam();
      }
    }
  });
  function pointerEnd(e) {
    var wasTap = pointers.size === 1 && moved <= 6 &&
                 performance.now() - downAt < 400;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = null;
    if (pointers.size === 0) dragStart = null;
    if (wasTap) tapSelect(e.clientX, e.clientY);
  }
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    var before = screenToWorld(e.clientX, e.clientY);
    cam.zoom *= e.deltaY < 0 ? 1.12 : 0.89;
    clampCam();
    var after = screenToWorld(e.clientX, e.clientY);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
    clampCam();
  }, { passive: false });
  minimap.addEventListener('pointerdown', function (e) {
    var r = minimap.getBoundingClientRect();
    var fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    cam.x = fx * state.map.w * CFG.TILE;
    cam.y = fy * state.map.h * CFG.TILE;
    followId = null;
    clampCam();
  });
  window.addEventListener('keydown', function (e) {
    keys[e.key.toLowerCase()] = true;
    if (e.key === ' ') { e.preventDefault(); hooks.togglePause(); }
    if (e.key === '1') hooks.setSpeed(1);
    if (e.key === '2') hooks.setSpeed(2);
    if (e.key === '4') hooks.setSpeed(4);
  });
  window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });

  function screenToWorld(px, py) {
    return { x: cam.x + (px - view.w / 2) / cam.zoom,
             y: cam.y + (py - view.h / 2) / cam.zoom };
  }
  function tapSelect(px, py) {
    var w = screenToWorld(px, py);
    var best = null, bestD = 1.1 * CFG.TILE;
    state.peasants.concat([state.king]).forEach(function (p) {
      var d = Math.hypot(p.x - w.x, p.y - 12 - w.y);
      if (d < bestD) { bestD = d; best = { kind: 'person', id: p.id }; }
    });
    // Stage 5: rival villagers and marching parties are inspectable.
    if (!best && state.rivals) {
      state.rivals.forEach(function (r) {
        if (!r.discovered) return;
        r.agents.forEach(function (a) {
          var d = Math.hypot(a.x - w.x, a.y - 14 - w.y);
          if (d < bestD) { bestD = d; best = { kind: 'rivalAgent', id: a.id }; }
        });
      });
    }
    if (!best && state.diplomacy) {
      state.diplomacy.parties.forEach(function (party) {
        party.units.forEach(function (u) {
          var d = Math.hypot(u.x - w.x, u.y - 14 - w.y);
          if (d < bestD) { bestD = d; best = { kind: 'party', id: party.id }; }
        });
      });
    }
    if (!best) {
      var tx = Math.floor(w.x / CFG.TILE), ty = Math.floor(w.y / CFG.TILE);
      state.buildings.forEach(function (b) {
        if (tx >= b.x && tx < b.x + b.w && ty >= b.y - 1 && ty < b.y + b.h)
          best = { kind: 'building', id: b.id };
      });
      if (!best && state.rivalBuildings) {
        state.rivalBuildings.forEach(function (b) {
          if (tx >= b.x && tx < b.x + b.w && ty >= b.y - 1 && ty < b.y + b.h &&
              state.explored[ty * state.map.w + tx])
            best = { kind: 'rivalBuilding', id: b.id };
        });
      }
    }
    hooks.select(best, false);
  }

  // ---------- loop ----------
  var last = performance.now(), uiT = 0, mmT = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!state) return;
    // keyboard pan
    var pan = 520 / cam.zoom * dt;
    if (keys['a'] || keys['arrowleft']) { cam.x -= pan; followId = null; }
    if (keys['d'] || keys['arrowright']) { cam.x += pan; followId = null; }
    if (keys['w'] || keys['arrowup']) { cam.y -= pan; followId = null; }
    if (keys['s'] || keys['arrowdown']) { cam.y += pan; followId = null; }
    clampCam();
    // Stage 3: while the prayer card is open, time holds its breath;
    // the prior speed resumes untouched once Cat answers.
    var prayerOpen = state.prayer && state.prayer.phase === 'open';
    if (prayerOpen !== prayerPausedUI) {
      prayerPausedUI = prayerOpen;
      SC.ui.setSpeedUI(speed, paused || prayerOpen);
      if (prayerOpen) SC.ui.update(state, selected, hooks);
    }
    if (!paused && !prayerOpen && started) {
      var simDt = dt * speed, steps = Math.max(1, Math.ceil(simDt / 0.05));
      for (var i = 0; i < steps; i++) SC.ai.tick(state, simDt / steps);
      // Stage 6 autosave: every ~30s and on day rollover.
      // v1.6: defer to idle time — serialize is ~26ms on desktop
      // at pop 20 and a visible hitch on a phone mid-frame.
      if (state.day !== lastAutosaveDay ||
          performance.now() - lastAutosaveAt > 30000) {
        if (!autosaveQueued) {
          autosaveQueued = true;
          var queueSave = window.requestIdleCallback ||
            function (fn) { setTimeout(fn, 0); };
          queueSave(function () {
            autosaveQueued = false;
            autosaveNow('timer');
          }, { timeout: 4000 });
        }
      }
    }
    if (followId !== null) {
      var p = state.peasants.concat([state.king])
        .filter(function (q) { return q.id === followId; })[0];
      if (p) { cam.x += (p.x - cam.x) * 0.12; cam.y += (p.y - cam.y) * 0.12; }
    }
    SC.render.render(ctx, view, state, cam, selected, now);
    uiT -= dt; mmT -= dt;
    if (uiT <= 0) { uiT = 0.25; SC.ui.update(state, selected, hooks); }
    if (mmT <= 0) {
      mmT = 0.5;
      var size = minimap.width;
      SC.render.renderMinimap(mmCtx, size, state, cam, view);
    }
  }

  // ---------- boot + test hooks ----------
  layout();
  SC.ui.init(hooks);
  SC.ui.setSpeedUI(speed, paused);
  if (SC.sound) SC.ui.setSoundUI(SC.sound.initFromSettings());
  var importFile = document.getElementById('import-file');
  if (importFile) importFile.addEventListener('change', function () {
    var f = importFile.files && importFile.files[0];
    importFile.value = '';
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () { importSaveText(String(reader.result)); };
    reader.onerror = function () {
      saveStatus = '⚠️ That file could not be read.';
      openSavePanel();
    };
    reader.readAsText(f);
  });
  var params = new URLSearchParams(window.location.search);
  SC.render.loadSprites(function () {
    var seedParam = params.get('seed');
    if (seedParam) {
      // Explicit seed link/test: start that world directly.
      newWorld(seedParam);
      started = true;
      lastAutosaveAt = performance.now();
      lastAutosaveDay = state.day;
    } else {
      // Placeholder world behind the title; sim does not run and
      // nothing autosaves until Cat chooses Continue or New World.
      newWorld(undefined);
      started = false;
      openStart(false);
    }
    requestAnimationFrame(frame);
  });
  window.__SC = {
    version: SC.VERSION,
    get state() { return state; },
    get cam() { return cam; },
    fastForward: function (seconds) {
      SC.ai.fastForward(state, seconds);
      SC.ui.update(state, selected, hooks);
      return snapshot();
    },
    newWorld: newWorld,
    // Test hook: re-crown the king with specific traits (divergence tests).
    forceKing: function (traits) {
      var ok = SC.king.applyTraits(state, traits);
      if (ok) SC.ui.update(state, selected, hooks);
      return ok ? snapshot() : null;
    },
    // Stage 3 hooks: force a prayer now, auto-answer mode for tests
    // ('first' | 'silent' | index | fn), answer programmatically.
    forcePrayer: function (kind, context) {
      var ok = SC.prayer.forcePrayer(state, kind, context);
      SC.ui.update(state, selected, hooks);
      return ok;
    },
    answerPrayer: function (choice) { return hooks.answerPrayer(choice); },
    // Stage 4 hooks (harmless in production): events, unrest, succession.
    forceEvent: function (kind) {
      var ok = SC.events.forceEvent(state, kind);
      SC.ui.update(state, selected, hooks);
      return ok;
    },
    setUnrest: function (n) {
      SC.people.setUnrest(state, n);
      SC.ui.update(state, selected, hooks);
      return snapshot();
    },
    killKing: function (cause) {
      SC.people.killKing(state, cause || 'old age');
      selected = null;
      SC.ui.update(state, selected, hooks);
      return snapshot();
    },
    forceSuccession: function (reason) {
      SC.people.succession(state, reason || 'deposed by rebellion');
      selected = null;
      SC.ui.update(state, selected, hooks);
      return snapshot();
    },
    // Stage 5 hooks (harmless in production): rivals + diplomacy.
    discoverRival: function (i) {
      var ok = SC.rivals.discoverRival(state, i, 'test hook');
      SC.ui.update(state, selected, hooks);
      return ok;
    },
    forceDiplomacy: function (a, b, action) {
      var r = SC.rivals.forceDiplomacy(state, a, b, action);
      SC.ui.update(state, selected, hooks);
      return !!r;
    },
    forceTrade: function (a, b) { return this.forceDiplomacy(a, b, 'trade'); },
    forceWar: function (a, b) { return this.forceDiplomacy(a, b, 'war'); },
    forceRaid: function (a, b) { return this.forceDiplomacy(a, b, 'raid'); },
    forceBetrayal: function (a, b) {
      if (!SC.rivals.allied(state, a, b)) SC.rivals.formAlliance(state, a, b);
      return this.forceDiplomacy(a, b, 'betrayal');
    },
    // v1.4 hook: instant complete ring (staging/tests).
    forceWalls: function (idx, tier) {
      var inf = SC.walls.forceBuild(state, idx || 0, tier || 1);
      SC.ui.update(state, selected, hooks);
      return inf;
    },
    centerOn: function (tx, ty) {
      cam.x = (tx + 0.5) * CFG.TILE; cam.y = (ty + 0.5) * CFG.TILE;
      followId = null; clampCam();
      return { x: cam.x, y: cam.y };
    },
    get autoPray() { return autoPraySetting; },
    set autoPray(v) {
      autoPraySetting = v;
      if (state && state.prayer) state.prayer.autoPray = v;
    },
    // Stage 6 hooks.
    saveNow: function () { return autosaveNow('manual'); },
    loadAutosave: function () {
      var loaded = SC.save.loadAutosave();
      return loaded ? applyLoaded(loaded, 'Autosave loaded') : null;
    },
    exportSaveText: function () {
      return SC.save.serializeToString(state, { camera: cam });
    },
    importSaveText: function (text) { return importSaveText(text); },
    openSave: function () { hooks.openSave(); },
    openStart: function () { openStart(true); },
    startAction: startAction,
    saveAction: saveAction,
    get started() { return started; },
    snapshot: snapshot
  };
  function snapshot() {
    var explored = state.exploredCount || 0;
    return {
      version: SC.VERSION, seed: state.seed, day: state.day,
      stock: { food: Math.floor(state.stock.food), wood: Math.floor(state.stock.wood),
               stone: Math.floor(state.stock.stone),
               iron: Math.floor(state.stock.iron || 0),
               gold: Math.floor(state.stock.gold || 0) },
      population: SC.economy.population(state),
      housing: SC.economy.housingCap(state),
      king: {
        name: state.king.name, firstName: state.king.firstName,
        epithet: state.king.epithet, traits: state.king.traits.slice(),
        mood: state.king.mood, moodReason: state.king.moodReason,
        faith: Math.round(state.king.faith),
        goals: { grow: state.king.goals.grow, defend: state.king.goals.defend,
                 content: state.king.goals.content },
        decree: state.king.decree ? { id: state.king.decree.id,
          label: state.king.decree.label, why: state.king.decree.why } : null,
        decisions: state.king.decisions,
        decreeCounts: state.king.decreeCounts,
        shrineVisits: state.king.shrineVisits,
        nextDecisionIn: Math.max(0, +(state.king.nextDecisionAt - state.time).toFixed(1)),
        trust: state.prayer ? Math.round(state.prayer.trust) : null,
        axes: state.prayer ? state.prayer.axes : null,
        age: Math.floor(state.king.age || 0),
        health: Math.round(state.king.health || 100)
      },
      prayer: state.prayer ? {
        phase: state.prayer.phase,
        pending: state.prayer.current ? {
          kind: state.prayer.current.kind, title: state.prayer.current.title,
          text: state.prayer.current.text,
          options: state.prayer.current.options.map(function (o) {
            return { leaning: o.leaning, decree: o.decree, label: o.label,
                     align: o.align };
          })
        } : null,
        trust: Math.round(state.prayer.trust),
        axes: state.prayer.axes,
        prayers: state.prayer.prayers, resolved: state.prayer.resolved,
        historyLength: state.prayer.history.length,
        history: state.prayer.history.slice(-5),
        lastOutcome: state.prayer.lastOutcome
      } : null,
      peasants: state.peasants.map(function (p) {
        return { name: p.name, job: p.job,
                 task: p.task ? p.task.label : 'Idle: ' + p.idleReason,
                 carry: p.carry };
      }),
      // Stage 4 snapshot sections.
      people: state.peasants.map(function (p) {
        return {
          id: p.id, name: p.name, age: +p.age.toFixed(1), job: p.job,
          traits: (p.personTraits || []).slice(),
          homeId: p.homeId, partnerId: p.partnerId,
          childrenIds: (p.childrenIds || []).slice(),
          needs: { food: Math.round(p.needs.food),
                   shelter: Math.round(p.needs.shelter),
                   safety: Math.round(p.needs.safety) },
          happiness: Math.round(p.happiness), loyalty: Math.round(p.loyalty),
          health: Math.round(p.health), sick: !!p.sick, status: p.status,
          militia: !!p.militia,
          happinessReason: p.happinessReason,
          task: p.task ? p.task.label : 'Idle: ' + p.idleReason
        };
      }),
      village: state.village ? {
        pop: SC.economy.population(state), housing: SC.economy.housingCap(state),
        avgHappiness: Math.round(state.village.avgHappiness),
        avgLoyalty: Math.round(state.village.avgLoyalty),
        unrest: Math.round(state.village.unrest),
        unrestLevel: state.village.unrestLevel,
        safety: Math.round(state.village.safety),
        season: state.season
      } : null,
      events: state.events ? {
        active: state.events.active.map(function (e) {
          return { kind: e.kind, endsAtDay: e.endsAtDay };
        }),
        history: state.events.history.map(function (e) {
          return { kind: e.kind, day: e.day, text: e.text };
        })
      } : null,
      chronicle: (state.chronicle || []).map(function (r) {
        return { name: r.name, traits: r.traits.slice(), fromDay: r.fromDay,
                 toDay: r.toDay, end: r.end };
      }),
      buildings: state.buildings.map(function (b) {
        return { type: b.type, done: b.done,
                 progress: b.done ? 1 : +(b.progress / b.buildSeconds).toFixed(2) };
      }),
      // Stage 5 snapshot sections.
      rivals: SC.rivals ? SC.rivals.snapshotData(state).rivals : [],
      diplomacy: SC.rivals ? SC.rivals.snapshotData(state) : null,
      stats: state.stats, exploredTiles: explored,
      research: SC.research ? SC.research.snapshotData(state) : null,
      walls: SC.walls ? SC.walls.snapshotData(state) : null,
      buildings: (function () {
        var out = {};
        Object.keys(CFG.BUILDINGS).forEach(function (t) {
          out[t] = SC.buildings.count(state, 0, t, true);
        });
        return out;
      })(),
      saga: SC.ui.sagaData ? SC.ui.sagaData(state) : null,
      save: SC.save ? { autosave: SC.save.autosaveSummary(),
                        slots: SC.save.allSlotSummaries(),
                        storageOk: SC.save.storageAvailable() } : null,
      sound: SC.sound ? SC.sound.isEnabled() : false,
      logTail: state.log.slice(-5).map(function (e) { return e.msg; })
    };
  }
})();
