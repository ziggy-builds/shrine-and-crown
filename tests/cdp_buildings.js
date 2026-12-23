#!/usr/bin/env node
/* v1.2 Buildings verification: grown village (day ~18, planner-sited
   new buildings) at phone size, King-panel buildings list, desktop.
   Zero console errors required. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PORT = 9343;
const policy = path.join(process.env.HOME, 'workspace/devtests/webgl-policy.txt');
const sha = crypto.createHash('sha256').update(fs.readFileSync(policy)).digest('hex');
const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=/tmp/sc-chrome-buildings',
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
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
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
    const dir = path.join(ROOT, 'shots', 'visual-v12');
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
  // Grow a real village for ~18 days under sensible counsel.
  await evl(`window.__SC.autoPray = function(pr){
    var pref=['mercy','defence','wealth','growth','devotion','exploration','war'];
    for (var i=0;i<pref.length;i++){
      var o=pr.options.filter(function(x){return x.leaning===pref[i];})[0];
      if(o) return o.index;
    } return 0; };`);
  await evl('window.__SC.fastForward(18 * 90)');
  // Complete the set through the planner itself (same siting logic the
  // king uses) so every new building is in frame for the visual check.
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
    for (var y=th.y-11;y<th.y+13;y++) for (var x=th.x-11;x<th.x+12;x++)
      if (x>=0&&y>=0&&x<s.map.w&&y<s.map.h) s.explored[y*s.map.w+x]=1;
    window.SC.economy.rebuildBlocked(s);
    return { day: s.day, pop: s.peasants.length, added: added,
             buildings: s.buildings.map(function(b){return b.type;}) };
  })()`);
  console.log('staged:', JSON.stringify(staged));
  await evl(`document.getElementById('btn-pause').click()`);
  await evl(`var t=document.getElementById('sheet-toggle'); if(t) t.click();`);
  await evl(`window.__SC.centerOnVillage ? window.__SC.centerOnVillage() :
             document.getElementById('btn-village').click()`);
  await evl('window.__SC.cam.zoom *= 0.8');
  await sleep(600);
  await shot('phone-village.png', 412, 915, 2);
  // King panel with the buildings list.
  await evl(`var t=document.getElementById('sheet-toggle'); if(t) t.click();`);
  await evl(`document.querySelector('[data-tab="king"]').click()`);
  await sleep(600);
  await evl(`(function(){ var el=document.getElementById('sheet-body');
    var target=document.getElementById('buildings-section');
    if(el&&target) el.scrollTop = target.offsetTop - 10;
    else if(el) el.scrollTop = 1400; })()`);
  await sleep(400);
  await shot('phone-king-panel.png', 412, 915, 2);
  // Desktop village.
  await evl(`var t=document.getElementById('sheet-toggle'); if(t) t.click();`);
  await shot('desktop-village.png', 1280, 800, 1);
  console.log('console errors:', errors.length, errors.join(' | '));
  chrome.kill();
  process.exit(errors.length ? 1 : 0);
}
main().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
