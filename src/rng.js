/* SHRINE & CROWN — rng.js
   Seeded RNG (mulberry32) so every world is reproducible from its seed,
   plus the name pools. Pure logic: loads in browser and Node. */
(function () {
  'use strict';
  var root = (typeof window !== 'undefined' ? window : globalThis);
  var SC = root.SC = root.SC || {};

  function hashSeed(str) {
    var h = 2166136261 >>> 0;
    str = String(str);
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    var a = hashSeed(seed) || 1;
    function next() {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return {
      next: next,
      range: function (lo, hi) { return lo + next() * (hi - lo); },
      int: function (lo, hi) { return lo + Math.floor(next() * (hi - lo + 1)); },
      chance: function (p) { return next() < p; },
      pick: function (arr) { return arr[Math.floor(next() * arr.length)]; },
      // Stage 6: expose/restore the internal state for save/load so a
      // loaded world continues the exact same random stream.
      getState: function () { return a >>> 0; },
      setState: function (v) { a = (v >>> 0) | 0; if (!a) a = 1; },
      shuffle: function (arr) {
        for (var i = arr.length - 1; i > 0; i--) {
          var j = Math.floor(next() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        }
        return arr;
      }
    };
  }

  var FIRST = ['Mira','Tomas','Aldo','Berta','Cato','Dunstan','Elka','Fen','Greta','Hobb',
    'Isolde','Joren','Katrin','Leof','Marta','Nils','Odilia','Perrin','Quilla','Rurik',
    'Sanna','Torvald','Una','Viggo','Wren','Yorick','Zelda','Ambrose','Blythe','Cedric',
    'Dagmar','Emrys','Faye','Gideon','Hilda','Ivo','Junia','Kaspar','Lena','Magnus'];
  var KING_NAMES = ['Aldric','Baldwin','Corvin','Darian','Edmund','Fenwick','Garrick',
    'Hadrian','Ivo','Leofric','Magnus','Osric','Roland','Sigurd','Theron','Wulfric'];
  var EPITHETS = ['the Patient','the Young','the Stubborn','the Kind','the Watchful',
    'the Restless','the Quiet','the Bold','the Careful','the Hopeful'];

  SC.rng = { make: makeRng, hashSeed: hashSeed };
  SC.names = {
    kingFirst: KING_NAMES,
    peasant: function (rng, used) {
      var pool = FIRST.filter(function (n) { return used.indexOf(n) < 0; });
      return pool.length ? rng.pick(pool) : rng.pick(FIRST);
    },
    king: function (rng) { return 'King ' + rng.pick(KING_NAMES) + ' ' + rng.pick(EPITHETS); }
  };
})();
