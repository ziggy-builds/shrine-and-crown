/* SHRINE & CROWN — ui.js
   DOM panels: resources, king, people, event log, selection card, toast.
   Inspect-only: nothing here can order anyone to do anything. */
(function () {
  'use strict';
  var SC = window.SC = window.SC || {};
  function $(id) { return document.getElementById(id); }
  var lastPeopleSig = '', lastLogLen = -1, toastTimer = null, lastKingSig = '';
  var renderedPrayerId = null, outcomeTimer = null, uiHooks = null;

  var DOT = { peasant1: '#c94f42', peasant2: '#4a7fc9', peasant3: '#4fae62', king: '#ffd34d' };

  function init(hooks) {
    uiHooks = hooks;
    // Stage 3: advice buttons (delegated; card is rebuilt per prayer).
    $('prayer-card').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.advice-btn') : null;
      if (!btn || !uiHooks.answerPrayer) return;
      var choice = btn.dataset.choice;
      uiHooks.answerPrayer(choice === 'silent' ? 'silent' : parseInt(choice, 10));
    });
    $('outcome-close').addEventListener('click', hideOutcome);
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
    // Trait chips: tap to read what the trait does (phone-first).
    $('panel-king').addEventListener('click', function (e) {
      var chip = e.target.closest ? e.target.closest('.trait-chip') : null;
      if (!chip) return;
      var t = SC.king.TRAITS[chip.dataset.trait];
      if (!t) return;
      document.querySelectorAll('.trait-chip').forEach(function (c) {
        c.classList.toggle('sel', c === chip);
      });
      var desc = $('trait-desc');
      if (desc) desc.innerHTML = '<b>' + t.icon + ' ' + t.name + ':</b> ' + esc(t.desc);
    });
    $('sel-close').addEventListener('click', function () { hooks.select(null); });
  }

  function toast(msg, ms) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, ms || 3400);
  }
  function bar(label, val, color, display) {
    var v = Math.max(0, Math.min(100, Math.round(val)));
    return '<div class="bar-row"><span class="bar-label">' + label + '</span>' +
      '<span class="bar-track"><span class="bar-fill" style="display:block;width:' +
      v + '%;background:' + color + '"></span></span>' +
      '<span class="bar-val">' + (display !== undefined ? display : v) + '</span></div>';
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

  // Stage 3: the prayer card. Sim is paused by main.js while open.
  function updatePrayer(state) {
    var box = $('prayer'), p = state.prayer;
    if (!p || p.phase !== 'open' || !p.current) {
      box.classList.add('hidden'); renderedPrayerId = null; return;
    }
    if (renderedPrayerId === p.current.id + ':' + state.seed) {
      box.classList.remove('hidden'); return;
    }
    renderedPrayerId = p.current.id + ':' + state.seed;
    hideOutcome();
    var k = state.king, pr = p.current;
    var chips = k.traits.map(function (id) {
      var t = SC.king.TRAITS[id];
      return '<span class="trait-chip" style="display:inline-block">' +
        t.icon + ' ' + t.name + '</span>';
    }).join(' ');
    var buttons = pr.options.map(function (o) {
      return '<button class="advice-btn" data-choice="' + o.index + '">' +
        '<span class="lean">' + o.icon + ' ' + o.leaningLabel + '</span>' +
        esc(o.label) + '</button>';
    }).join('') +
      '<button class="advice-btn silent" data-choice="silent">' +
      '<span class="lean">🤫 Silence</span>Stay silent — let him decide alone.</button>';
    $('prayer-card').innerHTML =
      '<div class="prayer-kicker">🙏 The king prays · time holds its breath</div>' +
      '<div class="prayer-title">' + esc(pr.title) + '</div>' +
      '<div class="prayer-who">👑 ' + esc(k.name) + ' · Day ' + pr.day + '</div>' +
      '<div class="trait-chips" style="justify-content:center">' + chips + '</div>' +
      '<div class="prayer-text">“' + esc(pr.text) + '”</div>' +
      '<p class="prayer-ask">Faith in you ' + Math.round(k.faith) +
      ' · trust in your counsel ' + Math.round(p.trust) +
      ' — he may follow, partly follow, or ignore you.</p>' +
      buttons +
      '<div class="prayer-foot">Your counsel shapes him over time. ' +
      'Followed advice is judged after a day.</div>';
    box.classList.remove('hidden');
  }
  function showOutcome(outcome) {
    if (!outcome) return;
    $('outcome-title').textContent = outcome.title;
    $('outcome-body').textContent = outcome.text;
    $('prayer-outcome').classList.remove('hidden');
    clearTimeout(outcomeTimer);
    outcomeTimer = setTimeout(hideOutcome, 9000);
  }
  function hideOutcome() { $('prayer-outcome').classList.add('hidden'); }

  function update(state, selected, hooks) {
    updatePrayer(state);
    var s = state.stock;
    setRes('res-food', Math.floor(s.food), s.food < 30);
    setRes('res-wood', Math.floor(s.wood), s.wood < 25);
    setRes('res-stone', Math.floor(s.stone), s.stone < 15);
    setRes('res-pop', SC.economy.population(state) + '/' + SC.economy.housingCap(state), false);
    var clock = state.dayFrac < 0.22 ? '🌙 night' : state.dayFrac < 0.5 ? '☀️ morning'
              : state.dayFrac < 0.75 ? '☀️ afternoon' : '🌇 dusk';
    $('res-day').querySelector('b').textContent = 'Day ' + state.day + ' ' + clock;
    $('seed').textContent = state.seed;

    // Current decree, glanceable in the top bar.
    var k = state.king;
    $('decree').textContent = k.decree
      ? 'Decree: ' + k.decree.icon + ' ' + k.decree.label
      : 'The king takes stock of his village…';

    // King panel (Stage 2): traits, mood, faith, goal drives, decree.
    // Rebuilt only when something material changes, so a tapped trait
    // description is not wiped by the 4x/second UI refresh.
    var pr = state.prayer;
    var kingSig = [k.name, k.traits.join(','), k.mood, k.moodReason,
      Math.round(k.faith), k.goals.grow, k.goals.defend, k.goals.content,
      k.decree ? k.decree.id + k.decree.sinceTime : '-', k.shrineVisits,
      k.decisions, pr ? Math.round(pr.trust) : 0,
      pr ? SC.prayer.AXES.map(function (a) { return pr.axes[a]; }).join(',') : '',
      pr ? pr.history.length : 0].join('|');
    if (kingSig !== lastKingSig) {
      lastKingSig = kingSig;
      var chips = k.traits.map(function (id) {
        var t = SC.king.TRAITS[id];
        return '<button class="trait-chip" data-trait="' + id + '">' +
          t.icon + ' ' + t.name + '</button>';
      }).join('');
      $('panel-king').innerHTML =
        '<p class="king-head"><b>👑 ' + esc(k.name) + '</b> · ' + esc(k.mood) + '</p>' +
        '<div class="trait-chips">' + chips + '</div>' +
        '<p id="trait-desc" class="dim">Tap a trait to see how it bends his rule.</p>' +
        bar('🙏 Faith in you', k.faith, '#ffd34d') +
        (pr ? bar('🕊️ Trust in counsel', pr.trust, '#a8d8ff') : '') +
        bar('🌱 Grow', k.goals.grow, '#7ed957') +
        bar('🛡️ Defend', k.goals.defend, '#6db3f2') +
        bar('💛 Contentment', k.goals.content, '#ff9ecb') +
        '<p style="margin:5px 0 2px">' + esc(k.moodReason) + '</p>' +
        '<p style="margin-top:7px"><b>Current decree:</b> ' +
        (k.decree ? k.decree.icon + ' ' + esc(k.decree.label) +
          '<br><span class="dim">Why: ' + esc(k.decree.why) + '</span>'
          : 'none yet — he is taking stock.') + '</p>' +
        '<p class="dim">Ruling since Day ' + k.rulingSinceDay + ' · ' +
        k.decisions + ' decrees issued · shrine visits: ' + k.shrineVisits +
        ' · prayers: ' + (pr ? pr.resolved : 0) +
        ' · <span id="king-next"></span></p>' +
        (pr ? '<p style="margin:7px 0 2px"><b>Your influence on him</b> ' +
          '<span class="dim">(sustained counsel reshapes his traits)</span></p>' +
          SC.prayer.AXES.map(function (a) {
            return bar(SC.prayer.AXIS_LABEL[a],
              pr.axes[a] / 48 * 100, '#c9a8ff', pr.axes[a]);
          }).join('') +
          (pr.history.length
            ? '<p style="margin:7px 0 2px"><b>Counsel history</b></p>' +
              pr.history.slice(-4).reverse().map(function (h) {
                return '<div class="counsel-line">Day ' + h.day + ' · ' +
                  esc(h.title) + ' → ' + esc(h.advice) + ' <b>(' +
                  h.result + ')</b></div>';
              }).join('')
            : '<p class="dim">No counsel given yet — he will pray soon.</p>')
          : '') +
        '<p class="dim">Research, trade and war do not exist yet.</p>';
    }
    var nextEl = $('king-next');
    if (nextEl) {
      var secs = Math.max(0, k.nextDecisionAt - state.time);
      nextEl.textContent = 'next decision in ~' + Math.ceil(secs) + 's';
    }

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
        ? p.traits.map(function (id) {
            return SC.king.TRAITS[id].icon + ' ' + SC.king.TRAITS[id].name;
          }).join(' · ') +
          '<br>Mood: <b>' + esc(p.mood) + '</b> — ' + esc(p.moodReason) +
          '<br>' + esc(p.job) + (p.decree
            ? '<br>Decree: <b>' + p.decree.icon + ' ' + esc(p.decree.label) + '</b>'
            : '') +
          '<br><span class="dim">Faith in you: ' + Math.round(p.faith) +
          (state.prayer ? ' · trust in your counsel: ' +
            Math.round(state.prayer.trust) : '') + '.</span>'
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
        body = 'Your shrine. When the king kneels here in prayer, ' +
          'you may answer him — or stay silent.';
      } else if (b.type === 'watchtower') {
        body = 'A watchtower, raised by royal decree. Its watch pushes ' +
          'back the fog further than any other building.';
      } else if (b.type === 'farm') {
        body = 'Crops grow on fertile land. A farmer harvests food here and ' +
          'hauls it to the town hall.';
      }
    }
    $('sel-title').textContent = title;
    $('sel-body').innerHTML = body;
    box.classList.remove('hidden');
  }

  SC.ui = { init: init, update: update, toast: toast, setSpeedUI: setSpeedUI,
            showOutcome: showOutcome, hideOutcome: hideOutcome };
})();
