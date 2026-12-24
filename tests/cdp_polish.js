#!/usr/bin/env node
/* v1.6 Polish verification: BEFORE/AFTER pairs at 412px.
   Usage: node tests/cdp_polish.js before|after
   Same seed/scenes both runs; writes shots/visual-v16/<prefix>-*.png */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PREFIX = process.argv[2] || 'after';
const PORT = 9347;
const policy = path.join(process.env.HOME, 'workspace/devtests/webgl-policy.txt');
const sha = crypto.createHash('sha256').update(fs.readFileSync(policy)).digest('hex');
const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=/tmp/sc-chrome-polish-' + PREFIX,
  '--hatch-webgl-allowed-domains-file=' + policy,
  '--hatch-webgl-allowed-domains-sha256=' + sha, 'about:blank'
], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function main() {
  let targets;
  for (let i = 0; i < 40; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      if (targets.length) break; } catch (e) {}
    await sleep(250);
  }
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown')
      errors.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 400));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      errors.push('console.error: ' +
        m.params.args.map(a => a.value || a.description).join(' '));
  };
  await new Promise(r => ws.onopen = r);
  const send = (method, params = {}) => new Promise(res => {
    const i = ++id; pend.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const evl = async expr => {
    const r = await send('Runtime.evaluate',
      { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails)
      throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result && r.result.result && r.result.result.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  const dir = path.join(ROOT, 'shots', 'visual-v16');
  fs.mkdirSync(dir, { recursive: true });
  async function shot(name, w, h, dsf) {
    await send('Emulation.setDeviceMetricsOverride',
      { width: w || 412, height: h || 915, deviceScaleFactor: dsf || 2,
        mobile: (w || 412) < 600 });
    await sleep(650);
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(dir, PREFIX + '-' + name),
      Buffer.from(r.result.data, 'base64'));
    console.log('shot', PREFIX + '-' + name);
  }
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate',
    { url: 'file://' + path.join(ROOT, 'index.html') + '?seed=living1' });
  await sleep(2500);
  console.log('version:', await evl('window.__SC.version'));
  console.log('badge:', await evl(
    `document.getElementById('version').textContent`));
  await evl(`window.__SC.autoPray = 'first'`);
  await evl('window.__SC.fastForward(16 * 90)');
  console.log('grown:', JSON.stringify(await evl(`(function(){
    var s = window.__SC.state;
    return { pop: s.peasants.length, day: s.day, season: s.season,
      stock: { food: Math.floor(s.stock.food), wood: Math.floor(s.stock.wood),
               stone: Math.floor(s.stock.stone), iron: Math.floor(s.stock.iron),
               gold: Math.floor(s.stock.gold) },
      buildings: s.buildings.filter(function(b){return b.done;})
        .map(function(b){return b.type;}).join(',') };
  })()`)));
  // HUD: village + toast (toast/decree overlap was a known offender).
  await evl(`document.getElementById('btn-village').click()`);
  await sleep(500);
  await shot('phone-hud.png');
  // Plaza / streets close.
  await evl(`window.__SC.cam.zoom = 0.95;`);
  await sleep(500);
  await shot('phone-plaza.png');
  // Animals + wagon staged near the village street for readability.
  await evl(`window.__SC.discoverRival(0)`);
  await evl(`(function(){ var s = window.__SC.state;
    s.stock.food = 600; s.rivals[0].stock.wood = 500; })()`);
  await evl('window.__SC.forceTrade(1, 0)');
  await evl(`document.getElementById('btn-pause').click()`);
  await evl(`(function(){
    var s = window.__SC.state, c = s.map.start;
    var w = s.diplomacy.parties.filter(function(p){
      return p.kind === 'caravan'; })[0];
    if (w) { w.x = (c.x - 3) * 32; w.y = (c.y + 9) * 32; w.facing = 1; }
    var kinds = ['horse','cow','sheep','chicken','deer','rabbit',
                 'boar','wolf','chicken','sheep','cow','horse'];
    kinds.forEach(function(kind, placed){
      var a = s.living.animals.filter(function(x){
        return x.kind === kind && !x._staged; })[0];
      if (!a) return;
      a._staged = 1;
      a.x = (c.x - 6 + (placed % 4) * 3.2) * 32;
      a.y = (c.y + 5 + Math.floor(placed / 4) * 2.4) * 32;
      a.moving = placed % 2 === 0;
      a.state = placed % 3 ? 'graze' : 'idle';
      a.facing = 1;
    });
    window.__SC.centerOn(c.x, c.y + 6);
    window.__SC.cam.zoom = 0.8;
  })()`);
  await sleep(500);
  await shot('phone-animals-wagon.png');
  await evl(`document.getElementById('btn-pause').click()`);
  // Prayer card: manual answering so the card stays open.
  await evl(`window.__SC.autoPray = null`);
  await evl(`document.getElementById('btn-village').click()`);
  console.log('forcePrayer:', await evl(
    `window.__SC.forcePrayer('guidance')`));
  // King walks to the shrine in real time (fastForward would
  // auto-resolve as silence); speed up via the 4x button.
  await evl(`document.querySelector('[data-speed="4"]').click()`);
  for (let i = 0; i < 60; i++) {
    const open = await evl(
      `window.__SC.state.prayer.phase === 'open'`);
    if (open) break;
    await sleep(500);
  }
  await evl(`document.querySelector('[data-speed="1"]').click()`);
  console.log('prayer phase:', await evl(
    `window.__SC.state.prayer.phase`));
  await sleep(700);
  await shot('phone-prayer.png');
  await evl(`window.__SC.answerPrayer(0)`);
  await evl(`var oc = document.getElementById('outcome-close');
             if (oc) oc.click();`);
  await evl(`window.__SC.autoPray = 'first'`);
  await sleep(400);
  // Seasons: pause so the sim doesn't overwrite the forced flag.
  await evl(`document.getElementById('btn-pause').click()`);
  await evl(`window.__SC.state.season = 'Autumn'`);
  await evl(`document.getElementById('btn-village').click();
             window.__SC.cam.zoom = 0.62;`);
  await sleep(500);
  await shot('phone-autumn.png');
  await evl(`window.__SC.state.season = 'Winter'`);
  await sleep(500);
  await shot('phone-winter.png');
  // Night.
  await evl(`window.__SC.state.season = 'Spring';
             window.__SC.state.dayFrac = 0.95;`);
  await sleep(500);
  await shot('phone-night.png');
  await evl(`window.__SC.state.dayFrac = 0.4;`);
  // FPS probe: count rAF over 3s at village zoom, sim running.
  const fps = await evl(`new Promise(function(res){
    var n = 0, t0 = performance.now();
    function f(){ n++; if (performance.now() - t0 < 3000)
      requestAnimationFrame(f); else res(Math.round(n / 3)); }
    requestAnimationFrame(f);
  })`);
  console.log('fps probe (headless):', fps);
  await shot('desktop-village.png', 1280, 800, 1);
  console.log('console errors:', errors.length, errors.join(' | '));
  ws.close(); chrome.kill();
  process.exit(errors.length ? 1 : 0);
}
main().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
