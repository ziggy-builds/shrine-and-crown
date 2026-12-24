#!/usr/bin/env node
/* v1.5 Living World verification: phone walled village (default zoom +
   ring view), raid besieging the gate, breach rubble, rival
   walled village, desktop. Zero console errors required. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PORT = 9345;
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
      errors.push('exception: ' + m.params.exceptionDetails.text);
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
    const dir = path.join(ROOT, 'shots', 'visual-v14');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.from(r.result.data, 'base64'));
    console.log('shot', name);
  }
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate',
    { url: 'file://' + path.join(ROOT, 'index.html') + '?seed=walls1' });
  await sleep(2500);
  console.log('version:', await evl('window.__SC.version'));
  await evl(`window.__SC.autoPray = 'first'`);
  // Grow ~9 days, then complete the palisade for staging.
  await evl('window.__SC.fastForward(9 * 90)');
  console.log('walls:', JSON.stringify(await evl(
    'window.__SC.forceWalls(0, 1)')));
  await evl(`document.getElementById('btn-pause').click()`);
  await evl(`var t=document.getElementById('sheet-toggle'); if(t) t.click();`);
  await evl(`document.getElementById('btn-village').click()`);
  await sleep(500);
  console.log('default zoom:', await evl('window.__SC.cam.zoom'));
  await shot('phone-walled-default.png', 412, 915, 2);
  // Zoom out to read the whole ring + gates.
  await evl(`window.__SC.cam.zoom = 0.42`);
  await sleep(500);
  await shot('phone-walled-ring.png', 412, 915, 2);
  // South gate close-up.
  const gate = await evl(`(function(){
    var s = window.__SC.state;
    var ring = window.SC.walls.of(s, 0).ring;
    var g = window.SC.walls.of(s, 0).segments.filter(function(x){
      return x.kind === 'gate' && x.y === ring.y1; })[1];
    window.__SC.centerOn(g.x, g.y - 2);
    window.__SC.cam.zoom = 0.85;
    return { x: g.x, y: g.y };
  })()`);
  await sleep(500);
  await shot('phone-south-gate.png', 412, 915, 2);
  // Raid besieging the gate.
  await evl(`document.getElementById('btn-pause').click()`);
  await evl(`(function(){
    var s = window.__SC.state;
    s.stock.food = 400;
    var n = 0;
    s.peasants.forEach(function(p){
      if (window.SC.people.isAdult(p) && n < 3) { p.militia = true; n++; }
    });
    window.__SC.forceRaid(1, 0);
  })()`);
  let phase = '';
  for (let i = 0; i < 40; i++) {
    await evl('window.__SC.fastForward(15)');
    phase = await evl(`(function(){
      var ps = window.__SC.state.diplomacy.parties;
      return ps.length ? ps[ps.length - 1].phase : 'gone';
    })()`);
    if (phase === 'sieging' || phase === 'gone') break;
  }
  console.log('raid phase:', phase);
  await evl(`(function(){
    var s = window.__SC.state;
    var sg = window.SC.walls.of(s, 0).siegeGate;
    if (sg) window.__SC.centerOn(sg.x, sg.y);
    window.__SC.cam.zoom = 0.8;
  })()`);
  await sleep(700);
  await shot('phone-raid-gate.png', 412, 915, 2);
  // Breach rubble.
  await evl(`(function(){
    var s = window.__SC.state;
    var g = window.SC.walls.of(s, 0).segments.filter(function(x){
      return x.kind === 'gate'; })[0];
    window.SC.walls.damageSegment(s, 0, g, 9999, 'staging');
    window.__SC.centerOn(g.x, g.y - 1);
    window.__SC.cam.zoom = 0.9;
  })()`);
  await sleep(500);
  await shot('phone-breach.png', 412, 915, 2);
  // Rival walled village (stone).
  await evl(`window.__SC.discoverRival(0)`);
  console.log('rival walls:', JSON.stringify(await evl(
    'window.__SC.forceWalls(1, 2)')));
  await evl(`(function(){
    var s = window.__SC.state;
    var r = s.rivals[0];
    // Reveal the rival ring area (staging: scouts have seen it).
    var ring = window.SC.walls.of(s, 1).ring;
    for (var y = ring.y0 - 3; y <= ring.y1 + 3; y++)
      for (var x = ring.x0 - 3; x <= ring.x1 + 3; x++)
        if (x >= 0 && y >= 0 && x < s.map.w && y < s.map.h)
          s.explored[y * s.map.w + x] = 1;
    window.__SC.centerOn(r.x, ring.y1 - 8);
    window.__SC.cam.zoom = 0.5;
  })()`);
  await sleep(600);
  await shot('phone-rival-stone.png', 412, 915, 2);
  // Desktop walled village.
  await evl(`document.getElementById('btn-village').click()`);
  await evl(`window.__SC.cam.zoom = 0.55`);
  await sleep(500);
  await shot('desktop-walled.png', 1400, 900, 1);
  // King panel defence section present?
  const defence = await evl(
    `!!document.getElementById('defence-section')`);
  console.log('defence section in King panel:', defence);
  console.log('snapshot walls:', JSON.stringify(
    (await evl('window.__SC.snapshot()')).walls));
  if (errors.length) {
    console.log('CONSOLE ERRORS:', errors);
    process.exitCode = 1;
  } else console.log('zero console errors');
  chrome.kill();
}
main().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
