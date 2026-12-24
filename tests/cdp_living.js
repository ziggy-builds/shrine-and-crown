#!/usr/bin/env node
/* v1.5 Living World verification: village animals/stables/wagon,
   hunter+fisherman, mine, mega event, grown layout, desktop. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PORT = 9346;
const policy = path.join(process.env.HOME, 'workspace/devtests/webgl-policy.txt');
const sha = crypto.createHash('sha256').update(fs.readFileSync(policy)).digest('hex');
const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=/tmp/sc-chrome-walls',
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
      errors.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0,400));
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
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails)
      throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result && r.result.result && r.result.result.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  async function shot(name, w, h, dsf) {
    await send('Emulation.setDeviceMetricsOverride',
      { width: w, height: h, deviceScaleFactor: dsf, mobile: w < 600 });
    await sleep(600);
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const dir = path.join(ROOT, 'shots', 'visual-v15');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.from(r.result.data, 'base64'));
    console.log('shot', name);
  }
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate',
    { url: 'file://' + path.join(ROOT, 'index.html') + '?seed=living1' });
  await sleep(2500);
  console.log('version:', await evl('window.__SC.version'));
  await evl(`window.__SC.autoPray = 'first'`);
  await evl('window.__SC.fastForward(16 * 90)');
  console.log('grown:', JSON.stringify(await evl(`(function(){
    var s = window.__SC.state;
    return { pop: s.peasants.length, day: s.day,
      buildings: s.buildings.filter(function(b){return b.done;})
        .map(function(b){return b.type;}).join(','),
      animals: s.living.animals.length,
      livestock: s.living.animals.filter(function(a){return a.owner===0;}).length,
      hunted: s.stats.hunted||0, fished: s.stats.fished||0,
      events: s.eventStats };
  })()`)));
  // Merchant wagon: force a trade and march it most of the way in.
  await evl(`window.__SC.discoverRival(0)`);
  await evl(`(function(){ var s=window.__SC.state;
    s.stock.food = 600; s.rivals[0].stock.wood = 500; })()`);
  console.log('trade:', await evl('window.__SC.forceTrade(1, 0)'));
  for (let i = 0; i < 30; i++) {
    await evl('window.__SC.fastForward(20)');
    const near = await evl(`(function(){
      var s = window.__SC.state;
      var w = s.diplomacy.parties.filter(function(p){
        return p.kind==='caravan'; })[0];
      if (!w) return -1;
      var c = s.map.start;
      return Math.hypot(w.x/32-c.x, w.y/32-c.y);
    })()`);
    if (near >= 0 && near < 42) break;
    if (near < 0) break;
  }
  await evl(`document.getElementById('btn-pause').click()`);
  await evl(`var t=document.getElementById('sheet-toggle'); if(t) t.click();`);
  await evl(`(function(){
    var s = window.__SC.state;
    var w = s.diplomacy.parties.filter(function(p){
      return p.kind==='caravan'; })[0];
    if (w) window.__SC.centerOn(Math.floor(w.x/32), Math.floor(w.y/32));
    else document.getElementById('btn-village').click();
    window.__SC.cam.zoom = 0.8;
  })()`);
  await sleep(600);
  await shot('phone-wagon-arriving.png', 412, 915, 2);
  // Village with animals/stables.
  await evl(`document.getElementById('btn-village').click()`);
  await evl(`window.__SC.cam.zoom = 0.62`);
  await sleep(600);
  await shot('phone-village-animals.png', 412, 915, 2);
  // Hunter or fisherman at work.
  await evl(`document.getElementById('btn-pause').click()`);
  let worker = null;
  for (let i = 0; i < 24 && !worker; i++) {
    await evl('window.__SC.fastForward(12)');
    worker = await evl(`(function(){
      var s = window.__SC.state;
      var p = s.peasants.filter(function(p){
        return p.task && (p.task.type==='hunt'||p.task.type==='fish') &&
               p.task.phase==='work'; })[0];
      return p ? { job: p.job, x: Math.floor(p.x/32), y: Math.floor(p.y/32) }
               : null;
    })()`);
  }
  console.log('worker:', JSON.stringify(worker));
  if (worker) {
    await evl(`window.__SC.centerOn(${worker.x}, ${worker.y});
               window.__SC.cam.zoom = 0.95;`);
    await sleep(600);
    await shot('phone-hunter-fisherman.png', 412, 915, 2);
  }
  // Mine / quarry close-up.
  const mine = await evl(`(function(){
    var s = window.__SC.state;
    var b = s.buildings.filter(function(b){
      return (b.type==='mine'||b.type==='quarry') && b.done; })[0];
    if (!b) return null;
    window.__SC.centerOn(b.x + 2, b.y + 2);
    window.__SC.cam.zoom = 0.9;
    return { type: b.type, deposit: b.deposit };
  })()`);
  console.log('mine:', JSON.stringify(mine));
  await sleep(600);
  await shot('phone-mine.png', 412, 915, 2);
  // Mega event banner/prayer.
  await evl(`document.getElementById('btn-village').click()`);
  await evl(`window.__SC.forceEvent('comet_omen')`);
  await sleep(700);
  await shot('phone-mega-event.png', 412, 915, 2);
  // Grown town layout, zoomed out.
  await evl(`document.getElementById('btn-village').click()`);
  await evl(`window.__SC.cam.zoom = 0.4`);
  await sleep(600);
  await shot('phone-town-layout.png', 412, 915, 2);
  // Desktop.
  await shot('desktop-village.png', 1280, 800, 1);
  console.log('console errors:', errors.length, errors.join(' | '));
  ws.close(); chrome.kill();
  process.exit(errors.length ? 1 : 0);
}
main().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
