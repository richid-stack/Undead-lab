# Architecture

## Stack

| Piece | Choice | Why |
| --- | --- | --- |
| Renderer | three.js **0.160.0** (pinned) | Runs on phones and desktops with no install. The shaders patch three's built-in shader text and use the r160 `GTAOPass` API, so upgrade deliberately, not by accident. |
| Build | Vite 7 | Fast dev server, ES modules, one-command production build. |
| Physics | Rapier 0.21 (WASM, pinned) | Character controller today; ragdolls and vehicles next. |
| Pathfinding (planned) | recast-navigation (WASM) | Navmesh generation and crowd agents for NPCs and zombies. |
| Hosting | GitHub Pages (or any static host) | The game is static files. |
| Asset tooling | gltf-transform, meshoptimizer, sharp; Blender via `bpy` (planned) | Compress models, bake textures, export. |

## Rendering quality tiers

`low` direct render, `med` MSAA 2x + bloom + colour grade (pixel ratio ≤ 1.5, default on touch devices),
`high` MSAA 4x + ambient occlusion (GTAO) + bloom + grade (pixel ratio ≤ 2).
Switch with the Quality button or `?q=`.

## The bio shader (`src/shaders/bio.js`)

`injectBio(material, opts)` patches a `MeshStandardMaterial` / `MeshPhysicalMaterial` through `onBeforeCompile`:

- A rest-pose position varying (`vRest`, in metres) feeds 3D noise, so detail **sticks to the body while it animates** instead of swimming.
- Detail is a procedural height field turned into bump via screen-space derivatives.
- Layers, each switchable per material: human skin (pores, richness), zombie rot (pallor, bruises, glowing veins, cracks),
  grime, armour wear and chipped paint, two-tone hero recolour, energy circuitry, wounds (up to 8, with flesh/bone and blood run-off),
  blood spatter, wrapped red-shifted subsurface scattering, and an eye-hole discard for the scanned head.
- Scanned head: albedo, normal and specular maps come from the CC-BY head scan; a skin mask classified from the albedo at load time keeps the shader off eyes, lips and hair.

Everything procedural lives in shaders and JS. Nothing is baked into the GLB files, so another engine would need a texture-baking step (see ROADMAP).

## Characters

- Rigs share Mixamo bone names, so animation clips retarget between them with delta quaternions against each rig's bind pose (`gear/common.js: retargetClip`).
- `factory.js: makeBody` loads a rig, applies the bio shader, binds gear, and returns a controllable character.
- Gear (armour plates, bandages, spores, cape, blade) attaches to bones with `attachAt(character, bone, object, worldPointRelativeToRoot)`; offsets are in the character's root space, in metres, in the bind pose.
- Zombie posture is layered over animation after `mixer.update` with `rotBone` (rotation about a world axis re-expressed in the parent bone's space).

### Playable people (`mh.js`, `wardrobe.js`, `people.js`, `retarget.js`, `choice.js`, `cast.js`)

- `mh.js: makeHuman(spec)` builds a person from the MakeHuman base mesh in the browser. The **body is always bare**: gender, age, muscle, weight, ethnicity and face are "modifiers" (small per-vertex offset files, `targets/*.bin`, blended by the same stack rules MakeHuman uses: `macroStack`), the skin is a real 2048 px texture. A skeleton (the 53-bone `game_engine` rig; each joint at the mean of a set of base-mesh vertices, bones with identity rotation) is placed inside the finished body.
- **Everything worn is its own mesh.** `human.set(slot, name, opts)` loads a *proxy* (hair, eyebrows, eyelashes, a clothes item): for each vertex it stores three base-mesh vertices, their weights and an offset, so the item re-fits onto any body shape; its skin weights are blended from the same three vertices, so it deforms with the body in every animation. Body triangles that a garment covers (`hide` lists) are dropped. `LOGO_PATCHES` paints the library's logo out of the tee textures when they load.
- `wardrobe.js`: the catalogue (12 outfits, 6 shoes, 2 hats, 10 hairstyles, with the labels the page shows). Slots: `hair`, `outfit`, `shoes`, `hat`. `choice.js` remembers each hero's picks in localStorage; `main.js` builds the wardrobe panel (‹ ›) on the Choose hero page. `body.wear(slot, id)` changes an item live (short hair is not drawn under a hat).
- `people.js: makePerson(spec)`: `makeHuman` + renames the bones to the Mixamo names the game expects (`BONEMAP` in `retarget.js`) + retargets the Mixamo clips + `makeBody`. `PEOPLE` holds the heroes (names are placeholders).
- `retarget.js: retargetWorld` bakes the Soldier's Walk/Run and the X Bot's Idle onto the new skeleton in **world space**: target world rotation = source animated world x inverse source bind world x *rest alignment* x target bind world. The rest alignment turns each target bone to point where the same source bone points at rest, so an A-pose body (arms down) and a T-pose source move the same way. Hips move only vertically, scaled by leg length.
- `cast.js`: the **Choose hero** collection. `inst.pick(ray)` selects a person by clicking; `inst.dress(id, slot, item)` changes what they wear; the Play button then reads *Play as <name>*, and `enterPlay(hero)` passes the id to `createGame` -> `createPlayer` (which applies the saved choices). `?play=1&hero=<id>` skips the page (used by tests).
- `src/game/grips.js` holds the authored two-hand grips (see Play mode). Nothing in it assumes how a rig's bones are oriented: finger directions, the palm's normal and the forearm's length axis are read from the bind pose.

## Play mode (`src/game/`)

- Lazy-loaded from `main.js` (`import('./game/game.js')`), so the lab does not download Rapier's WASM until Play is pressed.
- `physics.js`: Rapier world, one fixed body carrying every static collider, fixed 60 Hz stepping with an interpolation alpha for rendering.
- `world.js`: builds the street. Geometry is collected per material and merged (a few dozen draw calls); every solid piece also adds a collider. World-metre UVs so procedural textures tile evenly on any size.
- `player.js`: kinematic character controller (capsule 0.3 m radius, 1.8 m tall), steps, slopes, jump; animation state follows ground speed, clip playback speed follows ground speed (less foot-sliding).
- `camera.js`: yaw/pitch orbit with a Rapier ray so the camera stops in front of walls. `input.js`: keyboard, mouse (drag or pointer lock), touch stick/look/jump/run.
- `game.js` takes over the shared stage (`STAGES.game`, sky, sun sprite, shadow frustum following the player) and puts everything back on exit.
- `grips.js`: authored hand poses per weapon and hand (`GRIPS`: where the wrist goes, which way the fingers and the palm face, a bend for every finger joint, thumb). `poseHand` puts the wrist there with the arm IK, shares the forearm/wrist roll so the skin does not wring, and sets every finger joint exactly; axes come from the rig's bind pose (finger direction x palm normal), so it works on any rig with Mixamo bone names. Tests can edit `weapons.grips` live and take close-ups.
- `weapons.js`: weapon data (`WEAPONS`), hit-scan from the crosshair (`castRayAndGetNormal`, random cone from spread) against the Rapier world, recoil, magazines, effect pools (tracers, sparks, dust, decals), HUD, and the arm pose: two-bone IK after `mixer.update` plus a world-space gun. Shots push noise events into `weapons.noises` for future enemies.
- `range.js`: firing range. Every shootable collider is registered in `tags` (collider handle → `{ kind, hit(info) }`), so the weapon code needs no knowledge of what it hit. Drums / crates / cans are dynamic Rapier bodies (impulse capped by mass); mannequins are static colliders that are disabled while down. Timers run in the fixed tick (`range.tick(h)`), mesh sync per frame (`range.update()`).
- `audio.js`: procedural Web Audio (shots with an echo, clicks, impacts); starts on the first key press or click.
- Fixed tick order: `weapons.step → range.tick → player.step → world.step`; per frame: `weapons.update → range.update → player.render → cam.update`.

## Weapons (`src/weapons/`)

- `models.js`: `buildPistol / buildRifle / buildDane`, each returning `{ group, muzzle, parts, rest, pose({ fire, reload, empty }) }`. Parts are bevelled side-profile extrusions (`slab`, with rounded corners, holes and creased normals), lathes, rods and rounded boxes. Metres, +z forward, origin at the middle of the grip. `pose` moves the working parts: slide (locks back when empty), bolt carrier, magazine out and in, hammer (falls on firing, stays down while reloading). 8 to 11k triangles per gun.
- `materials.js`: `steel()` patches a physical material so that edges (found from how fast the normal turns per metre of surface) wear through to bare metal, with patchy wear, grime and micro-grain roughness; `polymer()` (stipple bump), `wood()` (canvas grain), `brass()`, `cloth()`. No image files.
- `lab.js`: the Weapons collection (display table, cradles, cartridges, views, Fire / Slow-mo / Reload animations). Test hook: `__cols.weapons.inst.setHold({ pistol: { fire: .2 } })` freezes a pose.
- Play mode uses the same models. `weapons.js` poses the arms with two-bone IK to the grip (wrist pulled back so the palm lands on it), for the realistic people uses `grips.js` (the armoured Soldier still curls its fingers about local z), and calls `pose()` from the shot timer and the reload progress.
- The stage `weapons` uses a `bench` environment (overhead softbox and long strip lights) so the metal has something to reflect.

## Debug hooks (used by the tests)

`window.__game` (while playing: `player`, `cam`, `input`, `P`, `level`, `range`, `weapons`, `audio`, `simulate(sec)` to step physics without rendering), `__enterPlay()`, `__playing`.

`window.__col(id, view)`, `__view(name)`, `__camera`, `__setAnim(name)`, `__q(tier)`, `__stop()`, `__cols`, `__ready`, `__frames`.

## Legon map (`src/game/legon.js`, `src/game/pbr.js`)

`buildLegon(P, { say })` fetches `data/osm/legon.json` (bundled as a hashed asset), projects it around the Main Entrance (x east, z south) and returns a level object for `createGame`: `group`, `spawn`, `heading`, `update(dt, player)`, `sun`, `view` (far plane and fog), `places` (label to x,z), `info` (counts), `bounds`, `credit`, `dispose()`.
Geometry is merged per material per 250 m cell; walls become one Rapier trimesh per cell; trees are instanced per cell with colliders made only near the player; labels are made lazily.
Materials come from `pbr.js` (photo sets in `public/textures/pbr`, procedural fallback if a set fails to load) and the ground uses an anti-tiling shader patch. The sky is a dome shader that follows the camera.
Street furniture comes from OSM nodes (bus stops, crossings, benches, bins, fountains, signals); trees and shrubs share one instancing path with four types.

### Exterior detail (`legon.js`, `clutter.js`)

`facadeTex` / `blockTex` draw the wall tile twice, a colour canvas and a grey-level height canvas in the same coordinates, and `heightNormal` turns the heights into a normal map, so window recesses, ledges and sills catch the light at every distance. `wall2` is the same tile with burglar bars.
Decisions that only change looks (bars, plinth, fascia colour, roof dullness) use a second random stream (`R3 = hash(id + 77)`) so the original colours of a building do not move when a rule is added.
`clutter.js` places tanks, stair heads, AC units and downpipes by rule per building id and draws each kind as one instanced mesh per 250 m cell. There are no colliders for these.

### Terrain (`src/game/terrain.js`, `legon.js`, `tools/fetch-elevation.mjs`)
Without `data/elevation/legon.json` the map is flat (the old behaviour). With it, the ground is real:
- **Data.** `tools/fetch-elevation.mjs` downloads Terrarium terrain tiles (SRTM, zoom 14) and writes a 20 m grid as JSON: `rows`, `cols`, `dLat`, `dLon`, `bbox`, and `data` = base64 of little-endian Int16 decimetres, row 0 = north. It blurs the grid once because SRTM is a surface model with metre-sized noise. The "Fetch elevation" workflow runs it when the tool or the workflow file changes, or on demand; the AI workspace cannot reach the tile server.
- **`loadTerrain()`** returns `gY(x, z)` (0 at the Main Entrance), `flatten(poly, h, margin)` and `build(group, material, P)`. Every cell is split along the diagonal from its north-east to its south-west corner, and `gY`, the drawn mesh and the Rapier heightfield all use those same triangles, so what you see is what you stand on. The grass is drawn 4 cm under the true ground so paving and paint never z-fight. The mesh is 16 x 16 cell chunks (one draw call each, culled), with a flat apron to 2.6 km so no world edge is visible.
- **Lifting everything.** In `legon.js` every vertex made by `tri()` and `addColl()` is raised by `LIFT(x, z)`. Outside buildings that is `gY` per vertex, and flat surfaces (`DRAPE`) are first bisected until their edges are at most 6 m so they follow the slope. Ribbons (roads, paths, edge lines) are instead cut along their length every 8 m (`refine`) and tilt across their width, which keeps the triangle count low (cutting thin ribbons in all directions made 2.8 million triangles). Layer heights above the ground: shoulders 0, roads 0.02 m, paint 0.035 m.
- **Buildings.** Each building is raised to a footing level (the average ground height round its footprint) and its walls go down a further `skirt` metres to the lowest ground, so nothing floats and nothing is buried. `buildings[i].pad` carries the level for the roof clutter, labels and clock tower. The Balme Library is built at floor 0 inside a group moved up to its footing (physics boxes go through a small wrapper), and the ground round it is levelled out to 29 m so all its doors meet the ground (tested: 0 cm).
- **Instances.** Trees, shrubs, street lights, poles, wires, bus shelters, the entrance sign, name labels, student feet, the spawn point and the sun's shadow camera all use `level.groundY`.
- `tests/terrain.cjs` checks the three surfaces agree (0 mm, 0 cm), roads lie 2-12 cm above the ground, building footings, library doors, running up and down the steepest open slope, and students.

### Students (`src/game/students.js`)

`createStudents({ P, level, camera, scene, say, max })` builds 12 different people with `makePerson` (even numbers men, odd women; outfit, hair, skin tint and the face mix come from a seeded stream, `lookOf(i)`), each with textures cut to 1024 px (`texSize` in `mh.js`, so the full 2048 px copies never reach the GPU), and clones each into 3 pool members with `SkeletonUtils.clone` (geometry and materials shared, one `AnimationMixer` per clone). The first 4 looks are built while the level loads (`ready`), the other 8 one at a time while you play (`built`).
Only pool members near the hero are alive. They are placed 24 to 88 m away (out of sight when closer than 46 m), walk the OSM footpaths and road edges that `legon.js` exposes as `level.walk` (a 40 m grid of edges, junctions found by vertex position, popularity per road class; 40 % come with a companion), or wait at the bus stops in `level.spots.stops`. They stop in front of the hero, are hidden when out of view, animate at a third of the rate beyond 45 m, lose their faces beyond 25 m and their shadows beyond 30 m.
Within 22 m each has a kinematic capsule in Rapier group 2 (`NPC_GROUPS`): the hero collides with it, but the weapon and camera rays pass `0x00010001` and go straight through, so nobody can be shot. Height comes from `level.groundY`, which is 0 until elevation is added.
Cost (headless measurement): about 40,000 triangles and 7 draw calls per student; phones get at most 10 alive, desktops 24.

### Interiors (`src/game/interior.js`)

`buildInterior(ctx)` is called by `buildLegon` for the Balme Library (the only building skipped by the generic wall code). It gets the legon builder's helpers (`bucket`, `tri`, `fillPoly`, `addColl`, `boxF`, materials) and returns `{ update, doors, info, dispose }`.
Steps: wall shell by bay (windows with reveals, glass and frames; doors on long edges; one door onto every courtyard) and floor and ceiling polygons; partition walls inset from the shell, with a doorway every few metres, and cross walls found by ray casting; a 1 m grid rasterises the plan, a flood fill finds the rooms, and each room is classified and furnished (the `fits`/`mark` pair stops overlaps; every placed piece also gets a Rapier box collider).
Furniture is instanced per type per 30 m chunk inside one group that is visible only within the building radius plus 40 m of the player; ceiling fans turn in `update`; three point lights follow the nearest ceiling lamps.
`info` holds the counts plus `sealed` (rooms not reachable from outside, expected 0), `spots` (a standing point in the biggest room of each kind) and `storey`/`mid` for tests. `tests/interior.cjs` checks the build, the door, walking in, each room kind and takes a clipped plan view.
