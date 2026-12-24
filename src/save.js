/* SHRINE & CROWN — save.js  (Stage 6: saving & loading)
   Full-state serialization with a versioned schema. Everything in the
   sim state is plain data with id-based links (family, builders,
   homes), so a deep clone with typed arrays base64-packed round-trips
   the whole world: map + resource amounts, fog, buildings, people,
   king, stock, rivals, relations, wars/parties, events, prayer
   history + pending judgements, chronicle, log, research, RNG state,
   sim time/season and camera.
   Mid-prayer saves restore the open prayer card EXACTLY (the card is
   plain data); the sim stays paused until Cat answers.
   Storage: localStorage autosave + 3 manual slots when it persists,
   plus export/import .json as the guaranteed path (some Android file
   viewers do not persist localStorage). Failures never crash: every
   storage call returns {ok, error} and the UI shows a status line.
   Pure logic + optional localStorage: loads in browser and Node. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};

  var SAVE_VERSION = 1;
  var PREFIX = 'shrine-and-crown:';
  var KEYS = { autosave: PREFIX + 'autosave', settings: PREFIX + 'settings',
               slot: function (n) { return PREFIX + 'slot' + n; } };

  // ---------- base64 for typed arrays ----------
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function bytesToB64(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0;
      var c = i + 2 < bytes.length ? bytes[i + 2] : 0;
      out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)] +
        (i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=') +
        (i + 2 < bytes.length ? B64[c & 63] : '=');
    }
    return out;
  }
  function b64ToBytes(str) {
    var rev = {};
    for (var i = 0; i < B64.length; i++) rev[B64[i]] = i;
    var clean = String(str).replace(/[^A-Za-z0-9+/=]/g, '');
    var bytes = [];
    for (var j = 0; j < clean.length; j += 4) {
      var a = rev[clean[j]], b = rev[clean[j + 1]];
      var c = clean[j + 2] === '=' ? 0 : rev[clean[j + 2]];
      var d = clean[j + 3] === '=' ? 0 : rev[clean[j + 3]];
      bytes.push((a << 2) | (b >> 4));
      if (clean[j + 2] !== '=') bytes.push(((b & 15) << 4) | (c >> 2));
      if (clean[j + 3] !== '=') bytes.push(((c & 3) << 6) | d);
    }
    return new Uint8Array(bytes);
  }
  // PackBits RLE (v1.3): map grids on the 288x288 world are mostly
  // long runs (unexplored fog, empty nodes, grass) — this keeps a
  // full save near the old 96x96 size instead of 9x bigger.
  function rleEncode(bytes) {
    var out = [], i = 0, n = bytes.length;
    while (i < n) {
      var run = 1;
      while (i + run < n && bytes[i + run] === bytes[i] && run < 128) run++;
      if (run >= 3) {
        out.push(257 - run, bytes[i]); i += run;
      } else {
        var start = i; i += run;
        while (i < n && i - start < 128) {
          var r2 = 1;
          while (i + r2 < n && bytes[i + r2] === bytes[i] && r2 < 3) r2++;
          if (r2 >= 3) break;
          i += r2;
        }
        out.push(i - start - 1);
        for (var k = start; k < i; k++) out.push(bytes[k]);
      }
    }
    return new Uint8Array(out);
  }
  function rleDecode(bytes, len) {
    var out = new Uint8Array(len), o = 0, i = 0;
    while (i < bytes.length && o < len) {
      var head = bytes[i++];
      if (head < 128) {
        var count = head + 1;
        for (var k = 0; k < count && o < len; k++) out[o++] = bytes[i++];
      } else if (head > 128) {
        var rep = 257 - head, v = bytes[i++];
        for (var k2 = 0; k2 < rep && o < len; k2++) out[o++] = v;
      }
    }
    return out;
  }
  function encodeTyped(arr) {
    if (arr instanceof Uint8Array) {
      if (arr.length > 4096)
        return { __ta: 'u8rle', len: arr.length,
                 b64: bytesToB64(rleEncode(arr)) };
      return { __ta: 'u8', b64: bytesToB64(arr) };
    }
    if (arr instanceof Float32Array)
      return { __ta: 'f32',
               b64: bytesToB64(new Uint8Array(arr.buffer, arr.byteOffset,
                                              arr.byteLength)) };
    if (arr instanceof Int32Array)
      return { __ta: 'i32',
               b64: bytesToB64(new Uint8Array(arr.buffer, arr.byteOffset,
                                              arr.byteLength)) };
    return null;
  }
  function decodeTyped(obj) {
    var bytes = b64ToBytes(obj.b64 || '');
    if (obj.__ta === 'u8') return bytes;
    if (obj.__ta === 'u8rle') return rleDecode(bytes, obj.len || 0);
    if (obj.__ta === 'f32qrle') {
      var raw = rleDecode(bytes, obj.len || 0);
      var outq = new Float32Array(raw.length), sc = obj.scale || 1;
      for (var qi = 0; qi < raw.length; qi++) outq[qi] = raw[qi] / sc;
      return outq;
    }
    var buf = new ArrayBuffer(bytes.length);
    new Uint8Array(buf).set(bytes);
    if (obj.__ta === 'f32') return new Float32Array(buf);
    if (obj.__ta === 'f32q') {
      var out = new Float32Array(bytes.length);
      var scale = obj.scale || 1;
      for (var i = 0; i < bytes.length; i++) out[i] = bytes[i] / scale;
      return out;
    }
    if (obj.__ta === 'i32') return new Int32Array(buf);
    return bytes;
  }

  // Deep-clone plain data; functions/undefined are dropped, typed
  // arrays packed. Throws on a true cycle (there should be none).
  function cloneData(value, seen) {
    if (value === null || value === undefined) return value;
    var t = typeof value;
    if (t === 'number' || t === 'string' || t === 'boolean') return value;
    if (t === 'function') return undefined;
    var enc = encodeTyped(value);
    if (enc) return enc;
    seen = seen || [];
    if (seen.indexOf(value) >= 0) throw new Error('circular state');
    seen.push(value);
    var out, i;
    if (Array.isArray(value)) {
      out = [];
      for (i = 0; i < value.length; i++) out.push(cloneData(value[i], seen));
    } else {
      out = {};
      Object.keys(value).forEach(function (k) {
        var v = cloneData(value[k], seen);
        if (v !== undefined) out[k] = v;
      });
    }
    seen.pop();
    return out;
  }
  function reviveData(value) {
    if (value === null || typeof value !== 'object') return value;
    if (value.__ta) return decodeTyped(value);
    if (Array.isArray(value)) return value.map(reviveData);
    var out = {};
    Object.keys(value).forEach(function (k) { out[k] = reviveData(value[k]); });
    return out;
  }

  function summaryOf(state, savedAt) {
    return {
      seed: state.seed, day: state.day,
      king: state.king ? state.king.name : '?',
      pop: SC.economy ? SC.economy.population(state)
                      : (state.peasants ? state.peasants.length + 1 : 0),
      savedAt: savedAt || null
    };
  }

  // Serialize the whole world. opts: {camera:{x,y,zoom}, savedAt}
  function serialize(state, opts) {
    opts = opts || {};
    var savedAt = opts.savedAt || new Date().toISOString();
    // Clone everything except derived/transient fields.
    var raw = {};
    Object.keys(state).forEach(function (k) {
      if (k === 'rng' || k === 'blocked' || k === 'visible' ||
          k.charAt(0) === '_') return; // transient caches
      raw[k] = state[k];
    });
    var data = cloneData(raw);
    // Quantize two big float grids to bytes (node amounts are whole
    // units; wear is 0..1) — saves ~65 KB per save.
    if (data.map && state.map.nodeAmt) {
      var na = new Uint8Array(state.map.nodeAmt.length);
      for (var i = 0; i < na.length; i++)
        na[i] = Math.max(0, Math.min(255, Math.round(state.map.nodeAmt[i])));
      data.map.nodeAmt = { __ta: 'f32qrle', scale: 1, len: na.length,
                           b64: bytesToB64(rleEncode(na)) };
    }
    if (state.wear) {
      var wr = new Uint8Array(state.wear.length);
      for (var j = 0; j < wr.length; j++)
        wr[j] = Math.max(0, Math.min(255, Math.round(state.wear[j] * 255)));
      data.wear = { __ta: 'f32qrle', scale: 255, len: wr.length,
                    b64: bytesToB64(rleEncode(wr)) };
    }
    if (data.prayer) delete data.prayer.autoPray; // function hook
    // variant is render-only scatter noise (incompressible random
    // bytes): omit it, regenerate deterministically on load.
    if (data.map) delete data.map.variant;
    if (data.log && data.log.length > 160)
      data.log = data.log.slice(-160);
    return {
      saveVersion: SAVE_VERSION,
      gameVersion: SC.VERSION,
      savedAt: savedAt,
      seed: state.seed,
      day: state.day,
      summary: summaryOf(state, savedAt),
      rngState: state.rng && state.rng.getState ? state.rng.getState() : null,
      camera: opts.camera ? { x: opts.camera.x, y: opts.camera.y,
                              zoom: opts.camera.zoom } : null,
      state: data
    };
  }
  function serializeToString(state, opts) {
    return JSON.stringify(serialize(state, opts));
  }

  function validate(obj) {
    if (!obj || typeof obj !== 'object')
      return 'That file is not a Shrine & Crown save.';
    if (obj.saveVersion === undefined)
      return 'That file is not a Shrine & Crown save (no save version).';
    if (obj.saveVersion !== SAVE_VERSION)
      return 'Save version ' + obj.saveVersion + ' is not supported by ' +
        'this version of the game (expects ' + SAVE_VERSION + ').';
    var s = obj.state;
    if (!s || typeof s !== 'object' || !s.map || !s.king ||
        !Array.isArray(s.peasants) || !Array.isArray(s.buildings) ||
        !s.stock || typeof s.time !== 'number')
      return 'That save is damaged — core world data is missing.';
    if (!s.map.terrain || !s.map.node || !s.map.nodeAmt)
      return 'That save is damaged — the map is missing.';
    return null;
  }

  // Rebuild a live state from a parsed save object.
  // Returns {state, camera, summary} or throws Error(friendly message).
  function deserialize(obj) {
    var err = validate(obj);
    if (err) throw new Error(err);
    var state = reviveData(obj.state);
    // RNG: same stream position as the save moment.
    state.rng = SC.rng.make('game:' + state.seed);
    if (obj.rngState !== null && obj.rngState !== undefined &&
        state.rng.setState) state.rng.setState(obj.rngState);
    // Derived grids.
    var n = state.map.w * state.map.h;
    state.visible = new Uint8Array(n);
    if (!state.explored || state.explored.length !== n)
      state.explored = new Uint8Array(n);
    if (!state.wear || state.wear.length !== n)
      state.wear = new Float32Array(n);
    if (!state.map.variant || state.map.variant.length !== n) {
      state.map.variant = new Uint8Array(n);
      for (var vi = 0; vi < n; vi++)
        state.map.variant[vi] =
          (((vi % state.map.w) * 73856093) ^
           (((vi / state.map.w) | 0) * 19349663)) >>> 0 & 255;
    }
    // exploredCount is derived; recount once (old saves lack it).
    state.exploredCount = 0;
    for (var ei = 0; ei < n; ei++) state.exploredCount += state.explored[ei];
    // v1.4: old saves have no walls — default to none, then block.
    if (SC.walls) SC.walls.ensure(state);
    // v1.6: relink siegeGate to the live segment object (clone
    // duplicated the shared reference; hp in the copy went stale).
    if (state.walls) Object.keys(state.walls).forEach(function (wk) {
      var wv = state.walls[wk];
      if (wv && wv.siegeGate && wv.segments) {
        var sg = wv.siegeGate;
        wv.siegeGate = wv.segments.filter(function (x) {
          return x.x === sg.x && x.y === sg.y;
        })[0] || null;
      }
    });
    if (SC.living) SC.living.ensure(state);
    if (SC.economy) SC.economy.rebuildBlocked(state);
    // Older/partial saves: fill any missing subsystem state.
    if (SC.research) { SC.research.ensure(state); }
    if (!state.prayer && SC.prayer) SC.prayer.initState(state);
    if (state.prayer && state.prayer.autoPray === undefined)
      state.prayer.autoPray = null;
    if (!state.events && SC.events) SC.events.initState(state);
    if (!state.diplomacy) {
      state.diplomacy = { relations: [], alliances: [], wars: {},
        parties: [], log: [], lastAction: '', threatLevel: 0,
        pendingPrayers: [], pairCooldown: {}, playerDecisionT: 1.6,
        checkT: 0.5, partySeq: 0,
        counts: { trades: 0, gifts: 0, alliances: 0, betrayals: 0,
                  raids: 0, wars: 0, battles: 0, peaces: 0, tributes: 0 } };
    }
    if (!state.rivals) state.rivals = [];
    if (!state.rivalBuildings) state.rivalBuildings = [];
    if (!state.graves) state.graves = [];
    if (!state.chronicle) state.chronicle = [];
    if (!state.discovered) state.discovered = {};
    state.logDirty = true;
    state._fastForward = false;
    if (SC.events && SC.events.refreshMods) SC.events.refreshMods(state);
    if (SC.ai && SC.ai.updateFog) SC.ai.updateFog(state, true);
    return { state: state, camera: obj.camera || null,
             summary: obj.summary || summaryOf(state, obj.savedAt) };
  }
  function parseSaveString(text) {
    var obj;
    try { obj = JSON.parse(text); }
    catch (e) {
      throw new Error('That file could not be read as a save ' +
        '(it is not valid JSON).');
    }
    return deserialize(obj);
  }
  function peekSummary(text) {
    try {
      var obj = JSON.parse(text);
      if (validate(obj)) return null;
      return obj.summary || { seed: obj.seed, day: obj.day,
                              king: '?', pop: 0, savedAt: obj.savedAt };
    } catch (e) { return null; }
  }

  // ---------- storage (localStorage when it works) ----------
  var memoryStore = {}; // fallback so the panel still functions
  function storage() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        var probe = PREFIX + 'probe';
        localStorage.setItem(probe, '1');
        localStorage.removeItem(probe);
        return localStorage;
      }
    } catch (e) { /* private mode / file:// quirks */ }
    return null;
  }
  function storeSet(key, value) {
    var ls = storage();
    if (!ls) {
      memoryStore[key] = value;
      return { ok: false, memoryOnly: true,
               error: 'This viewer does not persist local storage — ' +
                 'the save is held for this session only. ' +
                 'Export a .json file to keep it.' };
    }
    try { ls.setItem(key, value); return { ok: true }; }
    catch (e) {
      memoryStore[key] = value;
      return { ok: false, memoryOnly: true,
               error: 'Storage is full or blocked (' +
                 (e && e.name ? e.name : 'error') +
                 ') — held for this session only. Export a .json to keep it.' };
    }
  }
  function storeGet(key) {
    var ls = storage();
    if (ls) {
      try {
        var v = ls.getItem(key);
        if (v !== null && v !== undefined) return v;
      } catch (e) { /* fall through */ }
    }
    return memoryStore[key] !== undefined ? memoryStore[key] : null;
  }
  function storeRemove(key) {
    delete memoryStore[key];
    var ls = storage();
    if (ls) { try { ls.removeItem(key); } catch (e) {} }
    return { ok: true };
  }
  function storageAvailable() { return !!storage(); }

  function saveAutosave(state, camera) {
    var text = serializeToString(state, { camera: camera });
    var res = storeSet(KEYS.autosave, text);
    res.bytes = text.length;
    res.summary = peekSummary(text);
    return res;
  }
  function loadAutosave() {
    var text = storeGet(KEYS.autosave);
    if (!text) return null;
    return parseSaveString(text);
  }
  function autosaveSummary() {
    var text = storeGet(KEYS.autosave);
    return text ? peekSummary(text) : null;
  }
  function saveSlot(n, state, camera) {
    var text = serializeToString(state, { camera: camera });
    var res = storeSet(KEYS.slot(n), text);
    res.bytes = text.length;
    res.summary = peekSummary(text);
    return res;
  }
  function loadSlot(n) {
    var text = storeGet(KEYS.slot(n));
    if (!text) return null;
    return parseSaveString(text);
  }
  function deleteSlot(n) { return storeRemove(KEYS.slot(n)); }
  function slotSummary(n) {
    var text = storeGet(KEYS.slot(n));
    return text ? peekSummary(text) : null;
  }
  function allSlotSummaries() {
    return [slotSummary(1), slotSummary(2), slotSummary(3)];
  }
  function loadSettings() {
    try {
      var text = storeGet(KEYS.settings);
      return text ? JSON.parse(text) : {};
    } catch (e) { return {}; }
  }
  function saveSettings(settings) {
    return storeSet(KEYS.settings, JSON.stringify(settings || {}));
  }
  function exportFilename(state) {
    return 'shrine-and-crown-seed' + state.seed + '-day' + state.day + '.json';
  }

  SC.save = {
    SAVE_VERSION: SAVE_VERSION, KEYS: KEYS,
    serialize: serialize, serializeToString: serializeToString,
    deserialize: deserialize, parseSaveString: parseSaveString,
    validate: validate, peekSummary: peekSummary, summaryOf: summaryOf,
    saveAutosave: saveAutosave, loadAutosave: loadAutosave,
    autosaveSummary: autosaveSummary,
    saveSlot: saveSlot, loadSlot: loadSlot, deleteSlot: deleteSlot,
    slotSummary: slotSummary, allSlotSummaries: allSlotSummaries,
    loadSettings: loadSettings, saveSettings: saveSettings,
    storageAvailable: storageAvailable, exportFilename: exportFilename,
    _storeSet: storeSet, _storeGet: storeGet, _storeRemove: storeRemove
  };
})();
