/* SHRINE & CROWN — sound.js  (Stage 6 polish)
   Tiny WebAudio synth, zero assets: prayer chime, decree tick, event
   sting, battle thud, birth/death/research soft tones. OFF by default;
   the 🔊 toggle (persisted in settings) turns it on, and the
   AudioContext is only created inside that user gesture, so autoplay
   policies never produce errors. Pure modules call SC.sound.play(...)
   guarded — under Node this module is inert. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};

  var enabled = false;
  var ctx = null;
  var lastPlay = {};

  function ensureCtx() {
    if (ctx) {
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      return ctx;
    }
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { ctx = null; }
    return ctx;
  }
  function tone(freq, dur, type, gain, when, slideTo) {
    var ac = ensureCtx();
    if (!ac) return;
    var t0 = ac.currentTime + (when || 0);
    var osc = ac.createOscillator();
    var g = ac.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain || 0.08, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(ac.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
  var SOUNDS = {
    prayer: function () { tone(880, 0.5, 'sine', 0.07); tone(1318, 0.7, 'sine', 0.05, 0.12); },
    decree: function () { tone(520, 0.09, 'triangle', 0.035); },
    event: function () { tone(392, 0.28, 'triangle', 0.07); tone(311, 0.4, 'triangle', 0.07, 0.14); },
    battle: function () { tone(90, 0.45, 'sine', 0.16, 0, 48); tone(65, 0.5, 'triangle', 0.1, 0.08, 42); },
    birth: function () { tone(659, 0.3, 'sine', 0.06); tone(988, 0.45, 'sine', 0.05, 0.13); },
    death: function () { tone(330, 0.7, 'sine', 0.055, 0, 247); },
    research: function () { tone(784, 0.25, 'triangle', 0.06); tone(1046, 0.4, 'triangle', 0.06, 0.11); }
  };
  function play(name) {
    if (!enabled || !SOUNDS[name]) return false;
    var now = Date.now();
    if (lastPlay[name] && now - lastPlay[name] < 350) return false;
    lastPlay[name] = now;
    try { SOUNDS[name](); return true; } catch (e) { return false; }
  }
  function setEnabled(on, persist) {
    enabled = !!on;
    if (enabled) ensureCtx(); // inside the toggle's user gesture
    if (persist !== false && SC.save) {
      var s = SC.save.loadSettings();
      s.sound = enabled;
      SC.save.saveSettings(s);
    }
    return enabled;
  }
  function initFromSettings() {
    var s = SC.save ? SC.save.loadSettings() : {};
    enabled = !!s.sound;
    return enabled;
  }
  SC.sound = {
    play: play, setEnabled: setEnabled, initFromSettings: initFromSettings,
    isEnabled: function () { return enabled; },
    SOUNDS: Object.keys(SOUNDS)
  };
})();
