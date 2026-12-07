# Godot + Blender pipeline (from Dec 2026)

The three.js game (`src/`) stays as the quick browser prototype. The photoreal version is a **Godot 4.7** game whose world and props are made with **Blender**, all driven by GitHub Actions.

```
 data/osm/legon.json ─┐                                   ┌─> godot/world/legon_*.glb   (ground, roads, 300+ buildings, colliders)
 data/elevation/*.json ┼─> tools/blender/build_world.py ──┼─> godot/world/splat.png     (grass / soil / paving weights)
                      ─┘      (Blender bpy + shapely)       └─> godot/world/world.json    (trees, walk paths, camera views)
 Game-assets-new releases ─> tools/fetch_assets.py ─> godot/assets/   (CC0/MIT: ambientCG, Poly Haven, Rocketbox)
 raw Poly Haven trees ─────> tools/blender/prep_trees.py ─> godot/world/props/*_{hi,lo,far}.glb
                                                  all of it ─> Godot 4.7 (godot/) ─> pictures, Windows/Linux builds
```

`tools/build_content.sh` runs the three content steps. Nothing generated is stored in git (`godot/assets`, `godot/world`, `godot/.godot` are ignored); the workflows rebuild it.

## What the pieces do

| Piece | What it makes |
| --- | --- |
| `tools/library.py` / `fetch_assets.py` | Pull single files out of the multi-GB release zips by HTTP byte range (and, under `_urls` in `assets.json`, single files from the public zuujis-cc0 CC0 mirrors on GitHub, e.g. the roof tiles). `godot/assets.json` lists what the game uses; `"folder::name1,name2"` takes only files starting with those names; `_raw` folders get a `.gdignore` so Godot never imports the 4 M-triangle scans. |
| `tools/blender/build_world.py` | OSM + SRTM → Blender → glTF. Ground is bicubic SRTM at 4 m, levelled under buildings and roads. Buildings: wall bays with recessed windows, glass, frames, sunshades, sills, a door on the side facing the nearest road, parapets or gable roofs, courtyards for multipolygons (e.g. Balme Library). Roads: ribbons draped on the ground with shoulders, centre dashes, edge lines. Also a 40 m far apron to 2.4 km, a painted splat map, tree scatter, walk paths. |
| `tools/blender/prep_trees.py` | Scanned trees → three levels of detail. Each scanned leaf (24 triangles) becomes one quad that keeps its piece of the leaf atlas; farther levels keep fewer, larger leaves; branches go through the collapse decimator. |
| `godot/scripts/world.gd` | Loads chunks, swaps the Blender material names for photo materials (ambientCG) and the ground/leaf shaders, HDR sky + a sun placed where the HDR's brightest point is, MultiMesh trees in 150 m cells with distance LODs, students, and either the picture loop (`--shots=`) or the first-person walker. |
| `godot/shaders/ground.gdshader` | Grass / laterite soil / paving blended by `splat.png`, two texture scales to hide tiling, plain mix outside the painted area. |
| `godot/shaders/leaf.gdshader` | Cuts away the black background of the leaf atlas, adds back-light. |
| `godot/shaders/facade.gdshader` | Weathered plaster: photo plaster tinted per building, dirt splash near the ground (the height above the foot of the wall travels in the vertex alpha), rain streaks, fading and mould patches. |
| `godot/shaders/roof_tile.gdshader` | Clay-tile roofs: photo scans (ambientCG RoofingTiles014A, and the mossy RoofingTiles007 on a quarter of the roofs) laid in the plane of each roof face so the barrels run down the slope. `build_world.py` `hip_roof()` builds the roof surface for any footprint (height = pitch × distance to the eave line, 0.55 m overhang, fascia and soffit). |
| `godot/shaders/glass.gdshader`, `room.gdshader` | Window glass is nearly clear head-on and mirror-like at a slant; behind it Blender builds a small five-sided room per window, and the room shader gives each one its own light level, curtains or blinds. |
| `tools/skintone.py` | Rocketbox has almost no dark-skinned women and few dark-skinned men. This re-colours only the skin pixels of the head and body textures to four brown tones (hair, eyes, clothes untouched); `people.gd` picks a tone per walker. |
| `godot/scripts/people.gd` | Rocketbox avatars with Rocketbox walk cycles (same skeleton, no retargeting) walking back and forth along the real paths. |
| `godot/scripts/player.gd` (`Hero`) | The playable hero: third-person over the shoulder, WASD / Shift / Space / mouse, aim, fire, reload, four weapons, health, respawn. See [COMBAT.md](COMBAT.md). |
| `godot/scripts/gear.gd`, `weapon_follow.gd`, `tools/blender/prep_gear.py` | Helmets, vests, packs, radios, balaclavas and six weapons (CC-BY from Sketchfab, [GEAR_CREDITS.md](GEAR_CREDITS.md)) scaled to real size and fitted to the avatar's bones; arm IK to the weapon's grips; `Gear.pose()` raises, kicks and lowers the weapon. |
| `godot/scripts/soldier.gd`, `hitbox.gd`, `combat.gd`, `weapons.gd`, `fx.gd`, `hud.gd` | The armed patrols (see, hear, shoot back, fall), hit boxes for bullets, weapon numbers, muzzle flash / tracers / impacts / sound, the crosshair and ammo display. |
| `tools/cloth_mask.py`, `godot/shaders/uniform.gdshader` | Marks the clothes pixels of each avatar's body texture; the shader dyes only those in woodland camouflage, black, olive or desert at run time, over any skin tone. Avatars whose clothes are skin-coloured get no mask and no uniform. |
| `godot/scenes/lineup.tscn`, `range.tscn` | Test scenes: the character line-up (gear check) and a shooting range (`-- --play` to play it; `-- --shots=aim,fire,dead` for pictures). |

## Workflows

* **Godot render** (`godot-render.yml`): builds content, renders every camera view with software Vulkan (no GPU needed, ~40 min), publishes the PNGs as the `godot-shots` release (open `https://github.com/richid-stack/Undead-lab/releases/tag/godot-shots`).
* **Godot build** (`godot-build.yml`): builds content, exports Windows and Linux builds, publishes them as the `godot-latest` release.

## Honest limits

* The browser cannot run this renderer (Godot web export is limited to the Compatibility renderer), so the photoreal game is a download for Windows/Linux. The three.js game stays the browser version.
* Test pictures are rendered without a GPU and without SDFGI (global illumination needs many frames to settle); on a real GPU, run with `--gi` for bounce light.
* Content, not the engine, is the ceiling: buildings are generated from footprints (real hero buildings such as the Balme Library still need hand modelling or the user's photos/video), cars have no photoreal asset in the library yet.


## Vehicles

`godot/vehicles/*.glb` (committed, about 15 MB) are real, textured Sketchfab models (CC-BY, credits in `docs/VEHICLES_CREDITS.md`) from the private library
(`richid-stack/Game-Asset`, releases `assets-vehicles`). `tools/blender/prep_vehicles.py --src <extracted zips>` scales each to its real length, puts the wheels on z = 0 and the
nose towards +X, reduces the mesh, shrinks the pictures, merges the parts and exports. `tools/blender/vehicle_flips.json` lists the models whose source faced backwards.
`build_world.py` writes `cars` into world.json (car-park bays, kerbside cars, trotros at the OSM bus stops, tuk-tuks and mopeds) and `world.gd place_cars()` draws them with MultiMesh
(visible to 320 m) with box colliders. Corolla paint colours are made at run time by copying the body-paint surface. Test flags: `--nocars`, `--nopeople`.
