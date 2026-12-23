#!/usr/bin/env node
/* v1.1 Visual verification: staged scenes at phone size + desktop,
   zero console errors. Scenes stage task states directly (visual only)
   so every job animation is in frame: chopper/miner/farmer/builder/
   hauler, king kneeling, rival village, battle. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PORT = 9341;
const policy = path.join(process.env.HOME, 'workspace/devtests/webgl-policy.txt');
const sha = crypto.createHash('sha256').update(fs.readFileSync(policy)).digest('hex');
const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=/tmp/sc-chrome-visual',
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
  async function shot(name, w, h, dsf) {
    await send('Emulation.setDeviceMetricsOverride',
      { width: w, height: h, deviceScaleFactor: dsf, mobile: w < 600 });
    await sleep(450);
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const dir = path.join(ROOT, 'shots', 'visual-v11');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.from(r.result.data, 'base64'));
    console.log('shot', name);
  }
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'file://' + path.join(ROOT, 'index.html') + '?seed=visual11' });
  await sleep(2500);
  console.log('version:', await evl('window.__SC.version'));
  await evl(`window.__SC.autoPray = 'silent'; window.__SC.fastForward(500)`);
  // Collapse the sheet so the village fills the phone screen.
  await evl(`var t=document.getElementById('sheet-toggle'); if(t) t.click();`);
  await sleep(400);

  await evl(`document.getElementById('btn-pause').click()`);
  // Stage every job in frame around the village centre.
  const staged = await evl(`(function(){
    var s = window.__SC.state, TILE = 32;
    var th = s.buildings.filter(b=>b.type==='townhall')[0];
    var farm = s.buildings.filter(b=>b.type==='farm')[0];
    var shrine = s.buildings.filter(b=>b.type==='shrine')[0];
    function nodeNear(kind, cx, cy){
      var best=null,bd=1e9;
      for(var y=0;y<s.map.h;y++)for(var x=0;x<s.map.w;x++){
        var i=y*s.map.w+x;
        if(s.map.node[i]!==kind) continue;
        var d=(x-cx)*(x-cx)+(y-cy)*(y-cy);
        if(d<bd){bd=d;best={x:x,y:y};}
      } return best;
    }
    // reveal around village for staging
    for(var y=th.y-9;y<th.y+10;y++)for(var x=th.x-9;x<th.x+10;x++)
      if(x>=0&&y>=0&&x<s.map.w&&y<s.map.h) s.explored[y*s.map.w+x]=1;
    // Plant a tree + rock in frame (staging only) so chop/mine read.
    function plant(kind,tx,ty){ var i=ty*s.map.w+tx;
      s.map.node[i]=kind; s.map.nodeAmt[i]=40; s.explored[i]=1;
      return {x:tx,y:ty}; }
    var tree=plant(1,th.x-4,th.y+4), rock=plant(3,th.x+5,th.y+4);
    var ps=s.peasants.filter(p=>!p.age||p.age>=14);
    while(ps.length<7){ var c=JSON.parse(JSON.stringify(ps[0]));
      c.id=9000+ps.length; c.name=['Berta','Cato','Dunstan'][ps.length-5]||'Extra';
      s.peasants.push(c); ps.push(c); }
    function place(p,tx,ty,task,job){
      p.x=(tx+0.5)*TILE; p.y=(ty+0.5)*TILE; p.path=null; p.moving=false;
      p.task=task; p.job=job; p.carry=null; p.waitT=99; p.workT=99;
    }
    if(ps[0]&&tree) place(ps[0],tree.x-1,tree.y,
      {type:'gather',phase:'work',res:'wood',tx:tree.x,ty:tree.y,label:'Chopping'},'Woodcutter');
    if(ps[1]&&rock) place(ps[1],rock.x-1,rock.y,
      {type:'gather',phase:'work',res:'stone',tx:rock.x,ty:rock.y,label:'Mining'},'Miner');
    if(ps[2]&&farm) place(ps[2],farm.x+1,farm.y+2,
      {type:'farm',phase:'work',buildingId:farm.id,res:'food',label:'Harvest'},'Farmer');
    // builder at a fresh house site
    var site=s.buildings.filter(b=>!b.done)[0];
    if(!site){ site={id:9999,type:'house',name:'House',x:th.x+4,y:th.y+3,w:2,h:2,
      done:false,progress:20,buildSeconds:42,hp:100}; s.buildings.push(site); }
    if(ps[3]) place(ps[3],site.x-1,site.y+1,
      {type:'build',phase:'work',buildingId:site.id,label:'Building'},'Builder');
    if(ps[4]){ place(ps[4],th.x-2,th.y+3,
      {type:'gather',phase:'haul',res:'wood',label:'Hauling'},'Hauler');
      ps[4].moving=true; ps[4].carry={res:'wood',amt:8}; }
    if(ps[5]){ ps[5].militia=true; place(ps[5],th.x+4,th.y-1,
      {type:'guard',phase:'work',label:'Guard'},'Soldier'); }
    window.__SC.centerOn(th.x+1, th.y+1);
    return {tree:tree,rock:rock,farm:!!farm,site:site.x+','+site.y,
            jobs:ps.slice(0,6).map(p=>p.job)};
  })()`);
  console.log('staged:', JSON.stringify(staged));
  await sleep(900); // let particles + frames run
  await shot('phone-village-work.png', 412, 915, 2);
  await sleep(700);
  await shot('phone-village-work2.png', 412, 915, 2);
  await shot('desktop-village.png', 1280, 800, 1);

  // King kneeling at the shrine.
  await evl(`(function(){ var s=window.__SC.state;
    var sh=s.buildings.filter(b=>b.type==='shrine')[0];
    s.king.x=(sh.x+1)*32; s.king.y=(sh.y+2.6)*32; s.king.moving=false;
    s.king.action='shrine'; s.king.actionPhase='wait';
    s.king.job='Praying at the shrine';
    if(s.prayer) s.prayer.phase='kneeling';
    window.__SC.centerOn(sh.x+1, sh.y+1); })()`);
  await send('Emulation.setDeviceMetricsOverride',
    { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await sleep(800);
  await shot('phone-king-praying.png', 412, 915, 2);
  await evl(`window.__SC.state.prayer.phase='none'`);

  // Rival village in banner colours.
  await evl(`window.__SC.discoverRival(0)`);
  const rv = await evl(`(function(){var r=window.__SC.state.rivals[0];
    var s=window.__SC.state;
    for(var y=r.y-8;y<r.y+9;y++)for(var x=r.x-8;x<r.x+9;x++)
      if(x>=0&&y>=0&&x<s.map.w&&y<s.map.h)s.explored[y*s.map.w+x]=1;
    window.__SC.centerOn(r.x,r.y); return {name:r.name,color:r.color};})()`);
  console.log('rival:', JSON.stringify(rv));
  await sleep(800);
  await shot('phone-rival-village.png', 412, 915, 2);

  // Battle: raiding party fighting at the town hall, militia defending.
  await evl(`(function(){ var s=window.__SC.state;
    var th=s.buildings.filter(b=>b.type==='townhall')[0];
    var units=[];
    for(var i=0;i<6;i++) units.push({id:9500+i,
      x:(th.x+3.6+(i%3)*0.85)*32, y:(th.y+2.4+Math.floor(i/3)*1.0)*32,
      hp:55+((i*13)%45), sprite:'peasant1', bob:i, facing:-1, moving:false});
    s.diplomacy.parties.push({kind:'raid',phase:'battling',from:1,to:0,
      color:s.rivals[0].color,x:units[0].x,y:units[0].y,units:units});
    s.peasants.slice(0,4).forEach(function(p,i){
      p.militia=true; p.job='Soldier';
      p.x=(th.x+2.2)*32; p.y=(th.y+2.4+i*0.85)*32;
      p.task={type:'guard',phase:'work',label:'Defending'}; p.moving=false;
    });
    window.__SC.centerOn(th.x+2, th.y+2); })()`);
  await sleep(900);
  await shot('phone-battle.png', 412, 915, 2);

  // Perf probe: render cost with a busy village (rAF deltas).
  await evl(`document.getElementById('btn-pause').click()`);
  const perfR = await send('Runtime.evaluate', { awaitPromise: true,
    returnByValue: true, expression: `new Promise(function(res){
    var frames=0,t0=performance.now();
    function f(){ frames++; if(performance.now()-t0<2000) requestAnimationFrame(f);
      else res({fps:Math.round(frames/((performance.now()-t0)/1000))}); }
    requestAnimationFrame(f); })`});
  console.log('perf (headless):',
    JSON.stringify(perfR.result && perfR.result.result && perfR.result.result.value));
  console.log('console errors:', errors.length, errors.slice(0,5));
  chrome.kill();
  process.exit(errors.length ? 1 : 0);
}
main().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
