# SHRINE & CROWN — Stage 6 · v1.6 Polish (complete)

A 2D top-down god simulation for the web browser. You are the god. You
watch over a small civilization — **you never control anyone directly.**
The king and his people run their own lives; when the king prays at
your shrine, you may offer counsel — or stay silent.

**All six stages are built.** Stage 6 (balancing, saving/loading,
research and polish) completes Cat's original specification on top of
the map/village, king AI and traits, shrine prayers, happiness and
rebellion, and rival villages with trade, alliances and war.

## Play it

Open `index.html` (or `~/workspace/Shrine-and-Crown-v1.6.html`) in
any browser — phone or desktop. It is one self-contained file: no
server, no CDN, no dependencies, works from `file://`.

On boot you get the title screen: **Continue** (if an autosave exists,
with day/king/population), or **New World** with an optional seed. A
new world never silently wipes the old one. `?seed=12345` in the URL
starts that specific world directly.

### Controls

- **Drag** to look around · **scroll / pinch** to zoom · **WASD / arrows** pan
- **Tap** a person, building, rival or caravan to inspect (inspect only)
- **Tap the minimap** to jump the camera · **👑 Follow** tracks the king ·
  **🏠 Village** jumps home
- **⏸ / 1× / 2× / 4×** speed · **Space** pauses · **1/2/4** set speed
- **💾 Save** opens save/load (below) · **🔊 Sound** toggles the synth
  (off by default) · **🌍 New** opens the title screen
- Tabs: **King** (traits, faith/trust, goals, decree, influence,
  research, saga, chronicle), **People**, **Rivals**, **Log**, **Help**

## How the game works

- **Map & village.** A **288×288-tile** random map per seed (v1.3:
  3× each dimension, 9× the area of the old 96×96): grass, fertile
  land, lakes + a river with sandy fords, sand shores, forests,
  stone/iron/gold deposits. People stand at true proportion to
  buildings (a person ≈ a house door; town hall ~4.6× a person).
  The start is guaranteed survivable (forest, stone, fertile
  land and water within ~28 tiles of the clearing). Fog of war;
  scouts push it back; minimap shows the known world. Old 96×96
  saves still load and play with their original geometry. Starting village: **1 king, 5 named
  peasants, 1 town hall, 3 houses, 1 shrine**, 120 food / 80 wood /
  40 stone.
- **The king rules by decree.** Born with **3–5 random traits** from 12
  (pious, stubborn, greedy, kind, warlike, cautious, paranoid,
  ambitious, lazy, industrious, generous, cruel); opposite pairs never
  co-occur; his epithet comes from his dominant trait. He scores
  decrees — build, stockpile, scout, mine, raise militia, rest, pray,
  **research** — by need × goal drives (Grow/Defend/Contentment) ×
  trait weights, and the log explains *why*. Traits move stockpile
  targets, pace, rest breaks, scout range, building caps and decision
  frequency, so kings visibly rule differently.
- **Prayers.** The king walks to your shrine and kneels — at his
  founding, in trouble, at great moments, at diplomatic turning
  points, and periodically for guidance. Time pauses; his words are
  voiced by his traits and grounded in real numbers. You get **4
  advice options** (Growth/Defence/Mercy/War/Devotion/Wealth/
  Exploration) plus **Stay silent**. He may follow, partly follow, or
  ignore you — scored from faith, trust in past counsel, and trait
  alignment, with the outcome explained. Followed counsel is judged
  after ~1 day; sustained counsel reshapes his traits (Mercy→Kind,
  War→Warlike, Devotion→Pious, Wealth→Greedy, Growth→Ambitious).
- **People.** Age (1 day = 1 year), personal traits, homes, families,
  needs, happiness and loyalty with named reasons. Adults pair up,
  children are born and grow up, travelers join, people die (old age,
  starvation, disease, battle) with grief and grave markers.
  Population cap 40.
- **Unrest & rebellion.** Complain → refuse work → leave → plot, with
  warning thresholds (25/45/65/82) in log, banner and King panel.
  Unrest ≥90 sustained means rebellion: the king is deposed and a new
  ruler with new traits takes the throne. Kings also age and die;
  succession is the same path. The game never ends.
- **Events.** Drought, harsh winter, disease, fire, bandits, good
  harvest, travelers, resource discoveries — roughly one every
  1.5–2.9 days, seasons every 4 days. Major events send the king to
  pray with event-specific counsel whose effects are real.
- **Rivals.** Three neighbouring villages with their own rulers
  (3–5 traits), banners, economies, buildings and visible villagers.
  Relations −100..100 across all four villages; trade caravans carry
  real goods, gifts warm relations, alliances promise mutual defence,
  tribute can buy peace, greedy allies may betray you, raids steal and
  flee, war armies battle with casualties and loot. **You cannot
  influence rivals. Only your king hears you** — at first contact,
  offers, war, betrayal and peace prayers. Iron/gold are mined once
  scouted; iron strengthens militia, gold is trade/tribute wealth.
  First 4 days are a grace: no raid/war on your young village.
- **Research (Stage 6).** The king also decides what to *learn*. Under
  a research decree a scholar studies at the town hall (theology: at
  the shrine); progress is kept if he changes his mind. Your counsel
  can point him at an art. Rival villages research too, in aggregate.
  Eight technologies, all with real effects:

  | Tech | Effect |
  |---|---|
  | 🌾 Crop Rotation | Farm yield +35% |
  | 🧱 Masonry | Building cost −20%, new buildings 130 hp |
  | ⚒️ Ironworking | Militia strength ×1.35 (needs iron discovered) |
  | 🌿 Herbalism | Disease shorter, spreads less, kills less |
  | 🗺️ Cartography | Sight +2 tiles, scouts 25% faster |
  | 📿 Theology | Faith/trust gains from shrine + good counsel up |
  | 🛤️ Trade Roads | Caravan payment +20% |
  | 🏯 Fortification | Watchtower strength up; palisade can be rebuilt in stone (v1.4) |

- **Buildings (v1.2).** Beyond house/farm/watchtower the king can now
  decree eight civic buildings (caps 1–2, mid-game costs, traits bend
  the choice — greedy→market/granary, warlike→barracks/smithy,
  kind→tavern/well, pious→library). Every effect is real:

  | Building | Cost | Cap | Effect |
  |---|---|---|---|
  | 🏚️ Granary | 60w 30s | 2 | Food soft-cap 240→+180 each; spoilage above cap halved per granary |
  | 🪚 Sawmill | 70w 20s | 1 | Wood hauls +30% village-wide |
  | ⚒️ Smithy | 50w 40s 10i | 1 | Militia strength +25%; stone/iron/gold hauls +25% (needs iron found) |
  | 🧺 Market | 60w 20s 3g | 1 | Trade payment +25%; +1 gold/day dues |
  | 🍺 Tavern | 70w 20s | 1 | Happiness +7, unrest eases, travelers likelier to join |
  | 🛡️ Barracks | 70w 40s | 1 | Militia cap +2, muster twice as fast, strength +8% |
  | 🪣 Well | 20w 40s | 2 | Disease ×0.65 each, fire save +25%, happiness +3 each |
  | 📖 Library | 55w 30s 4g | 1 | Research 45% faster (needs pop 8+) |

  Food above the soft cap spoils at 10%/day of the excess (early game
  unchanged: starting food is 120). Rival villages build them too,
  with the same effects on their economy/strength/happiness/research.
  Your counsel can point at a missing building in calm prayers; crisis
  prayers stay on-crisis. The King tab lists every building owned,
  its effect, cost, and the king's next likely build.
- **Village planner (v1.2).** Buildings are sited by a zoned planner,
  not scattered: town hall + shrine anchor the centre, a plaza is kept
  clear in front of the town hall, a main street runs north–south with
  an east–west cross street (drawn as dirt streets with door paths).
  Civic buildings (market/tavern/library/granary) hug the centre,
  houses cluster in a neighbourhood with the well central to them,
  farms form contiguous fields on fertile land at the edge, the
  sawmill sits at the forest edge, and smithy/barracks/watchtower
  guard the perimeter. Buildings front onto streets where they can,
  keep a 1-tile alley gap, align into blocks, and expansion grows
  outward in rings. Rival towns use the same planner. Existing
  buildings from old saves never move.
- **Walls & defences (v1.4).** The king may decree **“Raise the
  palisade”**: builders ring the village core (town hall, shrine,
  houses, civic buildings) in pointed timber, segment by segment —
  1 wood per segment, 4 per gate, pay-as-you-go. Farms and the
  sawmill stay outside the ring; gates stand where the main/cross
  streets exit, and villagers/caravans/travelers path through them
  freely. Wall tiles genuinely block movement. Raiders and armies
  cannot path through an intact ring: they **besiege the nearest
  gate** (palisade wall 70 hp, gate 110) while defenders shoot from
  the wall — hold and they flee with no loot; breach and the battle
  is fought at the gap with a defender bonus, loot as normal. An
  unfinished ring has real gaps. **🏯 Fortification** research
  unlocks **stone walls** (180/240 hp, fireproof, 1 stone + 1 wood
  per segment). Outgrown rings can be **extended**: a larger ring
  rises outside the old, which guards until the new one closes
  (old material reused, nobody trapped). Fire scorches nearby
  palisade; cracked segments show damage; repair is a decree, and
  a breached ring left a day is patched anyway. Bandits steal far
  less from a walled village; people feel safer (+10/+14 safety).
  Warlike/paranoid/cautious kings wall early, kind/lazy kings wait
  for a scare; recent raids raise urgency. Rival villages wall
  themselves the same way (aggregate building, planner ring,
  strength includes walls) and your raids besiege them too. Army/
  war prayers can counsel **man the walls** (timed defence bonus,
  militia to the gate), **sally out**, **repair**, or **raise a
  palisade** in haste. The King tab has a Defences section (tier,
  ring %, gate hp, next defence weighed); the minimap draws rings.
  Balance (10 seeds × 25 days, sensible counsel): pop 11.5, food 239,
  happiness 83, prayers 1.04/day, survival 10/10, 9/10 villages
  walled by day 25 (5 intact, 1 stone), rivals walled 20/30.
  Forced raids (6 seeds each): no walls + 2 militia → avg loot 114,
  4 deaths; palisade + 2 militia → loot 0, 0 deaths (all sieges
  held); palisade, no militia → loot 21, 1 breach.
- **Living world (v1.5).** Events come in three tiers: **minor**
  everyday moments (lost sheep, a bard, a stray dog, a wedding
  feast — roughly daily), **major** troubles and blessings
  (drought, flood, wolf pack, market fair, pilgrims, mine
  cave-in — every 2–3 days), and rare **mega** events (Great
  Plague, Earthquake, Comet Omen, Warlord Horde, Royal Envoy,
  Golden Age, Long Winter, Great Flood — at most one at a time,
  never before day 6) that send the king to pray. Rivals are hit
  too, as rumours. Population grows noticeably faster (births,
  travelers, maturation) and unrest is rebalanced: sensible rule
  sees occasional grumbling with named causes in the King tab,
  rebellion needs sustained misery. Trade arrives as a visible
  **merchant wagon** (horse, driver, loaded goods, origin banner)
  rolling through the gates; unguarded wagons can be waylaid.
  Towns grow by **layout v2**: main street, side lanes, garden
  plots, civic plaza, industrial edge. **Deer/rabbits/boar**
  wander and flee, **hunters** stalk them, **fishermen** work the
  shore (a **dock** doubles the catch), wolves menace travelers.
  **Stables** bring horses (faster scouts/wagons, cavalry) and
  sheep/cows/chickens trickle milk/eggs/wool — raiders may drive
  them off. **Stone/iron/gold need a quarry/mine built over the
  deposit** — no more scratching bare rock; seams deplete and
  cave-ins happen. The king keeps a **project plan + forecast**
  (King tab: "houses before the crunch → quarry → smithy → stone
  walls"), peasants keep their trade instead of thrashing, and
  rivals remember grudges and trade dependence, raiding the
  weak and breached.
- **Saga.** The King tab keeps the story so far: reigns, births/deaths,
  wars won/lost, trades, counsel followed/half/ignored/silence,
  influence axes, explored %.

## Saving & loading

Tap **💾 Save** (≤2 taps from anywhere):

- **Autosave** every ~30 seconds, each dawn, and when you leave/hide
  the page. On return: Continue vs New World, never a silent wipe.
- **3 manual slots** with day/king/pop/date summaries; save/load/delete
  with two-tap confirm on overwrite/delete.
- **Export** downloads a `.json` save file; **Import** loads one from
  file or pasted text, with friendly errors for corrupt or
  wrong-version files. **Honest note:** some phone file viewers do not
  persist browser storage between visits — the exported `.json` is the
  guaranteed way to keep a world. The save panel shows a status line
  saying whether browser storage is working.
- **Mid-prayer saves restore the open prayer card exactly**; the sim
  stays paused until you answer.
- Schema (versioned): `{saveVersion, gameVersion, savedAt, seed, day,
  summary, rngState, camera, state}` — the full world (map tiles +
  resource amounts, fog, buildings, people with family links by id,
  king, stock incl. iron/gold, rivals, relations, wars/parties,
  events, prayer history + pending judgements, chronicle, log,
  research, sim time/season). Typed arrays are base64-packed (node
  amounts/wear quantized to bytes). Typical size **~130 KB**. Loading
  restores the exact RNG stream position, so a loaded world continues
  deterministically.

## Balance (Stage 6 harness)

10 seeds × 25 days, sensible-counsel god and a silence run, before
(Stage 5 numbers) vs after Stage 6 tuning. Averages:

| Metric | Before (sensible) | After (sensible) | After (silence) |
|---|---|---|---|
| Population | 13.3 | 10.5 | 11.4 |
| Food / wood / stone | 360 / 226 / 182 | 257 / 165 / 118 | 263 / 191 / 134 |
| Iron / gold | 48 / 39 | 42 / 29 | 41 / 28 |
| Happiness / unrest | 80 / 0 | 80 / 1 | 74 / 9 |
| Rebellions (total) | 2 | 2 | 4 |
| Prayers/day | 1.35 | 1.01 | 1.04 |
| Events | 10.6 | 10.5 | 10.9 |
| Trades | 33.4 | 20.2 | 21.4 |
| Alliances | 2.0 | 1.0 | 0.1 |
| Raids / wars | 1.2 / 0.4 | 1.4 / 0.5 | 1.3 / 0.8 |
| Techs known (of 8) | — | 4.2 | 7.1 |
| Survival (pop ≥6) | 10/10 | 10/10 | 10/10 |

Numbers changed, each for a measured reason: prayer cooldown
63s→90s, periodic interval 1.35/1.8/2.6d→2.2/2.7/3.7d, crisis gap
35s→55s (1.35 prayers/day was spam); rival decision interval
0.8–1.6d→1.05–2.0d, trade pair-cooldown 2.4d→4.4d, caravan size
28%→22% of stock (33 trades/25d + hoarding); stock-target scaling
food pop/7→pop/8, wood/stone pop/9→pop/11 with lower caps (runaway
stores). Also fixed: queued diplomacy prayers could starve behind
ordinary triggers — crises now jump the queue and ordinary triggers
yield to it. Research pace was tuned so a typical king knows ~4 of 8
arts by day 25 (lazy kings may know none; that is who they are).

## Known limits (honest)

- Rival villages run a lighter aggregate economy (5 visible agents +
  ruler each; no individual rival families/needs at player depth).
- No permanent conquest: a village can be mauled, but its town hall
  stands and a remnant always survives. Population floors hold.
- Balance is tuned headless (10 seeds × 25 days); on-device feel is
  Cat's verdict. Happiness runs high under kind/generous/pious kings
  by design. A chaotic god can still wreck the village with bad
  counsel — floors prevent permanent wipeout.
- localStorage persistence depends on the viewer (see Saving).
- Sound is a tiny synth, off by default; no music.
- Walls (v1.4): gates are walkable for friendlies by design (the
  king bars them in fiction; hostile parties are intercepted into
  a siege instead of pathing through). A far watchtower stays an
  outpost outside the ring. Corner sprites are L-shaped posts on
  diagonal ring steps. Rival wall building is aggregate (segments
  appear over time, no rival builders).

## Roadmap (Cat's 6 stages) — complete

1. ✅ Map, village, peasants gathering and building
2. ✅ King AI and traits
3. ✅ Shrine prayers and divine influence
4. ✅ Happiness, rebellion and events
5. ✅ Rival villages, trade, alliances and war
6. ✅ Balancing, saving/loading, research and polish
7. ✅ **v1.1 Visual** — animated KayKit characters visibly doing their
   jobs (chop/mine/harvest/build/carry/fight/pray), toon+outline world
   restyle, work particles
8. ✅ **v1.2 Buildings** — 8 new buildable buildings + zoned village
   planner (plaza, main street, neighbourhoods)
9. ✅ **v1.3 Scale** — realistic proportions (person ≈ door, doubled
   building footprints), 288×288 map, A* pathfinding + spatial
   search, RLE-compressed saves, old saves still load
10. ✅ **v1.4 Walls** — palisade→stone ring, street gates, sieges,
    breaches, repairs, extensions, rival walls
11. ✅ **v1.5 Living World** — tiered events (minor/major/mega),
    faster population + rebalanced unrest, visible merchant
    wagons, town-layout v2 (lanes/gardens/districts), hunting/
    fishing/stables/animals, mines built over deposits, king
    project plan + forecast, rival memory
12. ✅ **v1.6 Polish** — phone HUD fit (badge/toast/controls),
    paved plaza + cobbled streets with edge stones/jetty ends,
    market stalls, banner poles + night lamps, chimney smoke,
    gate banners, birds, seasons on the land (autumn/snow/
    blossom/rain), bigger animals, label declutter; decree-
    lottery fixes so quarries/mines actually happen (10/8/8 of
    10 sensible villages, was 9/6/1), smithy deadlock and gold-
    mine gating fixed, two critical bugs fixed (unstuck teleport
    dropped peasants in the sea; builder recruited to militia
    froze construction) ← this build

## Project layout

```
shrine-and-crown/
  index.html              ← built single-file game (open this)
  blender/make_characters.py ← KayKit rig → animated sprite sheets
  blender/make_world.py   ← Blender models → building/nature sprites
  blender/make_walls.py   ← Blender models → palisade/stone wall sprites
  blender/make_sprites.py ← original Stage 1 sprite script (superseded)
  assets/sprites/*.png    ← 35 PNGs: 32 world/wall sprites + char/king/militia sheets
  assets/kaykit/LICENSE.txt ← KayKit CC0 license (see CREDITS.md)
  src/
    config.js    tuning numbers, building defs, terrain/node codes
    rng.js       seeded RNG (mulberry32, state save/restore) + name pools
    mapgen.js    random map + survival guarantee + rival sites
    king.js      traits, king generation, goals/mood/faith, decree brain
    research.js  8 technologies, scholar study, rival aggregate research
    people.js    ages/traits/families, happiness/loyalty, unrest, succession
    prayer.js    prayer triggers, counsel, compliance, trust, shaping
    events.js    random events, seasons, event counsel + effects
    rivals.js    rival villages, diplomacy, caravans, raids, war, militia, sieges
    walls.js     v1.4 ring geometry, projects, damage/breach, rival walls
    living.js    v1.5 wild/livestock animals, hunting/fishing, mine sites
    economy.js   game state, stockpiles, buildings, eating, day cycle, log
    ai.js        decree execution, peasant task AI, king movement, fog, A*
    save.js      versioned save schema, slots/autosave, export/import
    sound.js     WebAudio synth (prayer/decree/event/battle/birth/death)
    render.js    Canvas2D: animated sheets, particles, fog, minimap
    ui.js        DOM panels, prayer card, start/save screens, saga
    main.js      boot/continue flow, loop, camera + input, __SC hooks
    style.css    phone-first UI (412px, big tap targets)
    template.html  page shell (build.py fills in CSS + JS)
  build.py       bundles src + sprites (base64) into index.html
  tests/
    test_stage1.js  map/village/sim
    test_stage2.js  1000 kings, trait divergence, decree log
    test_stage3.js  prayer triggers, compliance rates, shaping
    test_stage4.js  growth, kind-vs-cruel, ladder, rebellion, events
    test_stage5.js  placement, growth, diplomacy, war, long sims
    test_stage6.js  save round-trip, research effects, balance harness
    test_visual.js  animation mapping, frame clock, sheets, v1.0 saves
    test_buildings.js 8 buildings, planner zoning, effects, balance
    test_scale.js   288 map, proportions, perf bounds, old-save fixture
    test_walls.js   ring geometry, pathing, siege/breach/repair, rivals
    balance_walls.js 10 seeds x 25 days + forced raid comparison
    test_living.js v1.5 events/pop/unrest/wagons/layout/animals/mines/plan
    balance_living.js 10x25 sensible/silence/cruel vs v1.4
    test_polish.js  v1.6 HUD/animals/log tiers/decree fixes/bugs
    balance_polish.js 10x25 curves sensible/silence/cruel vs v1.5
    cdp_polish.js   before/after phone screenshots + fps probe
    cdp_living.js  wagon/village/hunter/mine/mega/layout screenshots
    cdp_walls.js    walled village / gate raid / rival screenshots
    cdp_scale.js    default/grown/region/world screenshots + fps
    cdp_buildings.js  grown-village + King-panel screenshots
    cdp_visual.js   staged job/battle/rival scenes at phone size
    cdp_shots.js    headless-Chrome screenshots + console-error check
    cdp_interact.js headless UI taps incl. save/load + reload-continue
  shots/         verification screenshots
```

Modules are plain scripts on a `window.SC` namespace (no ES modules);
the pure-logic modules also load under Node for tests. Heights are set
from JS at runtime and layout-viewport measures only, per Cat's
Android file viewer.

## Rebuild & verify

```bash
python3 build.py   # also writes ~/workspace/Shrine-and-Crown-v1.6.html
node tests/test_stage1.js   # 44 checks
node tests/test_stage2.js   # 21 checks
node tests/test_stage3.js   # 29 checks
node tests/test_stage4.js   # 58 checks
node tests/test_stage5.js   # 61 checks
node tests/test_stage6.js   # save/research/balance (10 seeds x 25 days x2)
node tests/cdp_interact.js  # UI taps: prayer, save/load, reload-continue
node tests/cdp_shots.js 222 # phone/desktop screenshots, zero console errors
```

## v1.1 Visual

Characters are **KayKit Adventurers** models (Kay Lousberg, **CC0** —
see `CREDITS.md`) rendered in Blender (Cycles Toon BSDF + Freestyle
outline, orthographic ~52°) into 8-frame sprite sheets: idle, walk,
carry, chop, mine, harvest, build, fight, rest, pray — plus a crowned
king sheet and a spear-and-shield militia sheet. Tunic colours are
hue-rotated at runtime (our people in red/blue/green/brown, rivals in
their banner colour, newcomers in teal). Animation is chosen from the
real task state in `render.js` (`animFor`), frames run on a sim clock
that freezes when paused and caps at 1.7× so 4× speed doesn't strobe,
and work throws particles (wood chips, stone sparks, grain, hammer
dust) with trees shaking under the axe. Buildings/trees/rocks/farm
were re-rendered in the same toon+outline style
(`blender/make_world.py`); terrain gained grass tufts, flowers,
bushes, worn paths and animated water shimmer. v1.0 saves load
unchanged (visual-only change, save schema untouched).
