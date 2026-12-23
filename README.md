# SHRINE & CROWN — Stage 3 v1

A 2D top-down god simulation for the web browser. You are the god. You
watch over a small civilization — **you never control anyone directly.**
The king and his people run their own lives; when the king prays at
your shrine, you may offer counsel — or stay silent.

**Stage 3 of 6 is built: shrine prayers and divine influence** (on top
of Stage 1's map/village and Stage 2's king AI and traits). Stages
4–6 are *not* built yet (see
roadmap below); the code leaves clean module seams for them and the
in-game panels say so honestly.

## Play it

Open `index.html` (or `~/workspace/Shrine-and-Crown-Stage3-v1.html`) in any
browser — phone or desktop. It is one self-contained file: no server, no
CDN, no dependencies, works from `file://`.

- **Drag** to look around · **scroll / pinch** to zoom · **WASD / arrows** pan
- **Tap** a person or building to inspect them (inspect only — no orders)
- **People tab**: tap a name to follow them
- **⏸ / 1× / 2× / 4×** speed controls · **🌍 New** generates a new world
- `?seed=12345` in the URL reproduces a specific world (seed is shown in-game)

### What happens in Stage 3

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
- **The king rules by decree.** Every king is born with **3–5 random
  traits** from a pool of 12 (pious, stubborn, greedy, kind, warlike,
  cautious, paranoid, ambitious, lazy, industrious, generous, cruel);
  opposite pairs (kind/cruel, greedy/generous, lazy/industrious,
  cautious/ambitious) never co-occur. His epithet comes from his dominant
  trait ("the Iron-Fisted", "the Gilded"…). Same seed = same king.
- On a decision tick he scores candidate decrees — build farm/house,
  fortify (watchtower), stockpile food/wood/stone, scout, rest &
  celebrate, pray at the shrine — by **need × goal drives (Grow / Defend /
  Contentment) × trait weights**, and the log explains *why*. Peasant job
  assignment follows the decree: a greedy king's people hoard stone, a
  kind king's people rest, a paranoid king raises watchtowers (which push
  back the fog) and scouts constantly, a lazy king barely decrees at all.
  Trait modifiers also move stockpile targets, work pace, rest breaks,
  scout range, building caps and decision frequency.
- The King panel shows trait chips (tap for what each does), mood with a
  reason, **faith in you**, **trust in your counsel**, the three goal
  bars, current decree + why, shrine visits, your **influence axes**
  (Mercy / War / Devotion / Wealth / Growth) and the counsel history.
  The current decree also sits in the top bar.
- **Prayers (Stage 3).** The king walks to your shrine and kneels —
  at his founding (early day 1), in trouble (food low, housing full,
  a worried/furious mood, full stores, a drifting village), at great
  moments (first farm/watchtower, iron/gold discovered, housing
  milestone), and periodically for guidance (pious kings more often).
  Minimum ~0.7 in-game day between prayers; a food crisis can break
  the cooldown. Time pauses ("time holds its breath") and the prayer
  card shows his words — voiced by his traits, grounded in real
  numbers — plus **4 advice options** (tagged 🌾 Growth / 🛡️ Defence /
  💛 Mercy / ⚔️ War / 🙏 Devotion / 🪙 Wealth / 🧭 Exploration, each
  forcing a real decree) and **Stay silent**.
- He may **follow** (decree held ~0.6 day), **partly follow** (brief,
  half-hearted), or **ignore** you (his own brain decrees instead),
  scored transparently from faith, trust in past counsel, trait
  alignment with the advice, pious/stubborn adjustments and a little
  chance — the outcome card and log explain why. Silence leaves him
  to decide alone (a pious king feels unheard; a stubborn one shrugs).
- **Track record:** followed counsel is judged after ~1 in-game day on
  the metric it targeted (food, housing, buildings, explored tiles…).
  "Your counsel bore fruit" raises trust/faith; soured counsel lowers
  them, with the numbers in the log.
- **Shaping:** followed counsel adds influence points (12 follow /
  6 partly). At 36 on an axis he changes: Mercy → gains Kind (loses
  Cruel), War → Warlike, Devotion → Pious (+faith), Wealth → Greedy
  (loses Generous), Growth → Ambitious (loses Cautious). Announced in
  log + outcome; epithet follows; opposite pairs never violated;
  traits capped at 6. Three followed counsels minimum — no mind control.
- Peasants work the decree: woodcutting, stone mining, foraging, farming,
  building, scouting, hauling, resting. Construction shows a ghost +
  scaffold + progress bar; finished farms yield food, houses raise the
  housing cap, watchtowers extend vision.
- People eat from the stores; an empty store slows them and the log warns.
  Day counter + clock, subtle day/night tint, path-wear dirt where they walk.
- The king walks his realm by nature: pious kings pray, warlike kings
  patrol, ambitious kings inspect building sites, lazy kings nap.
- Event log explains *why* things happened ("Wood is running low, so Wren
  switched to woodcutter work", "Magnus finished the house…").

## Roadmap (Cat's 6 stages)

1. ✅ **Map, village, peasants gathering and building**
2. ✅ **King AI and traits** (3–5 random traits that visibly change behaviour)
3. ✅ **Shrine prayers and divine influence** (advice, faith, being ignored) ← this build
4. ⬜ Happiness, rebellion and random events
5. ⬜ Rival villages, trade, alliances and war
6. ⬜ Balancing, saving/loading and polish

Not in Stage 3, by design: peasant
happiness/loyalty/families/death, rebellion, events, rival villages,
research/trade/war decrees (no systems behind them yet), save/load,
iron/gold mining.

## Project layout

```
shrine-and-crown/
  index.html              ← built single-file game (open this)
  blender/make_sprites.py ← Blender code that models + renders all sprites
  assets/sprites/*.png    ← 14 transparent PNG sprites (374 KB total)
  src/
    config.js    tuning numbers, building defs, terrain/node codes
    rng.js       seeded RNG (mulberry32) + name pools
    mapgen.js    random map + survival guarantee at the start
    king.js      traits, king generation, goals/mood/faith, decree brain
    prayer.js    prayer triggers, counsel options, compliance, trust, shaping
    economy.js   game state, stockpiles, buildings, eating, day cycle, log
    ai.js        decree execution, peasant task AI, king movement, fog, BFS
    render.js    Canvas2D: tiles, water, sprites, fog, minimap (browser only)
    ui.js        DOM panels: king / people / log / help, selection card
    main.js      boot, loop, camera + input, window.__SC test hooks
    style.css    phone-first UI
    template.html  page shell (build.py fills in CSS + JS)
  build.py       bundles src + sprites (base64) into index.html
  tests/
    test_stage1.js  Node tests: map/village/sim (Stage 1, still passing)
    test_stage2.js  Node tests: 1000 kings, trait divergence, decree log
    test_stage3.js  Node tests: prayer triggers, compliance rates, shaping
    cdp_shots.js    headless-Chrome screenshots + console-error check
    cdp_interact.js headless pause/speed/new-world/tap-select checks
  shots/         verification screenshots
```

Modules are plain scripts on a `window.SC` namespace (no ES modules), so
bundling is simple concatenation and the pure-logic modules
(config/rng/mapgen/king/prayer/economy/ai) also load under Node.
Stage seams are marked in comments:
peasant happiness/loyalty, rival villages reusing the king brain + ai.

## Rebuild

```bash
# 1) Sprites (only if you change the models) — Blender 4.5.2, Cycles CPU
~/workspace/blender/blender-4.5.2-linux-x64/blender -b --python blender/make_sprites.py
#    then trim transparent borders + optimise (PIL), e.g. crop to getbbox()

# 2) Bundle the single-file game (also writes ~/workspace/Shrine-and-Crown-Stage3-v1.html)
python3 build.py

# 3) Verify
node tests/test_stage1.js     # 44 checks: map guarantee x60 seeds, village, sim
node tests/test_stage2.js     # 21 checks: 1000 kings, divergence, decree why-log
node tests/test_stage3.js     # 29 checks: prayers, compliance, trust, shaping
node tests/cdp_shots.js 777   # headless Chrome: errors + phone/desktop shots
node tests/cdp_interact.js    # pause/speed/new-world/tap/prayer-tap/resume
```

Sprites are simple low-poly models built in code (town hall, house, shrine,
round tree, pine, stone/iron/gold rocks, king, peasants in 3 tunic colours,
farm plot, watchtower), rendered with an orthographic camera at ~52°
elevation for a 2.5D top-down read, soft sun light, transparent
background, ~256 px. Render one sprite with
`blender -b --python blender/make_sprites.py -- watchtower`.

## Tuning notes

All numbers live in `src/config.js` (trait numbers in `src/king.js`).
A day is 90 s at 1×; each person eats 7 food/day; gather trips carry
8 wood / 6 stone / 8 food (farm harvest 12). The king decrees roughly
every 22 s before trait modifiers (industrious ≈ 10 s, lazy+stubborn
can exceed 2 minutes). Building caps: 2 farms / 5 houses / 1 watchtower
before trait bonuses (hard caps 3/7/2). Divergence is test-proven: on
the same seed over 4 days a greedy+paranoid+industrious king gathered
192 stone and issued 34 decrees with 0 rest decrees, a
kind+generous+pious king gathered 30 stone, issued 4 rest decrees and
visited the shrine 8 times, and a lazy+cautious+stubborn king issued
just 5 decrees. Trees are walkable (blocking every tree encloses
villages); water and rock deposits block movement.
