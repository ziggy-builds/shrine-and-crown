/* SHRINE & CROWN — v1.5 Living World tests: tiered events,
   faster population, unrest causes, merchant wagons, layout v2,
   hunting/fishing/stables/animals, mines over deposits, king
   plan/forecast, old-save migration. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
for (const m of ['config.js', 'rng.js', 'mapgen.js', 'king.js',
                 'research.js', 'people.js', 'prayer.js', 'events.js',
                 'rivals.js', 'walls.js', 'living.js', 'economy.js',
                 'ai.js', 'save.js', 'render.js'])
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', m), 'utf8'),
                      { filename: m });
let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? ' — ' + extra : '')); }
}
const DAY = SC.CFG.DAY_SECONDS;
function fresh(seed) {
  const s = SC.economy.createGame(seed);
  if (s.prayer) s.prayer.autoPray = 'first';
  return s;
}

console.log('— version + catalogue —');
{
  ok(SC.VERSION === 'SHRINE & CROWN — Stage 6 · v1.5 Living World',
     'version marker v1.5 Living World', SC.VERSION);
  const cat = SC.events.catalogue || {};
  const minor = Object.keys(cat).filter(k => cat[k].tier === 'minor');
  const major = Object.keys(cat).filter(k => cat[k].tier === 'major');
  const mega = Object.keys(cat).filter(k => cat[k].tier === 'mega');
  ok(minor.length >= 10, 'minor catalogue >= 10', minor.join(','));
  ok(major.length >= 12, 'major catalogue >= 12', major.join(','));
  ok(mega.length >= 7, 'mega catalogue >= 7', mega.join(','));
  ok(['great_plague', 'earthquake', 'comet_omen', 'warlord_horde',
      'royal_envoy', 'golden_age', 'long_winter', 'great_flood']
     .filter(k => mega.includes(k)).length >= 7,
     'named mega events present');
}

console.log('— forced events have real effects —');
{
  const s = fresh('living-events');
  SC.ai.fastForward(s, DAY * 3);
  const before = s.log.length;
  const r1 = SC.events.forceEvent(s, 'stray_dog');
  ok(r1 !== false && s.log.length > before, 'minor event fires + logs');
  const foodBefore = s.stock.food;
  SC.events.forceEvent(s, 'good_harvest');
  ok(s.stock.food >= foodBefore, 'major harvest does not remove food');
  const statsBefore = Object.assign({}, s.eventStats);
  SC.events.forceEvent(s, 'golden_age');
  ok((s.eventStats.mega || 0) > (statsBefore.mega || 0),
     'mega event counted in eventStats');
  ok(Array.isArray(s.unrestCauses), 'unrestCauses exposed for UI');
}

console.log('— animals exist, wander, stay capped —');
{
  const s = fresh('living-animals');
  SC.ai.fastForward(s, DAY * 4);
  const wild = s.living.animals.filter(a => a.owner === -1);
  ok(wild.length >= 12, 'wild animals present', String(wild.length));
  ok(s.living.animals.length <= 95, 'animal count capped',
     String(s.living.animals.length));
  const kinds = new Set(wild.map(a => a.kind));
  ok(kinds.size >= 3, 'multiple wild species', [...kinds].join(','));
  const a0 = wild[0];
  const x0 = a0.x, y0 = a0.y;
  SC.ai.fastForward(s, DAY);
  ok(s.living.animals.some(a => a.id === a0.id &&
     Math.hypot(a.x - x0, a.y - y0) > 4) || !s.living.animals
     .some(a => a.id === a0.id), 'animals move (or were hunted)');
}

console.log('— hunting + fishing income —');
{
  let hunted = 0, fished = 0;
  for (let i = 0; i < 3; i++) {
    const s = fresh('living-food-' + i);
    SC.ai.fastForward(s, DAY * 10);
    hunted += s.stats.hunted || 0;
    fished += s.stats.fished || 0;
  }
  ok(hunted > 0, 'hunters bring meat', String(hunted));
  ok(fished > 0, 'fishermen bring fish', String(fished));
}

console.log('— mines over deposits, no bare mining —');
{
  const s = fresh('living-mine');
  // Reveal the map so deposits are known, then decree a quarry.
  s.explored.fill(1); s.exploredCount = s.map.w * s.map.h;
  s.discovered.iron = true; s.discovered.gold = true;
  const site = SC.living.depositSite(s, 0, 'stone');
  ok(!!site, 'stone deposit site found', site && ('amt ' + site.amt));
  s.stock.wood = 400; s.stock.stone = 200;
  const okBuild = SC.king.buildingAvailable(s, 'quarry');
  ok(okBuild, 'quarry available with known deposit');
  SC.ai.fastForward(s, DAY * 12);
  const quarry = s.buildings.filter(b => b.type === 'quarry')[0];
  ok(!!quarry, 'king builds a quarry within 12 days',
     s.buildings.map(b => b.type).join(','));
  if (quarry) {
    ok(!!quarry.deposit && quarry.deposit.res === 'stone',
       'quarry carries its deposit reserve');
    ok(quarry.deposit.amt < quarry.deposit.maxAmt || !quarry.done,
       'deposit depletes as miners work',
       quarry.deposit.amt + '/' + quarry.deposit.maxAmt);
  }
  // No peasant task ever targets a bare stone/iron/gold node.
  let bare = 0;
  for (let i = 0; i < 2; i++) {
    const s2 = fresh('living-bare-' + i);
    for (let d = 0; d < 6; d++) {
      SC.ai.fastForward(s2, DAY);
      s2.peasants.forEach(p => {
        if (p.task && p.task.type === 'gather' &&
            ['stone', 'iron', 'gold'].includes(p.task.res)) bare++;
      });
    }
  }
  ok(bare === 0, 'no bare-rock mining tasks', String(bare));
}

console.log('— stables + livestock —');
{
  const s = fresh('living-stables');
  s.explored.fill(1); s.exploredCount = s.map.w * s.map.h;
  s.discovered.iron = true; s.discovered.gold = true;
  s.stock.wood = 600; s.stock.stone = 300; s.stock.food = 500;
  SC.ai.fastForward(s, DAY * 15);
  const types = s.buildings.filter(b => b.done).map(b => b.type);
  ok(types.includes('stables') || types.includes('quarry'),
     'village grows into v1.5 buildings', types.join(','));
  const livestock = s.living.animals.filter(a => a.owner === 0);
  ok(livestock.length >= 3, 'livestock gather near the village',
     livestock.map(a => a.kind).join(','));
  const fx = SC.buildings.effects(s, 0);
  ok(fx.cavalry >= 1 && fx.caravanSpeed >= 1 && fx.scoutSpeed >= 1,
     'stables effects wired (cavalry/wagon/scout)');
}

console.log('— merchant wagons —');
{
  const s = fresh('living-wagon');
  SC.ai.fastForward(s, DAY * 5);
  s.rivals[0].discovered = true;
  s.stock.food = 500; s.rivals[0].stock.wood = 400;
  const party = SC.rivals.doTrade
    ? SC.rivals.doTrade(s, 0, 1) : null;
  ok(!!party, 'trade spawns a party');
  if (party) {
    ok(party.wagon === true && party.kind === 'caravan',
       'caravan is a visible wagon');
    ok(party.cargo && party.cargo.amt > 0, 'wagon carries real cargo');
    const x0 = party.x, y0 = party.y;
    SC.ai.fastForward(s, DAY * 0.5);
    ok(Math.hypot(party.x - x0, party.y - y0) > 40 ||
       !s.diplomacy.parties.includes(party),
       'wagon travels the road');
  }
}

console.log('— layout v2 —');
{
  const s = fresh('living-layout');
  const layout = SC.ai.villageLayout(s, 0);
  ok(layout.lane && Object.keys(layout.lane).length > 40,
     'side lanes planned', String(Object.keys(layout.lane || {}).length));
  ok(layout.garden && Object.keys(layout.garden).length > 10,
     'garden plots planned');
  ok(Object.keys(layout.plaza).length > 10, 'civic plaza planned');
  // Buildings front streets/lanes/plaza and never overlap.
  SC.ai.fastForward(s, DAY * 12);
  const bs = s.buildings.filter(b => b.done);
  let overlap = 0;
  for (let i = 0; i < bs.length; i++)
    for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i], b = bs[j];
      if (a.x < b.x + b.w && a.x + a.w > b.x &&
          a.y < b.y + b.h && a.y + a.h > b.y) overlap++;
    }
  ok(overlap === 0, 'no building overlaps', String(overlap));
}

console.log('— king plan + forecast —');
{
  const s = fresh('living-plan');
  const plan = SC.king.computePlan(s);
  ok(Array.isArray(plan), 'plan is a step list');
  ok(s.king.forecast && s.king.forecast.foodDays > 0 &&
     s.king.forecast.headroom !== undefined,
     'forecast: food days + housing headroom');
  s.stock.food = 20;
  SC.king.computePlan(s);
  ok(s.king.forecast.foodDays < 1.5, 'forecast sees hunger coming',
     String(s.king.forecast.foodDays));
}

console.log('— population + unrest distributions (3 seeds x 25d) —');
{
  let pop = 0, peak = 0, survived = 0;
  for (let i = 0; i < 3; i++) {
    const s = fresh('bal' + (i + 1));
    s.prayer.autoPray = function (pr) {
      const pref = ['mercy', 'defence', 'wealth', 'growth',
                    'devotion', 'exploration', 'war'];
      for (const lean of pref) {
        const o = pr.options.filter(x => x.leaning === lean)[0];
        if (o) return o.index;
      }
      return 0;
    };
    let pk = 0;
    for (let d = 0; d < 25; d++) {
      SC.ai.fastForward(s, DAY);
      pk = Math.max(pk, s.village.unrest);
    }
    pop += SC.economy.population(s);
    peak += pk;
    survived += SC.economy.population(s) >= 4 ? 1 : 0;
  }
  console.log('    avg pop ' + (pop / 3).toFixed(1) +
              ' avg unrest peak ' + (peak / 3).toFixed(0));
  ok(pop / 3 >= 12.5, 'population grows faster than v1.4 (11.8)',
     (pop / 3).toFixed(1));
  ok(survived >= 2, 'villages survive', survived + '/3');
}

console.log('— old save migration —');
{
  const s = fresh('living-save');
  SC.ai.fastForward(s, DAY * 6);
  const json = SC.save.serializeToString(s);
  const back = SC.save.parseSaveString(json).state;
  ok(!!back && !!back.living && Array.isArray(back.living.animals),
     'save round-trips living state');
  ok(json.length < 400000, 'save size sane', String(json.length));
  // Simulate a v1.4 save: strip v1.5 fields.
  const raw = JSON.parse(json);
  const strip = (o) => {
    if (!o || typeof o !== 'object') return;
    delete o.living; delete o.eventStats; delete o.unrestCauses;
    Object.values(o).forEach(strip);
  };
  strip(raw);
  const old = SC.save.parseSaveString(JSON.stringify(raw)).state;
  ok(!!old && !!old.living, 'v1.4-style save loads with defaults');
  if (old) {
    old.prayer.autoPray = 'first';
    SC.ai.fastForward(old, DAY * 2);
    ok(old.living.animals.length > 0, 'animals repopulate old save');
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
