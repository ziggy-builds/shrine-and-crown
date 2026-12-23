#!/usr/bin/env node
/* Headless-Chrome verification: console errors, __SC snapshot, screenshots
   at desktop (1280x800) and phone (412x915) size.
   Usage: node tests/cdp_shots.js [seed]
   Spawns Chrome itself (Canvas2D page; WebGL policy flags passed anyway). */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const seed = process.argv[2] || '222';
const PORT = 9339;
const policy = path.join(process.env.HOME, 'workspace/devtests/webgl-policy.txt');
const sha = crypto.createHash('sha256').update(fs.readFileSync(policy)).digest('hex');

const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=/tmp/sc-chrome-profile',
  '--hatch-webgl-allowed-domains-file=' + policy,
  '--hatch-webgl-allowed-domains-sha256=' + sha,
  'about:blank'
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function main() {
  let targets;
  for (let i = 0; i < 40; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      if (targets.length) break;
    } catch (e) { /* not up yet */ }
    await sleep(250);
  }
  const page = targets.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown')
      errors.push('exception: ' + JSON.stringify(m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      errors.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error')
      errors.push('log: ' + m.params.entry.text);
  };
  await new Promise(r => ws.onopen = r);
  const send = (method, params = {}) => new Promise(res => {
    const i = ++id; pend.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const evl = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.result && r.result.exceptionDetails)
      throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result && r.result.result && r.result.result.value;
  };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');

  async function shot(name, w, h, dsf) {
    await send('Emulation.setDeviceMetricsOverride',
      { width: w, height: h, deviceScaleFactor: dsf, mobile: w < 600 });
    await sleep(350);
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(ROOT, 'shots', name);
    fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    console.log('shot', file);
  }

  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  const url = 'file://' + path.join(ROOT, 'index.html') + '?seed=' + seed;
  await send('Page.navigate', { url });
  await sleep(2500);
  console.log('version:', await evl('window.__SC && window.__SC.version'));
  console.log('initial:', JSON.stringify(await evl('window.__SC.snapshot()')));
  await shot('phone-start.png', 412, 915, 2);
  // Stage 3: force a prayer, wait for the card, screenshot it (phone).
  await evl(`window.__SC.forcePrayer('founding')`);
  for (let i = 0; i < 40; i++) {
    if (await evl(`window.__SC.state.prayer.phase`) === 'open') break;
    await sleep(300);
  }
  console.log('prayer phase:', await evl(`window.__SC.state.prayer.phase`),
    'options:', await evl(
      `document.querySelectorAll('.advice-btn').length`));
  await sleep(500);
  await shot('phone-prayer.png', 412, 915, 2);
  // Tap the first advice button in the real UI; outcome card appears.
  await evl(`document.querySelector('.advice-btn').click()`);
  await sleep(600);
  console.log('outcome:', await evl(
    `document.getElementById('outcome-title').textContent`),
    '| prayer:', JSON.stringify(await evl(
      `window.__SC.snapshot().prayer.lastOutcome.result`)));
  await shot('phone-outcome.png', 412, 915, 2);
  await evl(`window.__SC.autoPray = 'silent'`);
  // Tap a trait chip in the King panel
  console.log('trait chip:', await evl(
    `document.querySelector('.trait-chip').textContent`));
  await evl(`document.querySelector('.trait-chip').click()`);
  await sleep(400);
  console.log('trait desc:', await evl(
    `document.getElementById('trait-desc').textContent`));
  await shot('phone-king.png', 412, 915, 2);

  console.log('after FF 200s:', JSON.stringify(await evl('window.__SC.fastForward(200)')));
  await sleep(600);
  await shot('phone-day3.png', 412, 915, 2);
  // King panel with trust + influence + counsel history (scroll sheet).
  await evl(`document.querySelector('[data-tab="king"]').click()`);
  await evl(`document.getElementById('sheet-body').scrollTop = 420`);
  await sleep(400);
  await shot('phone-king-influence.png', 412, 915, 2);
  await evl(`document.getElementById('sheet-body').scrollTop = 0`);
  await shot('desktop-day3.png', 1280, 800, 1);
  // Desktop prayer card.
  await evl(`window.__SC.autoPray = null; window.__SC.forcePrayer('periodic')`);
  for (let i = 0; i < 40; i++) {
    if (await evl(`window.__SC.state.prayer.phase`) === 'open') break;
    await sleep(300);
  }
  await sleep(500);
  await shot('desktop-prayer.png', 1280, 800, 1);
  await evl(`document.querySelector('.advice-btn.silent').click()`);
  await evl(`window.__SC.autoPray = 'silent'`);
  await sleep(400);

  // People + Log panels on phone
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await evl(`document.querySelector('[data-tab="people"]').click()`);
  await sleep(400);
  await shot('phone-people.png', 412, 915, 2);
  await evl(`document.querySelector('[data-tab="log"]').click()`);
  await sleep(400);
  await shot('phone-log.png', 412, 915, 2);

  // Force a fortifying king and verify the watchtower rises + renders.
  await evl(`window.__SC.forceKing(['greedy','paranoid','industrious'])`);
  console.log('paranoid king FF:', JSON.stringify(
    (await evl('window.__SC.fastForward(300)')).buildings));
  await evl(`document.querySelector('[data-tab="king"]').click()`);
  await sleep(500);
  await shot('phone-watchtower.png', 412, 915, 2);

  // Stage 4 moments: people bars, event banner, unrest warning, chronicle.
  await evl(`window.__SC.fastForward(700)`);
  await evl(`document.querySelector('[data-tab="people"]').click()`);
  await sleep(500);
  console.log('people snapshot:', JSON.stringify(
    (await evl('window.__SC.snapshot()')).village));
  await shot('phone-people-bars.png', 412, 915, 2);
  await evl(`window.__SC.forceEvent('bandits')`);
  await sleep(400);
  console.log('banner:', await evl(
    `document.getElementById('event-banner').textContent`));
  await shot('phone-event-banner.png', 412, 915, 2);
  await evl(`window.__SC.setUnrest(72)`);
  await evl(`document.querySelector('[data-tab="king"]').click()`);
  await sleep(400);
  await shot('phone-unrest.png', 412, 915, 2);
  await evl(`window.__SC.killKing('old age')`);
  await sleep(400);
  await evl(`document.getElementById('sheet-body').scrollTop = 9999`);
  await sleep(400);
  console.log('chronicle:', JSON.stringify(
    (await evl('window.__SC.snapshot()')).chronicle));
  await shot('phone-chronicle.png', 412, 915, 2);

  // Stage 5 moments: rivals panel, rival village, caravan, war banner.
  await evl(`window.__SC.autoPray = 'silent'`);
  await evl(`window.__SC.discoverRival(0); window.__SC.discoverRival(1);
             window.__SC.discoverRival(2)`);
  await evl(`window.__SC.fastForward(240)`);
  await evl(`document.querySelector('[data-tab="rivals"]').click()`);
  await evl(`document.getElementById('sheet-body').scrollTop = 0`);
  await sleep(500);
  console.log('rivals:', JSON.stringify(
    (await evl('window.__SC.snapshot()')).rivals.map(r =>
      r.name + ' pop' + r.pop + ' str' + r.strength + ' ' + r.relationState)));
  await shot('phone-rivals-panel.png', 412, 915, 2);
  const rv = (await evl('window.__SC.snapshot()')).rivals[0];
  await evl(`window.__SC.centerOn(${rv.x}, ${rv.y})`);
  await evl(`document.getElementById('sheet-toggle').click()`);
  await sleep(500);
  await shot('desktop-rival-village.png', 1280, 800, 1);
  await evl(`window.__SC.forceTrade(1, 0)`);
  await evl(`window.__SC.fastForward(10)`);
  const party = (await evl('window.__SC.snapshot()')).diplomacy.parties
    .filter(p => p.kind === 'caravan' && p.from === 1)[0];
  if (party) await evl(`window.__SC.centerOn(${Math.round(party.x / 32)}, ${Math.round(party.y / 32)})`);
  await sleep(500);
  await shot('phone-caravan.png', 412, 915, 2);
  await evl(`window.__SC.forceWar(2, 0)`);
  await sleep(500);
  console.log('war banner:', await evl(
    `document.getElementById('event-banner').textContent`));
  await shot('phone-war-banner.png', 412, 915, 2);

  // Stage 6 moments: research + saga in King panel, save panel,
  // start/continue screen, late-game village, desktop.
  // Fresh sensible-counsel world for representative Stage 6 shots.
  await evl(`window.__SC.newWorld('stage6')`);
  await evl(`window.__SC.autoPray = function (pr) {
    var pref = ['mercy','defence','wealth','growth','devotion','exploration','war'];
    for (var i = 0; i < pref.length; i++) {
      var o = pr.options.filter(function (x) { return x.leaning === pref[i]; })[0];
      if (o) return o.index;
    }
    return 0;
  }`);
  await evl(`window.__SC.fastForward(1080)`);
  await evl(`document.querySelector('[data-tab="king"]').click()`);
  await sleep(500);
  await evl(`var el = document.getElementById('research-section');
             if (el) el.scrollIntoView();`);
  await sleep(400);
  console.log('research:', JSON.stringify(
    (await evl('window.__SC.snapshot()')).research));
  console.log('saga:', JSON.stringify(
    (await evl('window.__SC.snapshot()')).saga));
  await shot('phone-research-saga.png', 412, 915, 2);
  await evl(`var el2 = document.getElementById('saga-section');
             if (el2) el2.scrollIntoView();`);
  await sleep(400);
  await shot('phone-saga.png', 412, 915, 2);
  await evl(`window.__SC.saveNow()`);
  await evl(`document.getElementById('btn-save').click()`);
  await sleep(500);
  await shot('phone-save-panel.png', 412, 915, 2);
  await evl(`document.querySelector('[data-save="save"][data-slot="1"]').click()`);
  await sleep(400);
  await shot('phone-save-slots.png', 412, 915, 2);
  await evl(`document.querySelector('[data-save="close"]').click()`);
  await evl(`document.getElementById('btn-village').click()`);
  await evl(`document.getElementById('sheet-toggle').click()`);
  await sleep(500);
  await shot('phone-late-game.png', 412, 915, 2);
  await shot('desktop-late-game.png', 1280, 800, 1);
  // Start/continue screen (autosave exists now).
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'file://' + path.join(ROOT, 'index.html') });
  await sleep(2500);
  console.log('start screen:', await evl(
    `document.getElementById('start-card').textContent.slice(0, 160)`));
  await shot('phone-start-continue.png', 412, 915, 2);
  await evl(`document.querySelector('[data-start="continue"]').click()`);
  await sleep(600);
  console.log('continued day:', await evl(`window.__SC.state.day`));

  console.log('console errors:', errors.length ? errors : 'NONE');
  ws.close();
  chrome.kill();
  process.exit(errors.length ? 1 : 0);
}
main().catch(e => { console.error('FAIL', e); chrome.kill(); process.exit(1); });
