# SHRINE & CROWN — Stage 1 v1

A 2D top-down god simulation for the web browser. You are the god. You
watch over a small civilization — **you never control anyone directly.**
The king and his people run their own lives; later stages will let the
king pray at your shrine and ask your advice.

**Stage 1 of 6 is built: map, village, peasants gathering and building.**
Stages 2–6 are *not* built yet (see roadmap below); the code leaves clean
module seams for them and the in-game panels say so honestly.

## Play it

Open `index.html` (or `~/workspace/Shrine-and-Crown-Stage1-v1.html`) in any
browser — phone or desktop. It is one self-contained file: no server, no
CDN, no dependencies, works from `file://`.

- **Drag** to look around · **scroll / pinch** to zoom · **WASD / arrows** pan
- **Tap** a person or building to inspect them (inspect only — no orders)
- **People tab**: tap a name to follow them
- **⏸ / 1× / 2× / 4×** speed controls · **🌍 New** generates a new world
- `?seed=12345` in the URL reproduces a specific world (seed is shown in-game)

### What happens in Stage 1

- A 96×96-tile random map per seed: grass, fertile land, lakes + a river,
  sand shores, forests, stone / iron / gold deposits. The start is
  guaranteed survivable: a village clearing with forest, stone, fertile
  land and water within ~14 tiles. Iron and gold exist and can be
  *discovered* by scouts, but nobody mines them yet.
- **Fog of war**: unexplored is dark, explored-but-unseen is dimmed.
  Villagers and buildings reveal the world; scouts push the fog back.
  The minimap shows the known world.
- Starting village: **1 king, 5 named peasants, 1 town hall, 3 houses,
  1 shrine**, and **120 food / 80 wood / 40 stone**.
- Peasants choose jobs from need (stock targets): woodcutting, stone
  mining, foraging, farming, building, scouting, hauling to the town
  hall. A simple village planner queues a farm first, then a second farm
  and extra houses (capped in Stage 1, since population doesn't grow yet).
  Construction shows a ghost + scaffold + progress bar; finished farms
  yield food, houses raise the housing cap.
- People eat from the stores; an empty store slows them and the log warns.
  Day counter + clock, subtle day/night tint, path-wear dirt where they walk.
- The king wanders his village and sometimes stands at your shrine
  (placeholder behaviour — traits are Stage 2, prayer is Stage 3).
- Event log explains *why* things happened ("Wood is running low, so Wren
  switched to woodcutter work", "Magnus finished the house…").

## Roadmap (Cat's 6 stages)

1. ✅ **Map, village, peasants gathering and building** ← this build
2. ⬜ King AI and traits (3–5 random traits that visibly change behaviour)
3. ⬜ Shrine prayers and divine influence (advice, faith, being ignored)
4. ⬜ Happiness, rebellion and random events
5. ⬜ Rival villages, trade, alliances and war
6. ⬜ Balancing, saving/loading and polish

Not in Stage 1, by design: king traits/prayer/advice, peasant
happiness/loyalty/families/death, rebellion, events, rival villages,
save/load, iron/gold mining.

## Project layout

```
shrine-and-crown/
  index.html              ← built single-file game (open this)
  blender/make_sprites.py ← Blender code that models + renders all sprites
  assets/sprites/*.png    ← 13 transparent PNG sprites (355 KB total)
  src/
    config.js    tuning numbers, building defs, terrain/node codes
    rng.js       seeded RNG (mulberry32) + name pools
    mapgen.js    random map + survival guarantee at the start
    economy.js   game state, stockpiles, buildings, eating, day cycle, log
    ai.js        village planner, peasant task AI, king wander, fog, BFS paths
    render.js    Canvas2D: tiles, water, sprites, fog, minimap (browser only)
    ui.js        DOM panels: king / people / log / help, selection card
    main.js      boot, loop, camera + input, window.__SC test hooks
    style.css    phone-first UI
    template.html  page shell (build.py fills in CSS + JS)
  build.py       bundles src + sprites (base64) into index.html
  tests/
    test_stage1.js  Node tests for the pure-logic modules
    cdp_shots.js    headless-Chrome screenshots + console-error check
    cdp_interact.js headless pause/speed/new-world/tap-select checks
  shots/         verification screenshots
```

Modules are plain scripts on a `window.SC` namespace (no ES modules), so
bundling is simple concatenation and the pure-logic modules
(config/rng/mapgen/economy/ai) also load under Node for tests.
Stage seams are marked in comments: king traits/faith (economy.js, ai.js),
prayer state, peasant happiness/loyalty, rival villages reusing the planner.

## Rebuild

```bash
# 1) Sprites (only if you change the models) — Blender 4.5.2, Cycles CPU
~/workspace/blender/blender-4.5.2-linux-x64/blender -b --python blender/make_sprites.py
#    then trim transparent borders + optimise (PIL), e.g. crop to getbbox()

# 2) Bundle the single-file game (also writes ~/workspace/Shrine-and-Crown-Stage1-v1.html)
python3 build.py

# 3) Verify
node tests/test_stage1.js     # 44 checks: map guarantee x60 seeds, village, sim
node tests/cdp_shots.js 777   # headless Chrome: errors + phone/desktop shots
```

Sprites are simple low-poly models built in code (town hall, house, shrine,
round tree, pine, stone/iron/gold rocks, king, peasants in 3 tunic colours,
farm plot), rendered with an orthographic camera at ~52° elevation for a
2.5D top-down read, soft sun light, transparent background, ~256 px.

## Tuning notes

All numbers live in `src/config.js`. Current balance: a day is 90 s at 1×;
each person eats 7 food/day; gather trips carry 8 wood / 6 stone / 8 food
(farm harvest 12); the planner caps at 2 farms and 5 houses in Stage 1 so
the village settles into a steady state (stores full → scouting/resting)
instead of building forever. Verified over 4-day sims on 5 seeds and a
10-day run: food never spirals to zero, 4 buildings complete, no stuck
peasants. Trees are walkable (blocking every tree encloses villages);
water and rock deposits block movement.
