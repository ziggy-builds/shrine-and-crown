# SHRINE & CROWN — Visual Upgrade Research + Proof of Concept

2026-12-23. Research + POC only — no game code or shipped sprites changed.
POC images/GIFs: `shots/visual-poc/` (contact-sheet.png, chop/harvest/build/mine.gif,
mock-village-old-vs-new.png, mock-phone-new.png; render scripts in `shots/visual-poc/scripts/`).

## Diagnosis of current art
14 static Blender sprites (396 KB). Peasants are smooth blob figures, arms fixed,
only a canvas bob (`src/render.js` drawSprite + bob). No tools, no job poses —
a woodcutter and a farmer look identical. Buildings boxy, roofs are big flat slabs
that hide the facade at the 52° camera. It reads clearly, but it doesn't *show work*.

## What the POC proves (Route A — it worked)
- Downloaded **KayKit Adventurers** from the official GitHub repo, verified the
  in-repo `LICENSE.txt`: *"License: (Creative Commons Zero, CC0) … This content is
  free to use in personal, educational and commercial projects"* (credit not mandatory).
  https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0
- Imported `Rogue_Hooded.glb` into Blender 4.5.2 headless: rig + **76 embedded clips**
  (Walking_A/B/C, Idle, 1H/2H_Melee_Attack_Chop, PickUp, Interact, Cheer, Sit, Death…).
- Hid weapons/cape, recoloured the green hood/tunic by hue-shifting the gradient
  texture atlas (red shown; blue/brown variants generated the same way — trivially
  3+ tunic colours), modelled axe/pickaxe/hammer/sickle props in Blender and
  bone-parented them to `handslot.r`.
- Job cycles from existing clips, no hand-keyframing needed for the POC:
  chop = `2H_Melee_Attack_Chop` + axe · mine = same clip + pickaxe ·
  harvest = `PickUp` + sickle · build = `1H_Melee_Attack_Chop` + hammer ·
  walk = `Walking_B`. Camera orbited ~35–38° so arm swings read at phone size.
- Style: **Cycles Toon BSDF + Freestyle outline** (see engine note below).
  1.75 s/frame at 192px, 12 samples, denoise — a full set renders in minutes.
- Improved house (timber frame, shingle rows, glowing window, flower box, chimney,
  barrel/crate) and faceted toon tree rendered the same way for the mock scene.

Honest POC limits: the hood is big and pointy (gnome-like, face mostly hidden at
52° — inherent to top-down chibi); build hammer swing is the subtlest cycle;
walk legs are small. The separate **KayKit Character Animations** Tool set
(Chopping/Pickaxing/Hammering/Digging/Working, CC0, same rig) would improve
build/harvest further and should be grabbed from itch.io for production.

## Engine finding (important)
**Eevee does not run on this VM** — Blender aborts with
`Couldn't open libEGL.so.1` (also via blender-softwaregl). So Shader-to-RGB toon
(Eevee-only) is out unless the environment changes. Cycles alternatives that work
headless here, both proven in the POC: **Toon BSDF** (Cycles-only node) and
**Freestyle** outlines (pixel-width lines, consistent at sprite size).
Inverted-hull outlines are the fallback if Freestyle is too slow at scale.

## Tools / assets (licenses verified at source 2026-12-23)
| Item | Gives | License | Cost | Source | Fit |
|---|---|---|---|---|---|
| KayKit Adventurers | 5 rigged chibi characters, 76 clips in GLB | **CC0** (repo LICENSE.txt) | Free (EXTRA $7.95) | github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 | Proven in POC; hero wardrobe, recolour to peasants |
| KayKit Character Animations | 161 clips incl. Tool set: Chopping, Pickaxing, Hammering, Digging, Working, Fishing | **CC0** | Free (SOURCE .blend $14.99) | kaylousberg.itch.io/kaykit-character-animations | Best job clips; same rig, no retargeting |
| Quaternius Medieval Village MegaKit | 300+ modular building/props | **CC0** | Free subset / paid Pro | quaternius.itch.io/medieval-village-megakit | Phase 2 buildings |
| Quaternius Stylized Nature MegaKit | 116 trees/plants/rocks | **CC0** | Free subset / Pro $9.99 | quaternius.itch.io/stylized-nature-megakit | Phase 2/3 terrain |
| Quaternius Universal Animation Library 1+2 | 120+/130+ clips, UAL2 farming/fishing | **CC0** | Free / Source $14.99 | quaternius.itch.io/universal-animation-library | Alt clip source; retargeting needed |
| Quaternius Base Characters + Fantasy Outfits | Actual **Peasant** outfit, modular | **CC0** | Free subset / paid Source | quaternius.itch.io/modular-character-outfits-fantasy | Best villager look; more assembly work |
| Kenney Fantasy Town / Nature / Mini / Blocky | 160 + 330 env assets, animated chars | **CC0** (kenney.nl/support) | Free | kenney.nl/assets/fantasy-town-kit | Env filler; chars read modern |
| SpriteSheetMaker addon | 3D anim → sprite sheets in Blender | MIT file vs GPL-3.0 manifest ⚠️ | Free | github.com/ManasMakde/SpriteSheetMaker | **Needs Blender ≥5.1** — we have 4.5.2; our own script already does this |
| Mixamo | Huge clip library | Royalty-free, **not CC0**, no raw redistribution, Adobe ID | Free | helpx.adobe.com/creative-cloud/faq/mixamo-faq.html | Only for a clip nobody else has |
| Blender built-ins | Toon BSDF, Freestyle, Rigify, inverted hull | GPL (tool, outputs are ours) | Free | docs.blender.org | Proven pipeline above |

License traps: Quaternius is **not blanket CC0** anymore — newest packs use a
"QAL License" (commercial-ok, not CC0); check every pack. KayKit's legacy
animations pack is for the old legless rig — wrong download. GitHub Adventurers
mirror (1.0, 2023) is older than the itch.io pack. SpriteSheetMaker license
discrepancy + Blender 5.1 floor make it a skip; our render script covers it.

## Art-style options
1. **Toon + outline (POC, recommended):** flat banded colour, dark Freestyle edge.
   Reads best at 412px, matches chibi proportions, cheap to keep consistent
   across characters/buildings/trees. Risk: hood-heavy silhouettes.
2. **Soft low-poly (current style, better models):** Principled BSDF, soft sun.
   Safer continuity, but job actions read weaker and it still looks "blobby".
3. **Painterly:** hand-painted textures / grease-pencil feel. Prettiest, slowest,
   hardest to keep consistent across hundreds of frames. Not recommended here.

## Size / performance estimate (measured)
POC frames at 128px, palette-quantized: **~3.3 KB/frame** average.
Full character set (walk, idle, chop, mine, harvest, build, carry, fight, rest =
9 anims × 8 frames): **~234 KB raw / ~312 KB base64 for one colour**;
3 pre-rendered colours ≈ 703 KB / 937 KB base64. Better: render one colour and
generate tunic variants at load (canvas hue-rotate cached offscreen) or palette-swap
the sheet — keeps characters ~312 KB in-bundle. Current bundle ~950 KB with
396 KB sprites; swapping static peasants/king for animated sets + refreshed
buildings/trees lands roughly **1.1–1.3 MB total** — acceptable for the play link,
watch it if every building gets variants. Render time ~1.75 s/frame →
72 frames/colour ≈ 2 min per colour set. Canvas cost: drawImage sub-rect, same
as now; frame index from sim time + per-peasant phase offset.

## Integration sketch (render.js / ai.js)
Frame selection by existing task state — no AI changes needed:
`task.phase 'go'/'haul'` + moving → walk (haul = carry variant) ·
`gather` res=wood → chop, res=stone/iron/gold → mine · `farm` wait → harvest ·
`build` wait → build · `rest` → rest/sit · `guard`/party fight → fight ·
`scout` moving → walk · idle → idle. Facing: existing horizontal flip.
King: same rig, crown prop + richer tunic (Knight/Mage body variants exist in-pack).
Children: scale 0.62 as now. Rival villagers/rulers: same sheets, banner-colour tunics.

## Phased plan
1. **Characters first** (~1 session): grab KayKit Animations Tool set from itch,
   render full set (9 anims × 8f, 3 tunics via palette swap), king + rival variants,
   wire frame selection into render.js, phone-size verification.
2. **Buildings second** (~1 session): re-render house/townhall/shrine/farm/tower in
   toon+outline with detail (or Quaternius Medieval Village pieces restyled to match —
   decide after seeing Phase 1 style clash), rival banner variants.
3. **Terrain/particles third** (~1 session): toon trees/rocks/crops, water sparkle,
   work particles (wood chips, stone dust, wheat motes, hammer sparks), seasons tint.

## Recommendation
Route A, style 1: KayKit bodies + Tool-set clips + Cycles Toon/Freestyle pipeline
already proven in the POC. It's CC0 end-to-end, the job animations exist today,
bundle impact is measured and sane, and Cat can judge from the GIFs before any
production commitment. Quaternius peasant outfit is the upgrade path if the
hooded-rogue look doesn't land.
