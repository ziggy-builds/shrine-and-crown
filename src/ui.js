/* SHRINE & CROWN — ui.js
   DOM panels: resources, king, people, event log, selection card, toast.
   Inspect-only: nothing here can order anyone to do anything. */
(function () {
  'use strict';
  var SC = window.SC = window.SC || {};
  function $(id) { return document.getElementById(id); }
  var lastPeopleSig = '', lastLogLen = -1, toastTimer = null;

  var DOT = { peasant1: '#c94f42', peasant2: '#4a7fc9', peasant3: '#4fae62', king: '#ffd34d' };

  function init(hooks) {
    document.querySelectorAll('.tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        ['king', 'people', 'log', 'help'].forEach(function (name) {
          $('panel-' + name).classList.toggle('hidden', name !== btn.dataset.tab);
        });
        $('sheet').classList.remove('collapsed');
        $('sheet-toggle').textContent = '▾';
      });
    });
    $('sheet-toggle').addEventListener('click', function () {
      var sheet = $('sheet');
      sheet.classList.toggle('collapsed');
      this.textContent = sheet.classList.contains('collapsed') ? '▴' : '▾';
    });
    $('btn-pause').addEventListener('click', function () { hooks.togglePause(); });
    document.querySelectorAll('.speed').forEach(function (btn) {
      btn.addEventListener('click', function () {
        hooks.setSpeed(parseFloat(btn.dataset.speed));
      });
    });
    $('btn-newworld').addEventListener('click', function () { hooks.newWorld(); });
    $('sel-close').addEventListener('click', function () { hooks.select(null); });
  }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 3400);
  }

  function setSpeedUI(speed, paused) {
    $('btn-pause').textContent = paused ? '▶' : '⏸';
    $('btn-pause').classList.toggle('active', paused);
    document.querySelectorAll('.speed').forEach(function (btn) {
      btn.classList.toggle('active', !paused && parseFloat(btn.dataset.speed) === speed);
    });
  }

  function taskLabel(p) {
    if (p.task && p.task.label) return p.task.label;
    return 'Idle — ' + (p.idleReason || 'resting');
  }

  function update(state, selected, hooks) {
    var s = state.stock;
    setRes('res-food', Math.floor(s.food), s.food < 30);
    setRes('res-wood', Math.floor(s.wood), s.wood < 25);
    setRes('res-stone', Math.floor(s.stone), s.stone < 15);
    setRes('res-pop', SC.economy.population(state) + '/' + SC.economy.housingCap(state), false);
    var clock = state.dayFrac < 0.22 ? '🌙 night' : state.dayFrac < 0.5 ? '☀️ morning'
              : state.dayFrac < 0.75 ? '☀️ afternoon' : '🌇 dusk';
    $('res-day').querySelector('b').textContent = 'Day ' + state.day + ' ' + clock;
    $('seed').textContent = state.seed;

    // King panel (Stage 1 placeholder — traits/prayer are Stages 2–3)
    var k = state.king;
    $('panel-king').innerHTML =
      '<p style="font-size:17px;margin-top:2px"><b style="color:#ffd34d">👑 ' +
      esc(k.name) + '</b> · mood: <b>' + esc(k.mood) + '</b></p>' +
      '<p>He runs the village himself — building, gathering and scouting are ' +
      'his people’s decisions, not yours. He has visited your shrine ' +
      k.shrineVisits + (k.shrineVisits === 1 ? ' time' : ' times') + '.</p>' +
      '<p class="dim">Stage 2 gives him random traits (pious, greedy, warlike…). ' +
      'Stage 3 lets him pray at the shrine and ask your advice. For now: watch.</p>';

    // People list (rebuild only when something visibly changed)
    var sig = state.peasants.map(function (p) {
      return p.name + '|' + p.job + '|' + taskLabel(p) + '|' +
        (p.carry ? p.carry.res + p.carry.amt : '');
    }).join(';');
    if (sig !== lastPeopleSig) {
      lastPeopleSig = sig;
      var html = '<p class="dim" style="margin-top:2px">Tap someone to follow and inspect them. You cannot give orders.</p>';
      state.peasants.forEach(function (p) {
        html += '<button class="person-row" data-id="' + p.id + '">' +
          '<span class="person-dot" style="background:' + DOT[p.sprite] + '"></span>' +
          '<span><span class="who">' + esc(p.name) + '</span> · ' + esc(p.job) +
          '<br><span class="what">' + esc(taskLabel(p)) +
          (p.carry ? ' · carrying ' + p.carry.amt + ' ' + p.carry.res : '') +
          '</span></span></button>';
      });
      var panel = $('panel-people');
      panel.innerHTML = html;
      panel.querySelectorAll('.person-row').forEach(function (row) {
        row.addEventListener('click', function () {
          hooks.select({ kind: 'person', id: parseInt(row.dataset.id, 10) }, true);
        });
      });
    }

    // Event log, newest first
    if (state.log.length !== lastLogLen || state.logDirty) {
      lastLogLen = state.log.length;
      state.logDirty = false;
      var lines = state.log.slice(-60).reverse().map(function (e) {
        return '<div class="log-line ' + e.kind + '"><span class="when">Day ' +
          e.day + '</span>' + esc(e.msg) + '</div>';
      }).join('');
      $('panel-log').innerHTML = lines || '<p class="dim">Nothing yet.</p>';
    }

    updateSelection(state, selected);
  }
  function setRes(id, val, low) {
    var el = $(id);
    el.querySelector('b').textContent = val;
    el.classList.toggle('low', !!low);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function updateSelection(state, selected) {
    var box = $('selection');
    if (!selected) { box.classList.add('hidden'); return; }
    var title = '', body = '';
    if (selected.kind === 'person') {
      var p = state.peasants.concat([state.king])
        .filter(function (q) { return q.id === selected.id; })[0];
      if (!p) { box.classList.add('hidden'); return; }
      title = (p.isKing ? '👑 ' : '') + p.name;
      body = p.isKing
        ? 'Mood: <b>' + esc(p.mood) + '</b><br>He wanders his village and ' +
          'sometimes stands at your shrine. Traits arrive in Stage 2; ' +
          'prayer and your advice in Stage 3.'
        : 'Job: <b>' + esc(p.job) + '</b><br>' + esc(taskLabel(p)) +
          (p.carry ? '<br>Carrying ' + p.carry.amt + ' ' + p.carry.res + ' to the town hall.' : '') +
          '<br><span class="dim">Inspect only — you cannot give orders.</span>';
    } else if (selected.kind === 'building') {
      var b = state.buildings.filter(function (q) { return q.id === selected.id; })[0];
      if (!b) { box.classList.add('hidden'); return; }
      title = b.name + (b.done ? '' : ' (under construction)');
      if (!b.done) {
        body = 'Progress: <b>' + Math.floor(100 * b.progress / b.buildSeconds) + '%</b>' +
          '<br>A builder is raising it plank by plank.';
      } else if (b.type === 'townhall') {
        body = 'The heart of the village. Gatherers haul food, wood and stone here.<br>' +
          'Stores: ' + Math.floor(state.stock.food) + ' food · ' +
          Math.floor(state.stock.wood) + ' wood · ' + Math.floor(state.stock.stone) + ' stone.';
      } else if (b.type === 'house') {
        body = 'Home sweet home. Housing: <b>' + SC.economy.population(state) +
          ' people / room for ' + SC.economy.housingCap(state) + '</b>.';
      } else if (b.type === 'shrine') {
        body = 'Your shrine. The king comes here to think.<br>' +
          '<span class="dim">In Stage 3 he will pray here — and you will answer.</span>';
      } else if (b.type === 'farm') {
        body = 'Crops grow on fertile land. A farmer harvests food here and ' +
          'hauls it to the town hall.';
      }
    }
    $('sel-title').textContent = title;
    $('sel-body').innerHTML = body;
    box.classList.remove('hidden');
  }

  SC.ui = { init: init, update: update, toast: toast, setSpeedUI: setSpeedUI };
})();
