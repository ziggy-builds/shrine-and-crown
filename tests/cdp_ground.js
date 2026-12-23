#!/usr/bin/env node
/* v1.1.1 ground-contact verification: staged lineup on plain grass
   at phone size, zoomed so feet/shadow contact is unmistakable.
   Zero console errors required. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PORT = 9342;
const policy = path.join(process.env.HOME, 'workspace/devtests/webgl-policy.txt');
const sha = crypto.createHash('sha256').update(fs.readFileSync(policy)).digest('hex');
const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=/tmp/sc-chrome-ground',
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
      errors.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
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
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'file://' + path.join(ROOT, 'index.html') + '?seed=ground111' });
  await sleep(2500);
  console.log('version:', await evl('window.__SC.version'));
  await evl(`window.__SC.autoPray = 'silent'; window.__SC.fastForward(300)`);
  await evl(`var t=document.getElementById('sheet-toggle'); if(t) t.click();`);
  await evl(`document.getElementById('btn-pause').click()`);
  const staged = await evl(`(function(){
    var s = window.__SC.state, TILE = 32;
    var th = s.buildings.filter(b=>b.type==='townhall')[0];
    var cx = th.x, cy = th.y + 7; // open grass south of the village
    for (var y=cy-4;y<cy+5;y++) for (var x=cx-6;x<cx+7;x++) {
      if (x<0||y<0||x>=s.map.w||y>=s.map.h) continue;
      var i=y*s.map.w+x;
      s.explored[i]=1; s.visible[i]=1; s.map.node[i]=0;
      s.map.terrain[i]=0; s.wear[i]=0;
    }
    s.buildings = s.buildings.filter(b=>Math.abs(b.x-cx)>6||Math.abs(b.y-cy)>4);
    var treeI = (cy-1)*s.map.w + (cx+1);
    s.map.node[treeI]=1; s.map.nodeAmt[treeI]=40; // planted tree to chop
    var ps = s.peasants.filter(p=>!p.age||p.age>=14);
    while (ps.length < 8) { var c=JSON.parse(JSON.stringify(ps[0]));
      c.id=9100+ps.length; c.name='Extra'+ps.length; s.peasants.push(c); ps.push(c); }
    function place(p,dx,dy,task,job,extra){
      p.x=(cx+dx+0.5)*TILE; p.y=(cy+dy+0.5)*TILE; p.path=null;
      p.moving=false; p.task=task; p.job=job; p.carry=null;
      p.militia=false; p.sick=false; p.status=null; p.leaving=false;
      if (extra) Object.assign(p, extra);
    }
    place(ps[0],-2.7,-1.3,null,'Idle');
    place(ps[1],-1.35,-1.3,null,'Walking',{moving:true});
    place(ps[2], 0.0,-1.3,{type:'gather',phase:'work',res:'wood',tx:cx+1,ty:cy-1},'Woodcutter');
    place(ps[3], 1.35,-1.3,{type:'farm',phase:'work',res:'food'},'Farmer');
    place(ps[4],-2.7, 0.9,{type:'build',phase:'work'},'Builder');
    place(ps[5],-1.35, 0.9,null,'Resting');
    place(ps[6], 0.0, 0.9,{type:'guard',phase:'work'},'Soldier',{militia:true});
    place(ps[7], 1.35, 0.9,null,'Child',{age:6});
    s.king.x=(cx+2.7+0.5)*TILE; s.king.y=(cy+0.9+0.5)*TILE;
    s.king.moving=false; s.king.action='shrine'; s.king.actionPhase='wait';
    s.king.job='Praying at the shrine';
    if (s.prayer) s.prayer.phase='kneeling';
    window.__SC.centerOn(cx + 0.7, cy - 0.7);
    window.__SC.cam.zoom = 1.75;
    s.banner = null;
    return ps.slice(0,8).map(p=>p.job).join(',');
  })()`);
  await evl(`document.getElementById('toast').classList.add('hidden');
             document.getElementById('event-banner').classList.add('hidden');`);
  console.log('staged:', staged);
  await sleep(900);
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const dir = path.join(ROOT, 'shots', 'visual-v111');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'phone-ground-contact.png'),
                   Buffer.from(r.result.data, 'base64'));
  console.log('shot phone-ground-contact.png');
  console.log('console errors:', errors.length, errors.slice(0, 5));
  chrome.kill();
  process.exit(errors.length ? 1 : 0);
}
main().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
