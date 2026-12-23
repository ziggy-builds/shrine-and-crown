#!/usr/bin/env node
/* v1.3 Scale verification: phone default zoom (people vs doors),
   grown village streets, zoomed-out region + whole 288 world,
   desktop, fps probe.
   Zero console errors required. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PORT = 9344;
const policy = path.join(process.env.HOME, 'workspace/devtests/webgl-policy.txt');
const sha = crypto.createHash('sha256').update(fs.readFileSync(policy)).digest('hex');
const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=/tmp/sc-chrome-scale',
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
    await sleep(500);
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const dir = path.join(ROOT, 'shots', 'visual-v13');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.from(r.result.data, 'base64'));
    console.log('shot', name);
  }
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate',
    { url: 'file://' + path.join(ROOT, 'index.html') + '?seed=bal2' });
  await sleep(2500);
  console.log('version:', await evl('window.__SC.version'));
  await evl(`window.__SC.autoPray = function(pr){
    var pref=['mercy','defence','wealth','growth','devotion','exploration','war'];
    for (var i=0;i<pref.length;i++){
      var o=pr.options.filter(function(x){return x.leaning===pref[i];})[0];
      if(o) return o.index;
    } return 0; };`);
  // Day ~3 village at DEFAULT zoom: people vs doors proportion.
  await evl('window.__SC.fastForward(2 * 90)');
  await evl(`document.getElementById('btn-pause').click()`);
  await evl(`var t=document.getElementById('sheet-toggle'); if(t) t.click();`);
  await evl(`document.getElementById('btn-village').click()`);
  await sleep(600);
  console.log('default zoom:', await evl('window.__SC.cam.zoom'));
  await shot('phone-default.png', 412, 915, 2);
  // Grow to day ~18, complete building set via planner, streets shot.
  await evl(`document.getElementById('btn-pause').click()`);
  await evl('window.__SC.fastForward(16 * 90)');
  const staged = await evl(`(function(){
    var s = window.__SC.state;
    var added = [];
    window.SC.CFG.NEW_BUILDINGS.forEach(function(t){
      if (!s.buildings.some(function(b){return b.type===t;})) {
        var site = window.SC.ai.planSite(s, 0, t);
        if (site) { window.SC.economy.addBuilding(s, t, site.x, site.y, true);
                    added.push(t); }
      }
    });
    var th = s.buildings.filter(function(b){return b.type==='townhall';})[0];
    for (var y=th.y-24;y<th.y+28;y++) for (var x=th.x-24;x<th.x+26;x++)
      if (x>=0&&y>=0&&x<s.map.w&&y<s.map.h) s.explored[y*s.map.w+x]=1;
    s.exploredCount = s.explored.reduce(function(a,v){return a+v;},0);
    window.SC.economy.rebuildBlocked(s);
    return { day: s.day, pop: s.peasants.length, added: added,
             buildings: s.buildings.map(function(b){return b.type;}) };
  })()`);
  console.log('staged:', JSON.stringify(staged));
  await evl(`document.getElementById('btn-pause').click()`);
  await evl(`document.getElementById('btn-village').click()`);
  await evl('window.__SC.cam.zoom *= 0.72');
  await sleep(600);
  await shot('phone-grown.png', 412, 915, 2);
  // Zoomed-out region: fog + bigger world.
  await evl('window.__SC.cam.zoom = 0.16');
  await sleep(600);
  await shot('phone-region.png', 412, 915, 2);
  // Whole 288x288 world.
  await evl('window.__SC.cam.zoom = 0.045');
  await evl(`window.__SC.centerOn(144, 144)`);
  await sleep(600);
  await shot('phone-world.png', 412, 915, 2);
  // FPS probe at default-ish zoom, sim running.
  await evl(`document.getElementById('btn-village').click()`);
  await evl(`document.getElementById('btn-pause').click()`);
  const fps = await evl(`new Promise(function(res){
    var frames = 0, t0 = performance.now();
    function loop(){ frames++;
      if (performance.now() - t0 < 2000) requestAnimationFrame(loop);
      else res(Math.round(frames / ((performance.now() - t0) / 1000))); }
    requestAnimationFrame(loop);
  })`);
  console.log('fps probe (headless, software canvas):', fps);
  await evl(`document.getElementById('btn-pause').click()`);
  await shot('desktop-village.png', 1280, 800, 1);
  console.log('console errors:', errors.length, errors.join(' | '));
  chrome.kill();
  process.exit(errors.length ? 1 : 0);
}
main().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
