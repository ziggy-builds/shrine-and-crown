/* SHRINE & CROWN — ui.js
   DOM panels: resources, king, people, event log, selection card, toast.
   Inspect-only: nothing here can order anyone to do anything. */
(function () {
  'use strict';
  var SC = window.SC = window.SC || {};
  function $(id) { return document.getElementById(id); }
  var lastPeopleSig = '', lastLogLen = -1, toastTimer = null, lastKingSig = '';
  var lastRivalsSig = '';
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
        ['king', 'people', 'rivals', 'log', 'help'].forEach(function (name) {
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
    setRes('res-iron', Math.floor(s.iron || 0), false);
    setRes('res-gold', Math.floor(s.gold || 0), false);
    setRes('res-pop', SC.economy.population(state) + '/' + SC.economy.housingCap(state), false);
    var clock = state.dayFrac < 0.22 ? '🌙 night' : state.dayFrac < 0.5 ? '☀️ morning'
              : state.dayFrac < 0.75 ? '☀️ afternoon' : '🌇 dusk';
    var seasonIcon = { Spring: '🌱', Summer: '☀️', Autumn: '🍂', Winter: '❄️' }[state.season] || '';
    $('res-day').querySelector('b').textContent =
      'Day ' + state.day + ' ' + seasonIcon + ' ' + (state.season || '') + ' ' + clock;
    // Stage 4: village happiness + unrest, glanceable.
    var vil = state.village;
    if (vil) {
      setRes('res-happy', Math.round(vil.avgHappiness), vil.avgHappiness < 42);
      setRes('res-unrest', Math.round(vil.unrest), false);
      var un = $('res-unrest');
      un.classList.toggle('hot', vil.unrest >= 65);
      un.classList.toggle('warm', vil.unrest >= 35 && vil.unrest < 65);
    }
    // Event / warning banner (distinct from the decree chip + toast).
    var bannerEl = $('event-banner');
    if (state.banner && state.time <= state.banner.until) {
      bannerEl.textContent = state.banner.text;
      bannerEl.className = state.banner.kind || 'event';
    } else {
      bannerEl.className = 'hidden';
    }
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
      pr ? pr.history.length : 0,
      vil ? Math.round(vil.unrest) + ',' + Math.round(vil.avgHappiness) +
            ',' + Math.round(vil.avgLoyalty) : '',
      state.chronicle ? state.chronicle.length : 0,
      Math.floor(k.age || 0),
      SC.rivals ? SC.rivals.militiaOf(state, 0) + ',' +
                  SC.rivals.strengthOf(state, 0) : ''].join('|');
    if (kingSig !== lastKingSig) {
      lastKingSig = kingSig;
      var chips = k.traits.map(function (id) {
        var t = SC.king.TRAITS[id];
        return '<button class="trait-chip" data-trait="' + id + '">' +
          t.icon + ' ' + t.name + '</button>';
      }).join('');
      $('panel-king').innerHTML =
        '<p class="king-head"><b>👑 ' + esc(k.name) + '</b> · ' + esc(k.mood) +
        ' <span class="dim">age ' + Math.floor(k.age || 0) + '</span></p>' +
        '<div class="trait-chips">' + chips + '</div>' +
        '<p id="trait-desc" class="dim">Tap a trait to see how it bends his rule.</p>' +
        bar('🙏 Faith in you', k.faith, '#ffd34d') +
        (pr ? bar('🕊️ Trust in counsel', pr.trust, '#a8d8ff') : '') +
        bar('🌱 Grow', k.goals.grow, '#7ed957') +
        bar('🛡️ Defend', k.goals.defend, '#6db3f2') +
        bar('💛 Contentment', k.goals.content, '#ff9ecb') +
        (vil ? bar('😊 Village happiness', vil.avgHappiness, '#ffd34d') +
               bar('🛡️ Village loyalty', vil.avgLoyalty, '#8ad8a8') +
               bar('✊ Unrest', vil.unrest,
                   vil.unrest >= 65 ? '#ff6b5c' : vil.unrest >= 35 ? '#ffb35c' : '#a8c8ff') +
               '<p class="dim" style="margin:1px 0 4px">' +
               (vil.unrest >= 82 ? '✊ ULTIMATUM — the crown is at stake!'
                : vil.unrest >= 65 ? '🤫 Whispers of plotting…'
                : vil.unrest >= 45 ? '💬 Open complaints against the king.'
                : vil.unrest >= 25 ? '💬 Grumbling spreads.'
                : 'The village is calm.') + '</p>' : '') +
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
        (state.chronicle && state.chronicle.length
          ? '<p style="margin:7px 0 2px"><b>Chronicle of reigns</b></p>' +
            state.chronicle.slice().reverse().map(function (r) {
              return '<div class="chronicle-line">👑 ' + esc(r.name) +
                ' <span class="dim">(' + esc(r.traits.join(', ')) + ')</span>' +
                '<br>Day ' + r.fromDay + (r.toDay ? '–' + r.toDay : '–now') +
                ' · ' + esc(r.end) + '</div>';
            }).join('')
          : '') +
        (SC.rivals ? '<p>⚔️ Militia <b>' + SC.rivals.militiaOf(state, 0) +
          '</b> · village strength <b>' + SC.rivals.strengthOf(state, 0) +
          '</b> · ⛏️ iron ' + Math.floor(state.stock.iron || 0) +
          ' · 🪙 gold ' + Math.floor(state.stock.gold || 0) +
          '<br><span class="dim">Neighbours, trade and war live in the ' +
          '🏳️ Rivals tab. You cannot influence them — only your king ' +
          'hears you.</span></p>' : '');
    }
    var nextEl = $('king-next');
    if (nextEl) {
      var secs = Math.max(0, k.nextDecisionAt - state.time);
      nextEl.textContent = 'next decision in ~' + Math.ceil(secs) + 's';
    }

    // People list (Stage 4: age, traits, happiness/loyalty bars, status)
    var sig = state.peasants.map(function (p) {
      return [p.id, p.name, Math.floor(p.age), p.job, taskLabel(p),
              Math.round(p.happiness / 4), Math.round(p.loyalty / 4),
              p.status, p.sick ? 1 : 0, p.partnerId || 0, p.militia ? 1 : 0,
              p.carry ? p.carry.res + p.carry.amt : ''].join('|');
    }).join(';') + '#' + (vil ? Math.round(vil.unrest) : 0);
    if (sig !== lastPeopleSig) {
      lastPeopleSig = sig;
      var html = '<p class="dim" style="margin-top:2px">Tap someone to follow ' +
        'and inspect them. You cannot give orders.' +
        (vil ? ' Village happiness <b>' + Math.round(vil.avgHappiness) +
               '</b> · loyalty <b>' + Math.round(vil.avgLoyalty) +
               '</b> · unrest <b>' + Math.round(vil.unrest) + '</b>.' : '') +
        '</p>';
      var sorted = state.peasants.slice().sort(function (a, b) {
        return (b.age - a.age);
      });
      sorted.forEach(function (p) {
        var icons = (p.militia ? '⚔️' : '') + (p.sick ? '🤒' : '') +
          (p.status === 'complaining' ? '💬' : '') +
          (p.status === 'refusing' || p.status === 'marching' ? '✊' : '') +
          (p.status === 'plotting' ? '🤫' : '') +
          (p.partnerId ? '❤️' : '') +
          (p.leaving ? '🧳' : '');
        var traitIcons = (p.personTraits || []).map(function (id) {
          return SC.people.PERSON_TRAITS[id].icon;
        }).join('');
        html += '<button class="person-row" data-id="' + p.id + '">' +
          '<span class="person-dot" style="background:' + DOT[p.sprite] + '"></span>' +
          '<span><span class="who">' + esc(p.name) + '</span> · age ' +
          Math.floor(p.age) + ' · ' + esc(p.job) +
          ' <span class="status-icons">' + traitIcons + icons + '</span>' +
          '<br><span class="what">' + esc(taskLabel(p)) +
          (p.carry ? ' · carrying ' + p.carry.amt + ' ' + p.carry.res : '') +
          ' — ' + esc(p.happinessReason || '') + '</span>' +
          '<span class="mini-bars">' +
          miniBar('😊', p.happiness, '#ffd34d') +
          miniBar('🛡️', p.loyalty, '#8ad8a8') +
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

    // Rivals panel (Stage 5): neighbours, relations, strength.
    if (SC.rivals && state.rivals) {
      var rsig = state.rivals.map(function (r) {
        return [r.discovered ? 1 : 0, Math.round(r.pop),
                SC.rivals.strengthOf(state, r.index),
                Math.round(SC.rivals.relation(state, 0, r.index)),
                SC.rivals.relationState(state, 0, r.index),
                r.lastAction, r.ruler.name].join('|');
      }).join(';') + '#' + state.diplomacy.parties.length + '#' +
        Object.keys(state.diplomacy.wars).length + '#' +
        state.diplomacy.log.length;
      if (rsig !== lastRivalsSig) {
        lastRivalsSig = rsig;
        var rhtml = '<p class="dim" style="margin-top:2px">Three ' +
          'neighbouring villages share this world. <b>You cannot ' +
          'influence them. Only your king hears you.</b> Inspect only — ' +
          'diplomacy is your king\'s to make, swayed by your counsel ' +
          'when he prays.</p>' +
          '<p>⚔️ Your strength <b>' + SC.rivals.strengthOf(state, 0) +
          '</b> (' + SC.rivals.militiaOf(state, 0) + ' militia) · ' +
          '⛏️ iron ' + Math.floor(state.stock.iron || 0) +
          ' · 🪙 gold ' + Math.floor(state.stock.gold || 0) + '</p>';
        state.rivals.forEach(function (r) {
          if (!r.discovered) {
            rhtml += '<div class="rival-card unknown">' +
              '<div class="rival-head"><span class="banner-dot" ' +
              'style="background:#5a6472"></span><b>Unknown village</b></div>' +
              '<p class="dim">Smoke rises to the ' +
              SC.rivals.directionHint(state, r.index) +
              '. Send scouts — or wait for their caravan.</p></div>';
            return;
          }
          var rel = Math.round(SC.rivals.relation(state, 0, r.index));
          var rstate = SC.rivals.relationState(state, 0, r.index);
          var stateIcon = rstate === 'War' ? '⚔️' : rstate === 'Allied' ? '🤝'
            : rstate === 'Trade partners' ? '🐴'
            : rstate === 'Hostile' ? '😠' : '😐';
          var traits = r.ruler.traits.map(function (id) {
            var t = SC.king.TRAITS[id];
            return t.icon + ' ' + t.name;
          }).join(' · ');
          rhtml += '<div class="rival-card">' +
            '<div class="rival-head"><span class="banner-dot" style="background:' +
            r.color + '"></span><b>' + esc(r.name) + '</b> ' +
            '<span class="dim">(' + esc(r.colorName) + ' banners · ' +
            SC.rivals.distance(state, 0, r.index).toFixed(0) +
            ' tiles ' + SC.rivals.directionHint(state, r.index) + ')</span>' +
            '<span class="rel-state">' + stateIcon + ' ' + rstate + '</span></div>' +
            '<p style="margin:3px 0">👑 ' + esc(r.ruler.name) + '<br>' +
            '<span class="dim">' + traits + '</span></p>' +
            bar('Relations', (rel + 100) / 2,
                rel >= 28 ? '#7ed957' : rel <= -35 ? '#ff6b5c' : '#a8c8ff',
                rel) +
            '<p style="margin:3px 0">👥 ' + Math.round(r.pop) +
            ' · ⚔️ strength <b>' + SC.rivals.strengthOf(state, r.index) +
            '</b> (' + Math.round(r.militia) + ' militia) · 😊 ' +
            Math.round(r.happiness) + '<br>' +
            '<span class="dim">Stores ≈ 🍞' + Math.floor(r.stock.food) +
            ' 🪵' + Math.floor(r.stock.wood) + ' 🪨' + Math.floor(r.stock.stone) +
            ' ⛏️' + Math.floor(r.stock.iron) + ' 🪙' + Math.floor(r.stock.gold) +
            '</span><br><span class="dim">Last: ' + esc(r.lastAction) +
            '</span></p></div>';
        });
        var parties = state.diplomacy.parties;
        if (parties.length) {
          rhtml += '<p style="margin:7px 0 2px"><b>On the roads</b></p>' +
            parties.map(function (party) {
              var icon = party.kind === 'caravan' ? '🐴' : '⚔️';
              return '<div class="counsel-line">' + icon + ' ' +
                esc(SC.rivals.villageTitle(state, party.from)) + ' → ' +
                esc(SC.rivals.villageName(state, party.to)) + ' · ' +
                party.kind + ' (' + party.units.length + ', ' +
                party.phase + ')</div>';
            }).join('');
        }
        if (state.diplomacy.log.length) {
          rhtml += '<p style="margin:7px 0 2px"><b>Diplomacy &amp; rumours</b></p>' +
            state.diplomacy.log.slice(-6).reverse().map(function (e) {
              return '<div class="counsel-line">Day ' + e.day + ' · ' +
                esc(e.text) + '</div>';
            }).join('');
        }
        $('panel-rivals').innerHTML = rhtml;
      }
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
  function miniBar(icon, val, color) {
    var v = Math.max(0, Math.min(100, Math.round(val)));
    return '<span class="mini-bar">' + icon +
      '<span class="mini-track"><span class="mini-fill" style="width:' +
      v + '%;background:' + color + '"></span></span>' + v + '</span>';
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

  function familyLine(state, p) {
    var bits = [];
    var partner = SC.people ? SC.people.personById(state, p.partnerId) : null;
    if (partner) bits.push('partner ' + partner.name);
    var kids = (p.childrenIds || []).map(function (id) {
      var c = SC.people.personById(state, id); return c ? c.name : null;
    }).filter(Boolean);
    if (kids.length) bits.push('children ' + kids.join(', '));
    var parents = (p.parentIds || []).map(function (id) {
      var c = SC.people.personById(state, id); return c ? c.name : null;
    }).filter(Boolean);
    if (parents.length) bits.push('parents ' + parents.join(' & '));
    var home = SC.people ? SC.people.homeBuilding(state, p) : null;
    bits.push(home ? 'lives in a house' : 'homeless');
    return '<br>❤️ ' + esc(bits.join(' · '));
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
          '<br>Age ' + Math.floor(p.age || 0) +
          (state.village ? ' · unrest <b>' + Math.round(state.village.unrest) +
            '</b> · village happiness ' +
            Math.round(state.village.avgHappiness) : '') +
          '<br><span class="dim">Faith in you: ' + Math.round(p.faith) +
          (state.prayer ? ' · trust in your counsel: ' +
            Math.round(state.prayer.trust) : '') + '.</span>'
        : 'Age ' + Math.floor(p.age || 0) + ' · ' +
          (p.personTraits || []).map(function (id) {
            var t = SC.people.PERSON_TRAITS[id];
            return t.icon + ' ' + t.name;
          }).join(' · ') +
          '<br>Job: <b>' + esc(p.job) + '</b> — ' + esc(taskLabel(p)) +
          (p.carry ? '<br>Carrying ' + p.carry.amt + ' ' + p.carry.res + ' to the town hall.' : '') +
          '<br>😊 Happiness <b>' + Math.round(p.happiness) + '</b> (' +
          esc(p.happinessReason || '') + ') · 🛡️ loyalty <b>' +
          Math.round(p.loyalty) + '</b> · health ' + Math.round(p.health) +
          (p.sick ? ' 🤒 sick' : '') +
          '<br><span class="need-row">Needs — food ' + Math.round(p.needs.food) +
          ' · shelter ' + Math.round(p.needs.shelter) +
          ' · safety ' + Math.round(p.needs.safety) + '</span>' +
          familyLine(state, p) +
          '<br><span class="dim">Inspect only — you cannot give orders.</span>';
    } else if (selected.kind === 'rivalBuilding') {
      var rb = (state.rivalBuildings || []).filter(function (q) {
        return q.id === selected.id;
      })[0];
      if (!rb) { box.classList.add('hidden'); return; }
      var rv = state.rivals[rb.owner - 1];
      title = rb.name + ' of ' + (rv ? rv.name : 'a rival village');
      body = rv && rv.discovered
        ? '👑 ' + esc(rv.ruler.name) + ' rules here — ' +
          rv.ruler.traits.map(function (id) {
            return SC.king.TRAITS[id].icon + ' ' + SC.king.TRAITS[id].name;
          }).join(' · ') +
          '<br>👥 ' + Math.round(rv.pop) + ' · ⚔️ strength ' +
          SC.rivals.strengthOf(state, rb.owner) + ' · relations ' +
          Math.round(SC.rivals.relation(state, 0, rb.owner)) + ' (' +
          SC.rivals.relationState(state, 0, rb.owner) + ')' +
          (rb.hp !== undefined && rb.hp < 90
            ? '<br>Condition: ' + Math.round(rb.hp) + '%' : '') +
          '<br><span class="dim">You cannot influence them. Only your ' +
          'king hears you.</span>'
        : 'An unknown village. Send scouts.';
    } else if (selected.kind === 'rivalAgent') {
      var agent = null, agentVillage = null;
      (state.rivals || []).forEach(function (r) {
        r.agents.forEach(function (a) {
          if (a.id === selected.id) { agent = a; agentVillage = r; }
        });
      });
      if (!agent) { box.classList.add('hidden'); return; }
      title = (agent.isRuler ? '👑 ' : '') + agent.name;
      body = (agent.isRuler ? 'Ruler' : 'Villager') + ' of ' +
        esc(agentVillage.name) + '.' +
        (agent.isRuler ? '<br>' + agentVillage.ruler.traits.map(function (id) {
            return SC.king.TRAITS[id].icon + ' ' + SC.king.TRAITS[id].name;
          }).join(' · ') : '') +
        '<br><span class="dim">You cannot influence them. Only your ' +
        'king hears you.</span>';
    } else if (selected.kind === 'party') {
      var party = state.diplomacy.parties.filter(function (q) {
        return q.id === selected.id;
      })[0];
      if (!party) { box.classList.add('hidden'); return; }
      title = (party.kind === 'caravan' ? '🐴 Trade caravan'
              : party.kind === 'raid' ? '⚔️ Raiding party' : '⚔️ War army');
      body = esc(SC.rivals.villageTitle(state, party.from)) + ' → ' +
        esc(SC.rivals.villageName(state, party.to)) + ' · ' +
        party.units.length + ' travellers · ' + party.phase +
        (party.cargo ? '<br>Carrying ' + party.cargo.amt + ' ' +
          party.cargo.res + '.' : '') +
        '<br><span class="dim">Inspect only — nobody here takes your orders.</span>';
    } else if (selected.kind === 'building') {
      var b = state.buildings.filter(function (q) { return q.id === selected.id; })[0];
      if (!b) { box.classList.add('hidden'); return; }
      title = b.name + (b.done ? '' : ' (under construction)') +
        (b.burningUntil && state.time < b.burningUntil ? ' 🔥 BURNING' : '');
      if (!b.done) {
        body = 'Progress: <b>' + Math.floor(100 * b.progress / b.buildSeconds) + '%</b>' +
          '<br>A builder is raising it plank by plank.';
      } else if (b.type === 'townhall') {
        body = 'The heart of the village. Gatherers haul food, wood and stone here.<br>' +
          'Stores: ' + Math.floor(state.stock.food) + ' food · ' +
          Math.floor(state.stock.wood) + ' wood · ' + Math.floor(state.stock.stone) + ' stone.';
      } else if (b.type === 'house') {
        var occupants = state.peasants.filter(function (q) {
          return q.homeId === b.id;
        }).map(function (q) { return q.name; });
        body = 'Home sweet home. Housing: <b>' + SC.economy.population(state) +
          ' people / room for ' + SC.economy.housingCap(state) + '</b>.' +
          '<br>Lives here: ' + (occupants.length ? esc(occupants.join(', '))
                                                  : 'nobody yet') + '.' +
          (b.hp !== undefined && b.hp < 90
            ? '<br>Condition: ' + Math.round(b.hp) + '%' : '');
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
