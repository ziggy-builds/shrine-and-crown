#!/usr/bin/env node
/* Headless interaction check: pause freezes time, speed buttons work,
   New World reseeds, tapping the village selects something. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const ROOT = path.join(__dirname, '..'); const PORT = 9341;
const policy = path.join(process.env.HOME, 'workspace/devtests/webgl-policy.txt');
const sha = crypto.createHash('sha256').update(fs.readFileSync(policy)).digest('hex');
const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + PORT, '--user-data-dir=/tmp/sc-chrome-profile2',
  '--hatch-webgl-allowed-domains-file=' + policy,
  '--hatch-webgl-allowed-domains-sha256=' + sha, 'about:blank'
], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let targets;
  for (let i = 0; i < 40; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      if (targets.length) break; } catch (e) {}
    await sleep(250);
  }
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = ev => { const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text); };
  await new Promise(r => ws.onopen = r);
  const send = (method, params = {}) => new Promise(res => {
    const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evl = async expr => (await send('Runtime.evaluate',
    { expression: expr, returnByValue: true })).result.result.value;
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'file://' + path.join(ROOT, 'index.html') + '?seed=99' });
  await sleep(2000);
  let pass = 0, fail = 0;
  const check = (name, ok, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name +
    (detail !== undefined ? ' — ' + detail : '')); ok ? pass++ : fail++; };

  await evl(`document.getElementById('btn-pause').click()`);
  const t1 = await evl('window.__SC.state.time');
  await sleep(1200);
  const t2 = await evl('window.__SC.state.time');
  check('pause freezes sim time', Math.abs(t2 - t1) < 0.01, t1.toFixed(2) + ' -> ' + t2.toFixed(2));
  await evl(`document.querySelector('[data-speed="4"]').click()`);
  await sleep(1500);
  const t3 = await evl('window.__SC.state.time');
  check('4x speed advances time fast', t3 - t2 > 3, '+' + (t3 - t2).toFixed(1) + 's in 1.5s real');
  const seedBefore = await evl('window.__SC.state.seed');
  // Stage 6: New opens the start screen (never silently wipes).
  await evl(`document.getElementById('btn-newworld').click()`);
  await sleep(400);
  check('start screen opens from New',
    await evl(`!document.getElementById('start-screen').classList.contains('hidden')`));
  await evl(`document.querySelector('[data-start="new"]').click()`);
  await sleep(600);
  const seedAfter = await evl('window.__SC.state.seed');
  check('New World reseeds', seedAfter !== seedBefore, seedBefore + ' -> ' + seedAfter);
  check('new world village intact',
    await evl('window.__SC.state.buildings.length') >= 5); // v1.2 snapshot.buildings is a counts object
  await evl(`document.getElementById('btn-pause').click()`); // freeze king for tap
  // tap the king himself via real input events (project world -> screen)
  const kp = JSON.parse(await evl(`JSON.stringify((() => {
    const st = window.__SC.state, cam = window.__SC.cam;
    return { x: (st.king.x - cam.x) * cam.zoom + 206,
             y: (st.king.y - 14 - cam.y) * cam.zoom + 457 };
  })())`));
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: kp.x, y: kp.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: kp.x, y: kp.y, button: 'left', clickCount: 1 });
  await sleep(400);
  const selVisible = await evl(`!document.getElementById('selection').classList.contains('hidden')`);
  const selTitle = await evl(`document.getElementById('sel-title').textContent`);
  check('tap selects the king', selVisible && /King/.test(selTitle), selTitle);
  const decreeText = await evl(`document.getElementById('decree').textContent`);
  check('decree chip shows current decree', /Decree:/.test(decreeText), decreeText);
  const forced = await evl(
    `JSON.stringify(window.__SC.forceKing(['greedy','paranoid','industrious']).king)`);
  const fk = JSON.parse(forced);
  check('forceKing hook re-crowns with given traits',
    fk.traits.join() === 'greedy,paranoid,industrious' && /the Gilded/.test(fk.name),
    fk.name + ' [' + fk.traits.join(',') + '] faith ' + fk.faith);
  check('snapshot king has goals/decree fields',
    fk.goals && fk.goals.defend > fk.goals.content, JSON.stringify(fk.goals));
  // Stage 3: force prayer, card opens, time freezes, tap advice, resumes.
  await evl(`document.querySelector('[data-speed="1"]').click()`);
  await evl(`window.__SC.forcePrayer('periodic')`);
  let phase = '';
  for (let i = 0; i < 40; i++) {
    phase = await evl(`window.__SC.state.prayer.phase`);
    if (phase === 'open') break;
    await sleep(300);
  }
  check('prayer card opens in the UI', phase === 'open' &&
    await evl(`!document.getElementById('prayer').classList.contains('hidden')`),
    'phase ' + phase);
  check('advice buttons + silence rendered',
    await evl(`document.querySelectorAll('.advice-btn').length`) >= 4);
  const pt1 = await evl('window.__SC.state.time');
  await sleep(1100);
  const pt2 = await evl('window.__SC.state.time');
  check('sim paused while prayer card open', Math.abs(pt2 - pt1) < 0.01,
    pt1.toFixed(2) + ' -> ' + pt2.toFixed(2));
  await evl(`document.querySelector('.advice-btn').click()`);
  await sleep(500);
  check('tapping advice shows outcome + records history',
    await evl(`!document.getElementById('prayer-outcome').classList.contains('hidden')`) &&
    await evl(`window.__SC.snapshot().prayer.historyLength`) >= 1,
    await evl(`document.getElementById('outcome-title').textContent`));
  const pt3 = await evl('window.__SC.state.time');
  await sleep(1100);
  const pt4 = await evl('window.__SC.state.time');
  check('sim resumes after answering', pt4 - pt3 > 0.5,
    '+' + (pt4 - pt3).toFixed(2) + 's');
  check('snapshot exposes prayer/trust/axes',
    await evl(`window.__SC.snapshot().prayer.trust`) !== undefined &&
    await evl(`window.__SC.snapshot().king.axes.mercy`) !== undefined);
  // Stage 4 hooks + snapshot sections.
  check('snapshot exposes people/village/events/chronicle',
    await evl(`window.__SC.snapshot().people.length`) >= 5 &&
    await evl(`window.__SC.snapshot().village.unrest`) !== undefined &&
    await evl(`Array.isArray(window.__SC.snapshot().events.history)`) &&
    await evl(`window.__SC.snapshot().chronicle.length`) >= 1);
  check('forceEvent works',
    await evl(`!!window.__SC.forceEvent('harvest')`) &&
    await evl(`window.__SC.snapshot().events.history.some(e => e.kind === 'harvest')`));
  check('setUnrest works',
    await evl(`window.__SC.setUnrest(55).village.unrest`) === 55);
  const kingBefore = await evl(`window.__SC.snapshot().king.name`);
  const afterKill = await evl(`window.__SC.killKing('old age')`);
  check('killKing succession changes king + chronicle',
    afterKill.king.name !== kingBefore && afterKill.chronicle.length >= 2,
    kingBefore + ' -> ' + afterKill.king.name);
  // Stage 5 hooks + snapshot sections + Rivals tab.
  check('snapshot exposes rivals/diplomacy',
    await evl(`window.__SC.snapshot().rivals.length`) === 3 &&
    await evl(`window.__SC.snapshot().diplomacy.relations.length`) === 4 &&
    await evl(`Array.isArray(window.__SC.snapshot().diplomacy.parties)`));
  check('iron/gold chips in top bar',
    await evl(`!!document.getElementById('res-iron') && !!document.getElementById('res-gold')`));
  check('discoverRival hook works',
    await evl(`window.__SC.discoverRival(0)`) === true &&
    await evl(`window.__SC.snapshot().rivals[0].discovered`) === true);
  await evl(`document.querySelector('[data-tab="rivals"]').click()`);
  await sleep(400);
  check('Rivals panel shows discovered village + inspect-only copy',
    await evl(`document.getElementById('panel-rivals').textContent.includes('You cannot influence them')`) &&
    await evl(`!document.getElementById('panel-rivals').classList.contains('hidden')`));
  check('forceTrade spawns caravan',
    await evl(`window.__SC.forceTrade(1, 0)`) === true &&
    await evl(`window.__SC.snapshot().diplomacy.parties.some(p => p.kind === 'caravan')`));
  check('forceWar declares war',
    await evl(`window.__SC.forceWar(2, 0)`) === true &&
    await evl(`window.__SC.snapshot().diplomacy.wars.length`) >= 1);
  // Stage 6: research/saga snapshot, save panel via real taps.
  check('snapshot exposes research/saga/save',
    await evl(`window.__SC.snapshot().research !== null &&
               window.__SC.snapshot().saga !== null &&
               window.__SC.snapshot().save !== null`));
  await evl(`window.__SC.fastForward(180)`);
  const dayBeforeSave = await evl(`window.__SC.state.day`);
  const seedBeforeSave = await evl(`window.__SC.state.seed`);
  await evl(`document.getElementById('btn-save').click()`);
  await sleep(400);
  check('save panel opens with 3 slots',
    await evl(`!document.getElementById('save-panel').classList.contains('hidden') &&
               document.querySelectorAll('.slot-card').length === 4`));
  await evl(`document.querySelector('[data-save="save"][data-slot="1"]').click()`);
  await sleep(400);
  check('slot 1 saved via UI',
    await evl(`window.__SC.snapshot().save.slots[0] !== null &&
               window.__SC.snapshot().save.slots[0].day === ${dayBeforeSave}`),
    await evl(`document.getElementById('save-status').textContent`));
  await evl(`document.querySelector('[data-save="close"]').click()`);
  await evl(`window.__SC.fastForward(270)`);
  const dayAfterFF = await evl(`window.__SC.state.day`);
  await evl(`document.getElementById('btn-save').click()`);
  await sleep(300);
  await evl(`document.querySelector('[data-save="load"][data-slot="1"]').click()`);
  await sleep(500);
  check('slot 1 load restores day',
    await evl(`window.__SC.state.day`) === dayBeforeSave &&
    dayAfterFF > dayBeforeSave,
    dayBeforeSave + ' -> FF ' + dayAfterFF + ' -> load ' +
      await evl(`window.__SC.state.day`));
  // Export/import hooks + corrupt paste via UI.
  check('export text parses as save',
    await evl(`JSON.parse(window.__SC.exportSaveText()).saveVersion`) === 1);
  await evl(`document.getElementById('btn-save').click()`);
  await sleep(300);
  await evl(`document.getElementById('import-paste').value = '{broken'`);
  await evl(`document.querySelector('[data-save="import-paste"]').click()`);
  await sleep(300);
  check('corrupt import rejected with friendly status',
    /not valid JSON/.test(await evl(
      `document.getElementById('save-status').textContent`)),
    await evl(`document.getElementById('save-status').textContent`));
  await evl(`document.querySelector('[data-save="close"]').click()`);
  // Sound + camera QoL buttons.
  await evl(`document.getElementById('btn-sound').click()`);
  await sleep(300);
  check('sound toggle turns on',
    await evl(`window.__SC.snapshot().sound`) === true,
    await evl(`document.getElementById('btn-sound').textContent + '|' +
      window.__SC.snapshot().sound`));
  await evl(`document.getElementById('btn-sound').click()`);
  await evl(`document.getElementById('btn-follow-king').click()`);
  await sleep(300);
  check('follow king selects king',
    /King/.test(await evl(`document.getElementById('sel-title').textContent`)));
  await evl(`document.getElementById('btn-village').click()`);
  await sleep(200);
  // Autosave + reload + Continue.
  await evl(`window.__SC.saveNow()`);
  const autoDay = await evl(`window.__SC.state.day`);
  await send('Page.navigate', { url: 'file://' + path.join(ROOT, 'index.html') });
  await sleep(2500);
  check('continue screen after reload',
    await evl(`!document.getElementById('start-screen').classList.contains('hidden') &&
               !!document.querySelector('[data-start="continue"]')`),
    await evl(`document.getElementById('start-card').textContent.slice(0, 120)`));
  await evl(`document.querySelector('[data-start="continue"]').click()`);
  await sleep(600);
  check('continue restores autosaved world',
    await evl(`window.__SC.state.seed`) === seedBeforeSave &&
    await evl(`window.__SC.state.day`) === autoDay,
    seedBeforeSave + ' day ' + autoDay + ' -> ' +
      await evl(`window.__SC.state.seed + ' day ' + window.__SC.state.day`));
  check('version marker Stage 6',
    await evl(`document.getElementById('version').textContent`) === 'Stage 6 · v1.5 Living World');
  check('no page exceptions', errors.length === 0, errors.join('; ') || 'none');
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  ws.close(); chrome.kill();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL', e); chrome.kill(); process.exit(1); });
