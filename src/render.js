/* SHRINE & CROWN — render.js
   Canvas2D renderer: tiles, water, path wear, Blender sprites, fog,
   day/night tint, minimap. Browser only. */
(function () {
  'use strict';
  var SC = window.SC = window.SC || {};
  var CFG = SC.CFG, T = SC.T, N = SC.N;

  var images = {};
  var SPRITE_DRAW = {
    // width in tiles (height follows image aspect); anchor = bottom centre
    townhall: 3.5, house: 2.35, shrine: 2.3, farm: 3.2, watchtower: 1.85,
    tree: 1.55, pine: 1.3, rock: 1.3, iron: 1.3, gold: 1.3,
    king: 0.95, peasant1: 0.85, peasant2: 0.85, peasant3: 0.85
  };
  function loadSprites(done) {
    var names = Object.keys(SC.SPRITES || {});
    var left = names.length;
    if (!left) { done(); return; }
    names.forEach(function (name) {
      var img = new Image();
      img.onload = img.onerror = function () { if (--left === 0) done(); };
      img.src = SC.SPRITES[name];
      images[name] = img;
    });
  }

  var GRASS = ['#5ea346', '#61a549', '#5ca144', '#63a74a', '#5fa447'];
  var FERTILE = ['#4e8c39', '#508e3b', '#4c8a38'];
  var SAND = ['#cdb276', '#d2b87c', '#c9ae70'];

  function drawSprite(ctx, name, cx, baseY, tilePx) {
    var img = images[name];
    if (!img || !img.naturalWidth) return;
    var w = SPRITE_DRAW[name] * tilePx;
    var h = w * img.naturalHeight / img.naturalWidth;
    ctx.drawImage(img, cx - w / 2, baseY - h, w, h);
  }
  function shadow(ctx, cx, cy, rx) {
    ctx.fillStyle = 'rgba(20,40,16,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, rx * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function render(ctx, view, state, cam, selected, nowMs) {
    var m = state.map, TILE = CFG.TILE;
    var zoom = cam.zoom, tilePx = TILE * zoom;
    ctx.fillStyle = '#0d1420';
    ctx.fillRect(0, 0, view.w, view.h);
    var x0 = Math.max(0, Math.floor((cam.x - view.w / 2 / zoom) / TILE) - 1);
    var y0 = Math.max(0, Math.floor((cam.y - view.h / 2 / zoom) / TILE) - 1);
    var x1 = Math.min(m.w - 1, Math.ceil((cam.x + view.w / 2 / zoom) / TILE) + 1);
    var y1 = Math.min(m.h - 1, Math.ceil((cam.y + view.h / 2 / zoom) / TILE) + 1);
    function sx(wx) { return (wx - cam.x) * zoom + view.w / 2; }
    function sy(wy) { return (wy - cam.y) * zoom + view.h / 2; }
    var time = nowMs / 1000;

    // ---- terrain ----
    for (var ty = y0; ty <= y1; ty++) for (var tx = x0; tx <= x1; tx++) {
      var i = ty * m.w + tx;
      if (!state.explored[i]) continue;
      var px = sx(tx * TILE), py = sy(ty * TILE);
      var v = m.variant[i];
      var terr = m.terrain[i];
      if (terr === T.WATER) {
        ctx.fillStyle = (v % 4 === 0) ? '#3878ba' : '#3472b2';
        ctx.fillRect(px - 0.5, py - 0.5, tilePx + 1, tilePx + 1);
        if (v % 5 === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          var wy = py + tilePx * (0.25 + (v % 40) / 80) + Math.sin(time * 2 + v) * 1.5;
          ctx.fillRect(px + tilePx * 0.2, wy, tilePx * 0.45, Math.max(1, tilePx * 0.05));
        }
      } else {
        ctx.fillStyle = terr === T.FERTILE ? FERTILE[v % 3]
                      : terr === T.SAND ? SAND[v % 3] : GRASS[v % 5];
        ctx.fillRect(px - 0.5, py - 0.5, tilePx + 1, tilePx + 1);
        if (terr === T.FERTILE && tilePx > 14) {
          ctx.fillStyle = 'rgba(255,230,120,0.32)';
          for (var s = 0; s < 2; s++) {
            var gx = px + tilePx * (((v >> (s * 2)) % 7) / 8 + 0.1);
            var gy = py + tilePx * (((v >> (s * 2 + 1)) % 7) / 8 + 0.1);
            ctx.fillRect(gx, gy, 2, 3);
          }
        } else if (terr === T.GRASS && tilePx > 18 && v % 7 === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.fillRect(px + tilePx * 0.3, py + tilePx * 0.4, 2, 2);
          ctx.fillStyle = 'rgba(255,210,80,0.8)';
          ctx.fillRect(px + tilePx * 0.65, py + tilePx * 0.6, 2, 2);
        }
      }
      var wear = state.wear[i];
      if (wear > 0.03 && terr !== T.WATER) {
        ctx.fillStyle = 'rgba(150,116,72,' + Math.min(0.18, wear * 0.20).toFixed(2) + ')';
        ctx.beginPath();
        ctx.ellipse(px + tilePx / 2, py + tilePx / 2, tilePx * 0.52, tilePx * 0.44, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ---- world objects, sorted by base Y (painter's algorithm) ----
    var drawables = [];
    for (var ny = y0; ny <= y1; ny++) for (var nx = x0; nx <= x1; nx++) {
      var ni = ny * m.w + nx;
      if (!state.explored[ni] || m.node[ni] === N.NONE) continue;
      var name = m.node[ni] === N.TREE ? 'tree' : m.node[ni] === N.PINE ? 'pine'
               : m.node[ni] === N.STONE ? 'rock' : m.node[ni] === N.IRON ? 'iron' : 'gold';
      drawables.push({ kind: 'node', name: name, tx: nx, ty: ny,
                       baseY: (ny + 0.92) * TILE });
    }
    state.buildings.forEach(function (b) {
      drawables.push({ kind: 'building', b: b, baseY: (b.y + b.h) * TILE });
    });
    // Stage 5: rival villages (only where the fog has lifted), their
    // villagers, and marching caravans / raiders / armies.
    (state.rivalBuildings || []).forEach(function (b) {
      var ci = (b.y + 1) * m.w + (b.x + 1);
      if (!state.explored[ci]) return;
      drawables.push({ kind: 'building', b: b, baseY: (b.y + b.h) * TILE });
    });
    (state.rivals || []).forEach(function (r) {
      if (!r.discovered) return;
      r.agents.forEach(function (a) {
        var ai = Math.floor(a.y / TILE) * m.w + Math.floor(a.x / TILE);
        if (!state.explored[ai]) return;
        drawables.push({ kind: 'person', p: a, baseY: a.y + 6, rivalAgent: r });
      });
    });
    if (state.diplomacy) state.diplomacy.parties.forEach(function (party) {
      party.units.forEach(function (u) {
        var ui = Math.floor(u.y / TILE) * m.w + Math.floor(u.x / TILE);
        if (!state.explored[ui] && party.phase !== 'battling') return;
        drawables.push({ kind: 'person', p: u, baseY: u.y + 6, party: party });
      });
    });
    (state.graves || []).forEach(function (g) {
      drawables.push({ kind: 'grave', g: g, baseY: (g.y + 0.85) * TILE });
    });
    state.peasants.concat([state.king]).forEach(function (p) {
      drawables.push({ kind: 'person', p: p, baseY: p.y + 6 });
    });
    drawables.sort(function (a, b) { return a.baseY - b.baseY; });

    drawables.forEach(function (d) {
      if (d.kind === 'node') {
        var cx = sx((d.tx + 0.5) * TILE), baseY = sy(d.baseY);
        shadow(ctx, cx, baseY - tilePx * 0.06, tilePx * 0.34);
        drawSprite(ctx, d.name, cx, baseY, tilePx);
      } else if (d.kind === 'grave') {
        var gx = sx((d.g.x + 0.5) * TILE), gy = sy((d.g.y + 0.85) * TILE);
        shadow(ctx, gx, gy, tilePx * 0.18);
        ctx.fillStyle = '#aeb6c2';
        ctx.fillRect(gx - 2, gy - tilePx * 0.42, 4, tilePx * 0.42);
        ctx.fillRect(gx - tilePx * 0.14, gy - tilePx * 0.34, tilePx * 0.28, 3.5);
        ctx.fillStyle = 'rgba(90,70,50,0.8)';
        ctx.beginPath();
        ctx.ellipse(gx, gy - 1, tilePx * 0.2, tilePx * 0.07, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'building') {
        var b = d.b;
        var bcx = sx((b.x + b.w / 2) * TILE), bbase = sy((b.y + b.h) * TILE) + tilePx * 0.12;
        shadow(ctx, bcx, bbase - tilePx * 0.10, tilePx * b.w * 0.42);
        if (!b.done) {
          // construction ghost + scaffold + progress
          ctx.save();
          ctx.globalAlpha = 0.45;
          drawSprite(ctx, b.type, bcx, bbase, tilePx);
          ctx.restore();
          var bx = sx(b.x * TILE), by = sy(b.y * TILE);
          ctx.strokeStyle = 'rgba(120,84,44,0.95)';
          ctx.lineWidth = Math.max(2, tilePx * 0.07);
          ctx.strokeRect(bx + 2, by + 2, b.w * tilePx - 4, b.h * tilePx - 4);
          ctx.beginPath();
          ctx.moveTo(bx + 2, by + b.h * tilePx - 2); ctx.lineTo(bx + b.w * tilePx - 2, by + 2);
          ctx.moveTo(bx + 2, by + 2); ctx.lineTo(bx + b.w * tilePx - 2, by + b.h * tilePx - 2);
          ctx.stroke();
          var pw = b.w * tilePx * 0.8, frac = Math.min(1, b.progress / b.buildSeconds);
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          ctx.fillRect(bcx - pw / 2, bbase + 4, pw, 7);
          ctx.fillStyle = '#ffd34d';
          ctx.fillRect(bcx - pw / 2 + 1, bbase + 5, (pw - 2) * frac, 5);
        } else {
          // Stage 3: the shrine glows while the king prays there.
          if (b.type === 'shrine' && state.prayer &&
              state.prayer.phase !== 'none') {
            var pulse = 0.55 + 0.25 * Math.sin((nowMs || 0) / 280);
            var grad = ctx.createRadialGradient(bcx, bbase - tilePx * 0.8, 4,
                                                bcx, bbase - tilePx * 0.8,
                                                tilePx * 2.1);
            grad.addColorStop(0, 'rgba(255,220,120,' + pulse.toFixed(2) + ')');
            grad.addColorStop(1, 'rgba(255,220,120,0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(bcx, bbase - tilePx * 0.8, tilePx * 2.1, 0, Math.PI * 2);
            ctx.fill();
          }
          drawSprite(ctx, b.type, bcx, bbase, tilePx);
          if (b.burningUntil && state.time < b.burningUntil) {
            // Stage 4 fire: glow + flames.
            var flick = 0.6 + 0.4 * Math.sin((nowMs || 0) / 90);
            var fgrad = ctx.createRadialGradient(bcx, bbase - tilePx * 0.7, 4,
                                                 bcx, bbase - tilePx * 0.7,
                                                 tilePx * 1.9);
            fgrad.addColorStop(0, 'rgba(255,150,50,' + (0.55 * flick).toFixed(2) + ')');
            fgrad.addColorStop(1, 'rgba(255,80,20,0)');
            ctx.fillStyle = fgrad;
            ctx.beginPath();
            ctx.arc(bcx, bbase - tilePx * 0.7, tilePx * 1.9, 0, Math.PI * 2);
            ctx.fill();
            ctx.font = Math.round(tilePx * 0.8) + 'px system-ui, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.fillText('🔥', bcx, bbase - tilePx * 1.15);
          } else if (b.hp !== undefined && b.hp < 70) {
            ctx.font = '14px system-ui, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.fillText('💔', bcx + tilePx * 0.55, bbase - tilePx * 1.3);
          }
        }
        if (b.owner) {
          // Banner pole in the village colour — neighbours read at a glance.
          var poleX = bcx + tilePx * b.w * 0.34;
          var poleTop = bbase - tilePx * (b.type === 'townhall' ? 2.5 : 1.9);
          ctx.strokeStyle = '#5a4028'; ctx.lineWidth = Math.max(2, tilePx * 0.06);
          ctx.beginPath(); ctx.moveTo(poleX, bbase - tilePx * 0.1);
          ctx.lineTo(poleX, poleTop); ctx.stroke();
          ctx.fillStyle = b.color || '#c9403d';
          ctx.beginPath();
          ctx.moveTo(poleX, poleTop);
          ctx.lineTo(poleX + tilePx * 0.72, poleTop + tilePx * 0.17);
          ctx.lineTo(poleX, poleTop + tilePx * 0.36);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1; ctx.stroke();
          if (b.type === 'townhall' && tilePx >= 10) { // village names survive zoom-out
            var rv = (state.rivals || [])[b.owner - 1];
            if (rv && rv.discovered) {
              ctx.font = 'bold 12px system-ui, sans-serif';
              ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
              var tw2 = ctx.measureText(rv.name).width;
              ctx.fillStyle = 'rgba(0,0,0,0.6)';
              ctx.fillRect(bcx - tw2 / 2 - 5, poleTop - 19, tw2 + 10, 16);
              ctx.fillStyle = rv.color;
              ctx.fillRect(bcx - tw2 / 2 - 5, poleTop - 19, 4, 16);
              ctx.fillStyle = '#ffffff';
              ctx.fillText(rv.name, bcx + 2, poleTop - 3);
            }
          }
        }
        if (!b.owner && b.type === 'townhall' && tilePx < 30) {
          ctx.font = 'bold 12px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          var tw3 = ctx.measureText('Your village').width;
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(bcx - tw3 / 2 - 5, bbase - tilePx * 2.2 - 16, tw3 + 10, 16);
          ctx.fillStyle = '#ffd34d';
          ctx.fillText('Your village', bcx, bbase - tilePx * 2.2);
        }
        if (selected && selected.kind === 'building' && selected.id === b.id) {
          ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2.5;
          ctx.strokeRect(sx(b.x * TILE) + 1, sy(b.y * TILE) + 1,
                         b.w * tilePx - 2, b.h * tilePx - 2);
        }
      } else {
        var p = d.p;
        var pcx = sx(p.x), pbase = sy(p.y + 8);
        var bobY = p.moving ? Math.abs(Math.sin(p.bob)) * tilePx * 0.07
                            : Math.sin(p.bob * 0.4) * tilePx * 0.015;
        shadow(ctx, pcx, pbase - 2, tilePx * 0.26);
        if (selected && selected.kind === 'person' && selected.id === p.id) {
          ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(pcx, pbase - 2, tilePx * 0.4, tilePx * 0.16, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        var isChild = !p.isKing && p.age !== undefined && p.age < CFG.PEOPLE.ADULT_AGE;
        var personTile = isChild ? tilePx * 0.62 : tilePx;
        ctx.save();
        if (p.facing < 0) { ctx.translate(pcx, 0); ctx.scale(-1, 1); ctx.translate(-pcx, 0); }
        drawSprite(ctx, p.sprite, pcx, pbase - bobY, personTile);
        ctx.restore();
        var topY = pbase - bobY - personTile * (p.isKing ? 1.32 : 1.18);
        // Stage 2 state icons: praying king, resting/celebrating peasants.
        var stateIcon = d.party ? (d.party.kind === 'caravan' ? '🐴' : '⚔️')
          : d.rivalAgent && p.isRuler ? '👑'
          : p.militia ? '⚔️'
          : p.isKing && p.action === 'shrine' && p.actionPhase === 'wait' ? '🙏'
          : !p.isKing && p.sick ? '🤒'
          : !p.isKing && (p.status === 'refusing' || p.status === 'marching') ? '✊'
          : !p.isKing && p.status === 'plotting' ? '🤫'
          : !p.isKing && p.status === 'complaining' ? '💬'
          : !p.isKing && p.leaving ? '🧳'
          : !p.isKing && p.job === 'Celebrating' ? '🎉'
          : !p.isKing && p.job === 'Resting' ? '💤'
          : p.isKing && p.job === 'Napping' ? '💤' : null;
        if (stateIcon && tilePx >= 22) {
          ctx.font = '15px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText(stateIcon, pcx + tilePx * 0.42, topY + 4);
        }
        if (d.party || d.rivalAgent) {
          // Coloured pennant so banners read in a crowd/battle.
          ctx.fillStyle = d.party ? d.party.color : d.rivalAgent.color;
          ctx.beginPath();
          ctx.moveTo(pcx + tilePx * 0.18, topY - 2);
          ctx.lineTo(pcx + tilePx * 0.52, topY + 3);
          ctx.lineTo(pcx + tilePx * 0.18, topY + 9);
          ctx.closePath(); ctx.fill();
          if (d.party && d.party.phase === 'battling') {
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.fillRect(pcx - 13, topY - 9, 26, 5);
            ctx.fillStyle = p.hp > 35 ? '#7dd87d' : '#e05a4e';
            ctx.fillRect(pcx - 12, topY - 8, 24 * Math.max(0, p.hp) / 100, 3);
          }
        }
        if (p.carry) {
          var colors = { food: '#e8a33d', wood: '#8a5a2b', stone: '#9aa0a8',
                         iron: '#6b7c8c', gold: '#e8c33d' };
          var letters = { food: 'F', wood: 'W', stone: 'S', iron: 'Fe', gold: 'Au' };
          ctx.fillStyle = colors[p.carry.res];
          ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(pcx + tilePx * 0.34, topY + 8, 9, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(letters[p.carry.res], pcx + tilePx * 0.34, topY + 8.5);
        }
        if (p.name && !d.party &&
            ((tilePx >= 26 && !isChild) || tilePx >= 40 || p.isKing ||
             (d.rivalAgent && p.isRuler) ||
             (selected && selected.kind === 'person' && selected.id === p.id))) {
          ctx.font = (p.isKing ? 'bold ' : '') + '11px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          var label = p.isKing || (d.rivalAgent && p.isRuler)
            ? '👑 ' + p.name.replace(/^King /, '') : p.name;
          var tw = ctx.measureText(label).width;
          ctx.fillRect(pcx - tw / 2 - 4, topY - 15, tw + 8, 15);
          ctx.fillStyle = p.isKing ? '#ffd34d' : '#ffffff';
          ctx.fillText(label, pcx, topY);
        }
      }
    });

    // ---- fog (single-path fills so overlapping edges don't stack alpha) ----
    ctx.fillStyle = 'rgba(8,14,26,0.40)';
    ctx.beginPath();
    for (var fy = y0; fy <= y1; fy++) for (var fx = x0; fx <= x1; fx++) {
      var fi = fy * m.w + fx;
      if (state.explored[fi] && !state.visible[fi])
        ctx.rect(sx(fx * TILE), sy(fy * TILE), tilePx + 0.6, tilePx + 0.6);
    }
    ctx.fill();
    ctx.fillStyle = '#0d1420';
    ctx.beginPath();
    for (var fy2 = y0; fy2 <= y1; fy2++) for (var fx2 = x0; fx2 <= x1; fx2++) {
      if (!state.explored[fy2 * m.w + fx2])
        ctx.rect(sx(fx2 * TILE), sy(fy2 * TILE), tilePx + 0.6, tilePx + 0.6);
    }
    ctx.fill();
    ctx.fillStyle = 'rgba(160,190,255,0.35)';
    for (var fy3 = y0; fy3 <= y1; fy3++) for (var fx3 = x0; fx3 <= x1; fx3++) {
      var fi3 = fy3 * m.w + fx3;
      if (!state.explored[fi3] && m.variant[fi3] % 11 === 0)
        ctx.fillRect(sx(fx3 * TILE) + tilePx * 0.4, sy(fy3 * TILE) + tilePx * 0.35, 1.6, 1.6);
    }

    // ---- day / night tint (subtle) ----
    var frac = state.dayFrac;
    var night = frac < 0.22 ? (0.22 - frac) / 0.22
              : frac > 0.78 ? (frac - 0.78) / 0.22 : 0;
    if (night > 0) {
      ctx.fillStyle = 'rgba(16,24,64,' + (night * 0.22).toFixed(3) + ')';
      ctx.fillRect(0, 0, view.w, view.h);
    }
    var harshWinter = state.events && state.events.active.some(function (e) {
      return e.kind === 'winter';
    });
    if (harshWinter || state.season === 'Winter') {
      ctx.fillStyle = harshWinter ? 'rgba(210,230,255,0.20)'
                                  : 'rgba(210,230,255,0.10)';
      ctx.fillRect(0, 0, view.w, view.h);
    }
    if (frac > 0.68 && frac <= 0.82) { // dusk warmth
      ctx.fillStyle = 'rgba(255,140,50,0.07)';
      ctx.fillRect(0, 0, view.w, view.h);
    }
  }

  var MM_COLORS = ['#5da244', '#4c8a38', '#3574b8', '#d9c284'];
  function renderMinimap(ctx, size, state, cam, view) {
    var m = state.map, cell = size / m.w;
    ctx.fillStyle = '#0d1420';
    ctx.fillRect(0, 0, size, size);
    for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) {
      var i = y * m.w + x;
      if (!state.explored[i]) continue;
      ctx.fillStyle = m.node[i] === N.TREE || m.node[i] === N.PINE ? '#2e6b26'
                    : m.node[i] !== N.NONE ? '#8b9096' : MM_COLORS[m.terrain[i]];
      ctx.fillRect(x * cell, y * cell, cell + 0.5, cell + 0.5);
    }
    // village + people
    var s = m.start;
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath(); ctx.arc((s.x + 0.5) * cell, (s.y + 0.5) * cell, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1; ctx.stroke();
    (state.rivals || []).forEach(function (r) {
      if (!r.discovered) return;
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc((r.x + 0.5) * cell, (r.y + 0.5) * cell, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 1; ctx.stroke();
    });
    if (state.diplomacy) state.diplomacy.parties.forEach(function (party) {
      ctx.fillStyle = party.kind === 'caravan' ? '#ffffff' : '#ff5a4e';
      ctx.beginPath();
      ctx.arc(party.x / CFG.TILE * cell, party.y / CFG.TILE * cell,
              party.kind === 'caravan' ? 1.8 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = '#ffffff';
    state.peasants.concat([state.king]).forEach(function (p) {
      ctx.fillRect(p.x / CFG.TILE * cell - 1, p.y / CFG.TILE * cell - 1, 2, 2);
    });
    if (state.ping && state.time <= state.ping.until) {
      var pr = 4 + 3 * Math.sin((Date.now() % 700) / 700 * Math.PI * 2);
      ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc((state.ping.x + 0.5) * cell, (state.ping.y + 0.5) * cell,
              Math.max(2, pr), 0, Math.PI * 2);
      ctx.stroke();
    }
    // viewport rectangle
    var vw = view.w / cam.zoom / CFG.TILE * cell, vh = view.h / cam.zoom / CFG.TILE * cell;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.2;
    ctx.strokeRect(cam.x / CFG.TILE * cell - vw / 2, cam.y / CFG.TILE * cell - vh / 2, vw, vh);
  }

  SC.render = { loadSprites: loadSprites, render: render, renderMinimap: renderMinimap };
})();
