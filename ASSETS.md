# Assets

NOTIONAL builds every model and every sound in code, and ships CC0 textures, skies and fonts (listed at the
end of this file). The tables below list the assets that would look or sound markedly better as real files,
with the exact format to generate and the prompt to generate them with. Drop the files in `public/assets/`,
add one line each to `public/assets/manifest.json`, and the game loads them instead of its procedural
version.

## How the loader works

- `public/assets/manifest.json` is the list of files that exist. An empty list (`"assets": []`) is the
  shipped state. See `public/assets/manifest.example.json` for the shape of an entry.
- At start-up `src/core/assets.ts` reads the manifest and fetches only what it lists. Nothing is requested
  for an asset that is not listed, so a missing file never shows up as a failed request.
- Systems ask for an asset by id: `assets.model('sherman_decoy')` or `assets.texture('ground_grass')`.
  A `null` answer means "use the procedural version".
- A file that is listed but fails to load is reported once in the console and the procedural version is used.

Entry fields: `id` (the id below), `type` (`gltf` or `texture`), `url` (path relative to `public/assets/`),
`scale` (metres per model unit, optional), `credit` and `license`.

## Format for every model

- **Container:** binary glTF 2.0 (`.glb`), Y-up, metres, +Z forward (the vehicle's nose), origin on the
  ground at the centre of the footprint.
- **Materials:** glTF PBR metallic-roughness. Base colour, normal and roughness maps at 2048 px, embedded
  in the file. No transparency except where stated (leaf cards, nets).
- **Budget:** the triangle count in each row. The game draws up to sixty of each vehicle at once.
- **Textures for foliage:** one RGBA PNG with alpha, 1024 px, with mipmaps.

## Vehicles (decoys and real)

| Id | What it is | Triangles | Prompt for a text-to-3D model |
|---|---|---|---|
| `sherman_decoy` | Inflatable M4 Sherman, olive drab rubberised fabric, visible seams and stitched panels, slightly soft edges, 5.9 m long, 2.6 m wide, 2.7 m high, 75 mm gun | 12,000 | "A World War II M4 Sherman medium tank reproduced as an inflatable rubber decoy, as used by the US Army's Ghost Army in 1944. Olive drab rubberised canvas stretched over a light frame, with visible stitched seams, fabric panels, zippers and slightly rounded soft edges. Cast turret, 75 mm gun with muzzle brake, three bogie suspension units per side, sandbags on the glacis, white Allied star on the turret side. Matte, slightly wrinkled surface. Side view, studio lighting, plain background." |
| `halftrack_decoy` | Inflatable M3 half-track, 6.1 × 2.2 × 2.3 m | 10,000 | "A World War II US M3 half-track reproduced as an inflatable rubber decoy. Olive drab rubberised canvas with stitched seams and soft rounded edges. Front wheels, rear tracks, open-topped troop compartment with bench seats, ring-mounted .50 cal machine gun over the cab, folded windscreen frame. Matte, slightly wrinkled. Side view, studio lighting, plain background." |
| `truck_decoy` | Inflatable GMC 2½-ton cargo truck with canvas tilt, 6.4 × 2.3 × 2.9 m | 10,000 | "A World War II US GMC CCKW 2½-ton 6x6 cargo truck reproduced as an inflatable rubber decoy. Olive drab rubberised canvas body with stitched seams, arched canvas tilt over the cargo bed, six wheels, flat windscreen, brush guard on the grille. Soft rounded edges, matte, slightly wrinkled. Side view, studio lighting, plain background." |
| `howitzer_decoy` | Inflatable 105 mm M2A1 howitzer, 5.6 × 2.2 × 1.9 m | 6,000 | "A World War II US M2A1 105 mm towed howitzer reproduced as an inflatable rubber decoy. Olive drab rubberised canvas with stitched seams, split trail legs with spades, two large wheels, flat gun shield with a slot for the barrel, short thick barrel. Soft rounded edges, matte. Side view, studio lighting, plain background." |
| `cub_decoy` | Inflatable Piper Cub L-4, 6.7 m long, 10.7 m span, 2.0 m high | 8,000 | "A 1944 US Army Piper Cub L-4 observation aircraft reproduced as an inflatable rubber decoy. Olive drab rubberised fabric with stitched seams and rib lines showing through, high strut-braced wing, two-blade propeller, tailwheel undercarriage, white invasion stripes on the wings and fuselage. Soft rounded edges, matte. Side view, studio lighting, plain background." |
| `bulldozer` | Caterpillar D4 crawler tractor with LaPlant-Choate blade, faded yellow, 4.4 × 2.4 × 2.3 m | 10,000 | "A World War II Caterpillar D4 crawler tractor with a front bulldozer blade, US Army 1944. Faded yellow paint, chipped and dusty, exposed operator's seat with levers, exhaust stack, riveted steel tracks. Realistic worn metal. Side view, studio lighting, plain background." |
| `sound_truck` | GMC 2½-ton truck carrying a rack of three horn loudspeakers | 10,000 | "A World War II US GMC 2½-ton truck with a wooden rack of three large horn loudspeakers on the cargo bed, US Army 1944. Olive drab, worn paint, canvas cab roof, exposed wiring to the horns. Realistic. Side view, studio lighting, plain background." |

For each decoy also generate a **flat 2048 px grayscale height map of wrinkles** as
`textures/<id>_wrinkle.jpg`: "Seamless tileable wrinkle and fold height map of stretched rubberised canvas
over a frame, fine creases radiating from stitched seams, no colour, no lighting, even illumination."

## Figures

| Id | What it is | Triangles | Prompt |
|---|---|---|---|
| `soldier_us` | US soldier, 1944: M1 helmet, olive drab jacket and trousers, leggings, pack | 6,000 | "A 1944 US Army soldier, full body, standing at ease, M1 steel helmet, olive drab M41 field jacket and trousers, canvas leggings, haversack on the back, rifle slung. Realistic proportions, game-ready low poly, clean topology, T-pose, plain background." |
| `soldier_farmer` | French farmer, 1944: blue work smock, beret | 5,000 | "A 1944 French farmer from Normandy, full body, standing, blue cotton work smock, dark trousers, black beret, wooden clogs, carrying a storm lantern. Realistic proportions, game-ready low poly, T-pose, plain background." |
| `soldier_german` | German soldier, 1944: Stahlhelm, field grey | 6,000 | "A 1944 German Wehrmacht soldier, full body, standing, Stahlhelm steel helmet, field grey uniform, tall black boots, rifle held at the port. Realistic proportions, game-ready low poly, T-pose, plain background." |

Each figure needs a skeleton (hips, spine, head, two arms, two legs) and these clips: `idle`, `walk`,
`carry_overhead` (both arms raised, carrying a roll on the shoulders), `lift` (pushing up with both hands),
`pump` (kneeling, both hands working a lever), `sit`.

## Scenery

| Id | What it is | Triangles | Prompt |
|---|---|---|---|
| `oak_tree` | Norman oak, 12 to 15 m, leaf-card crown | 2,500 | "A mature English oak in late summer, full dense crown, broad and rounded, short thick trunk with heavy limbs, game-ready low poly with alpha-card foliage, realistic. Plain background." |
| `poplar_tree` | Lombardy poplar, 18 to 22 m | 1,800 | "A tall Lombardy poplar in late summer, narrow columnar crown reaching nearly to the ground, game-ready low poly with alpha-card foliage, realistic. Plain background." |
| `hedge_segment` | Bocage hedgerow section, 3.3 m long, 3 m high, 2.5 m deep, on a low earth bank | 900 | "A section of Norman bocage hedgerow in late summer: a dense tangled bank of hawthorn, bramble and hazel three metres high on a low earth bank, irregular top, game-ready low poly with alpha-card foliage, realistic. Plain background." |
| `farmhouse` | Norman longère, granite walls, slate roof, blue shutters | 3,000 | "A traditional Norman longère farmhouse, 1940s, rough granite walls, dark slate roof, brick chimneys, faded blue wooden shutters, small dormer, weathered. Game-ready low poly, realistic. Three-quarter view, plain background." |
| `barn` | Timber barn with stone lower walls | 3,000 | "A French stone-and-timber barn, 1940s, stone lower walls, tarred plank upper walls, steep slate roof, large double doors, weathered. Game-ready low poly, realistic. Three-quarter view, plain background." |
| `church` | Breton village church with a slate spire and a calvary | 8,000 | "A small Breton village church, 1940s, granite walls, slate roof, square bell tower with a tall slate spire, pointed lancet windows, buttresses, stone calvary in front. Game-ready low poly, realistic. Three-quarter view, plain background." |
| `stone_bridge` | Three-arch stone bridge, 40 m long, 7 m wide | 4,000 | "A three-arch stone road bridge over a small river in Normandy, weathered granite, triangular cutwaters on the piers, low parapets, 40 metres long. Game-ready low poly, realistic. Three-quarter view, plain background." |
| `camo_net` | Camouflage net, 9 × 7 m, draped loosely over a tank-sized shape | 1,500 | "A military camouflage net loosely draped over a tank-sized object, with the tank's silhouette showing through as soft peaks, dark green and brown garnish, cords and pegs at the edges, alpha-cutout, game-ready low poly. Three-quarter view, plain background." |

## Textures (JPG, 2048 px, seamless)

| Id | Prompt for a text-to-image model |
|---|---|
| `ground_grass` | "Seamless tileable top-down texture of short summer pasture grass in Normandy, mixed green with some dry straw-coloured blades, even diffuse lighting, no shadows, photographic, 2048 px." |
| `ground_stubble` | "Seamless tileable top-down texture of harvested wheat stubble, golden straw rows on dry earth, even diffuse lighting, no shadows, photographic." |
| `ground_dirt_road` | "Seamless tileable top-down texture of a dry dirt cart track with two wheel ruts, pale compacted earth with small stones, even diffuse lighting, photographic." |
| `ground_cobbles` | "Seamless tileable top-down texture of worn French granite cobblestones, grey with dirt in the joints, even diffuse lighting, photographic." |
| `ground_forest` | "Seamless tileable top-down texture of forest floor, leaf litter, twigs and moss, dark, even diffuse lighting, photographic." |
| `paper` | "Seamless tileable texture of aged 1940s typewritten paper, cream with faint foxing and fibres, flat even lighting, no text." |
| `film_grain` | "Seamless tileable 35 mm black and white film grain, fine silver halide clumps, even, no scratches." |

## Sounds (OGG Vorbis or MP3, mono, 44.1 kHz, loop points clean)

The game synthesises all of its sound (see `src/audio/`). These would replace individual layers if generated.

| Id | Length | Prompt for a text-to-audio model |
|---|---|---|
| `inflator_hiss` | 12 s loop | "Close recording of a compressed-air inflator filling a large rubber object: steady hissing through a valve with a faint rubber creak, outdoors at night, loopable." |
| `tank_engine_loop` | 8 s loop | "A tank engine idling and revving, heard from 100 metres away at night across open fields: low rumbling diesel, track clatter, loopable." |
| `bulldozer_loop` | 6 s loop | "A 1940s caterpillar diesel tractor crawling, slow firing pulses, squeaking tracks, loopable." |
| `artillery_distant` | 4 s | "Distant artillery barrage heard across several kilometres at night: low thuds with a long rolling echo, no close gunfire." |
| `crickets_loop` | 20 s loop | "Summer night field of crickets and grasshoppers, steady, no traffic, no wind, loopable." |
| `typewriter_key` | 0.1 s | "One keystroke of a 1940s mechanical typewriter, close, dry." |

## Licences

Record the generator, the model and the licence for each file in the `credit` and `license` fields of the
manifest. Generated models usually carry the generator's plan terms; check them before shipping.

## Shipped files (fonts and textures)

Everything under `public/assets/` is free to ship. Fonts are SIL Open Font License 1.1; textures are CC0.

| File | What | Licence | Source |
|---|---|---|---|
| public/assets/fonts/jost.woff2 | Jost (variable, 300-600), interface type | OFL 1.1 | https://fonts.google.com/specimen/Jost (indestructible type*) |
| public/assets/fonts/courier-prime.woff2 | Courier Prime Regular, typed documents | OFL 1.1 | https://fonts.google.com/specimen/Courier+Prime (Quote-Unquote Apps) |
| public/assets/fonts/courier-prime-bold.woff2 | Courier Prime Bold | OFL 1.1 | https://fonts.google.com/specimen/Courier+Prime |
| public/assets/fonts/caveat.woff2 | Caveat (variable, 400-700), the interpreter's grease pencil | OFL 1.1 | https://fonts.google.com/specimen/Caveat (Impallari Type) |
| public/assets/textures/paper-bond.jpg | Paper 001 colour map, 1K: the sheets | CC0 | https://ambientcg.com/view?id=Paper001 |

## Entity surface textures


Photographed surface sets used by `src/entities/*`. All are CC0 (public domain); registered in
`assets/manifest.json`, served from `public/assets/entities/`. Each set is 1K JPG: diffuse, OpenGL normal,
and ARM (ambient occlusion, roughness, metalness). If a file is missing the shaders fall back to the
procedural look.

| Set | Used for | Source | Licence |
|---|---|---|---|
| fabric_leather_02 | rubberised fabric skin of the inflatable decoys | https://polyhaven.com/a/fabric_leather_02 | CC0 |
| rough_linen | canvas: truck tilts, stowage, latrine screens, laundry | https://polyhaven.com/a/rough_linen | CC0 |
| caban | soldiers' wool uniforms | https://polyhaven.com/a/caban | CC0 |
| green_metal_rust | worn olive drab paint on the bulldozer and sound truck | https://polyhaven.com/a/green_metal_rust | CC0 |
| weathered_planks | boards and poles | https://polyhaven.com/a/weathered_planks | CC0 |

## World textures and skies


Every file below is CC0 (public domain) from [Poly Haven](https://polyhaven.com/license). They are registered in
`assets/manifest.json` and loaded by `src/render/assets.ts`; if a file is missing the game falls back to its
procedural shading.

| Use | Asset | Files in `public/assets/` | Source | Licence |
|---|---|---|---|---|
| Pasture and meadow ground | Leafy Grass | `tex/leafy_grass_{diff,nor}_2k.jpg`, `tex/leafy_grass_arm_1k.jpg` | https://polyhaven.com/a/leafy_grass | CC0 |
| Farm lanes and tracks | Muddy Tracks | `tex/muddy_tracks_{diff,nor}_2k.jpg`, `tex/muddy_tracks_arm_1k.jpg` | https://polyhaven.com/a/muddy_tracks | CC0 |
| Made-up roads | Gravel Road | `tex/gravel_road_{diff,nor}_2k.jpg`, `tex/gravel_road_arm_1k.jpg` | https://polyhaven.com/a/gravel_road | CC0 |
| Hedge banks, bare field soil | Brown Mud Leaves 01 | `tex/brown_mud_leaves_01_{diff,nor}_2k.jpg`, `tex/brown_mud_leaves_01_arm_1k.jpg` | https://polyhaven.com/a/brown_mud_leaves_01 | CC0 |
| Streets, yards, ballast | Cobblestone Floor 08 | `tex/cobblestone_floor_08_{diff,nor}_2k.jpg`, `tex/cobblestone_floor_08_arm_1k.jpg` | https://polyhaven.com/a/cobblestone_floor_08 | CC0 |
| Farm and town walls | Rustic Stone Wall 02 | `tex/rustic_stone_wall_02_{diff,nor}_2k.jpg`, `tex/rustic_stone_wall_02_arm_1k.jpg` | https://polyhaven.com/a/rustic_stone_wall_02 | CC0 |
| Roofs | Roof Slates 02 | `tex/roof_slates_02_{diff,nor}_2k.jpg`, `tex/roof_slates_02_arm_1k.jpg` | https://polyhaven.com/a/roof_slates_02 | CC0 |
| Tree bark | Bark Brown 02 | `tex/bark_brown_02_{diff,nor}_2k.jpg`, `tex/bark_brown_02_arm_1k.jpg` | https://polyhaven.com/a/bark_brown_02 | CC0 |
| Night sky light | Rogland Clear Night | `hdri/rogland_clear_night_1k.hdr` | https://polyhaven.com/a/rogland_clear_night | CC0 |
| Dawn sky light | Kiara 1 Dawn | `hdri/kiara_1_dawn_1k.hdr` | https://polyhaven.com/a/kiara_1_dawn | CC0 |

The 2k colour and normal maps were re-encoded at JPEG quality 80 to keep the download small.
