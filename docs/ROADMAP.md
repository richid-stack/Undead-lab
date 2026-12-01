# Roadmap

Target: a third-person browser game (phones and desktops) set in and around the University of Ghana, Legon, with survivors, the infected ("the Carried") and everyday NPCs.
Story: [STORY.md](STORY.md). Realism plan (what "photoreal" can mean in a browser, and what we need from you): [REALISM.md](REALISM.md).
Order matters: each milestone is playable or visible on its own.

## Honest quality ceiling

- Browser + phone GPUs mean "photoreal" is achieved with **good source assets plus shaders**, not with raw geometry counts.
  Real OpenStreetMap footprints give real layouts; they do not give detailed buildings. Detail comes from procedural architecture rules and texture sets.
- Unreal-class fidelity is not a realistic target in a browser. Convincing, dense, atmospheric, and a believable Ghana is.

## M1: Character lab (done)
Six collections (Weapons holds the gun models; **Choose hero** holds the playable people), bio shader, scanned head, gear, retargeted animation, quality tiers, CI, Pages deploy.

**Humans collection is still scanned-head busts on pedestals, not full bodies.** Putting the scanned head on a rigged, dressed body is the next character task, and it comes before NPCs because NPCs reuse it.

Known rough spots: the eyes on the scanned-head busts protrude and have no eyelids, the Walker's visor is a flat green shape, Vanguard visor reads flat, Aegis cape reads as a flat panel, Survivor grime/wounds are subtle, cracks look like a regular Voronoi pattern, portrait/mobile layout is not checked.

## M2: Playable character in a test street (first version done)
Done: press **Play** (or `?play=1`). Third-person hero (Rapier kinematic controller: capsule, steps up to 36 cm, slopes, gravity, jump), idle/walk/run blended by real speed,
follow camera with wall collision and zoom, keyboard + mouse (drag or pointer-lock) + touch (stick, look-drag, jump, run), and a walled test street at golden hour with
an asphalt road, drains, shops with signs, kiosks, a chop bar, a container shop, an unfinished concrete frame, compound houses, poles with wires and foliage trees.
Everything solid has a collider; `tests/play.cjs` checks walking, running, jumping, wall collision and the return to the lab.
**Shooting prototype (done):** over-the-shoulder aim, pistol / assault rifle / Dane gun, spread, recoil, magazines and reloads, hit-scan through Rapier, tracers, muzzle flash, impact effects, decals,
hit markers, noise events, procedural gun audio, detailed animated gun models (shared with the Weapons lab page; arms use IK and the fingers curl round the grips), and a firing range (steel plates, physics drums / crates / cans, mannequins with headshots). `tests/shoot.cjs` covers it. Design: [COMBAT.md](COMBAT.md).
**Playable people (done):** the Choose hero page (click a person, choose what they wear, press *Play as …*): two women and two men built from the free CC0 MakeHuman assets, each with their own face and build and a **bare body underneath**. Hair (10 styles), outfit (12), shoes (6) and hat (2) are separate real garments the player picks (remembered per hero); Idle / Walk / Run are retargeted from Mixamo clips; authored two-hand gun grips (pistol, rifle, Dane gun); the same shooting, IK and tests as the first hero. `tests/people.cjs`.
Limits: the library's clothes are casual / formal / work / sport pieces (no Kente, Ankara or school uniform yet: more CC0 packs exist, or they can be made); logos were painted out of the tees; a few outfits are one piece (shirt + trousers); faces are shaped by modifiers, not scans (volunteer scans would still be better); no cloth physics; the body has no underwear (a bare body is shown only if a player picks no outfit - the picker always keeps one).
Still to do: crouch, gamepad, interaction prompts (doors, shops), day/night cycle, footsteps/ambient audio, vehicles, interiors, recorded gun sound, shell ejection, strafe animations.

## M3: NPCs
- **Pedestrians and survivors**: the existing rigs, re-skinned per NPC by the bio shader (skin tone, clothing colours, wear), so one skeleton gives a varied crowd.
  Add Ghana-appropriate clothing sets (wax-print cloth, school uniforms, work wear, market-trader aprons).
- **Zombies**: shamble, run, lunge, attack, ragdoll on death.
- **Movement**: recast-navigation navmesh baked from the world geometry; crowd agents avoid each other and obstacles.
- **Behaviour**: state machines (idle, wander on pavements, flee, hide, trade, chase, attack); hearing/sight perception for zombies.
- **Budget**: an NPC limit per quality tier (for example ~25 on phones, ~100 on desktop), distance LOD, and far NPCs updated at a lower rate.
- Vendors and shopkeepers as stationary NPCs with dialogue.

## M4: Real-place world from OpenStreetMap
Pipeline (all scripted, repeatable for any neighbourhood):
1. **Fetch** buildings, roads, footpaths, water/drains, landmarks, shops for a chosen area via the Overpass API.
   The AI workspace cannot reach Overpass, so this runs on your machine or in a GitHub Action, which commits the result to `data/osm/`.
2. **Build**: project lat/lon to local metres; extrude building footprints (height from `height` / `building:levels`, else a style default);
   roads as ribbons by road class; kerbs, open drains, pavements, shoulders of red laterite; terrain from a public elevation model.
3. **Dress** with Ghanaian detail by rule: compound houses with walls, gates and courtyards; corrugated-zinc and pitched roofs; shopfronts and kiosks;
   unfinished buildings with rebar and block; billboards; electricity poles and cables; street vendors and market stalls; trotros, taxis and okada.
4. **Stream** the world in ~100 m chunks with instanced props, building LODs and a baked navmesh per chunk.
5. **Attribution**: "© OpenStreetMap contributors" in-game.

**First area: University of Ghana, Legon and its surroundings** (Madina, Okponglo, Haatso, East Legon), chosen by the project owner, who knows it well. Run `npm run osm` (or the "Fetch OSM" Action, template in `docs/workflows/fetch-osm.yml`) to download the data into `data/osm/legon.json`.
Start with one small area (a few hundred metres, around the Night Market and library) as a vertical slice, then widen to the whole campus, then the surroundings, then more of Accra.
Design the data format so it scales to the wider country, but do not build all of it up front.

**Status (Nov 2026).** The whole University of Ghana map (about 2,800 buildings, 1,570 roads and paths, 19k trees, 15k shrubs, 1,050 street lights) is built from OpenStreetMap and is walkable (`?play=1&map=legon`, `src/game/legon.js`).
Done: real CC0 photo materials (roof tiles, plaster, concrete, asphalt, red earth, grass, pavers, bark), a procedural sky with moving clouds, shadows, bus shelters at the 70 mapped bus stops, zebra crossings at the mapped crossings, benches, bins, fountains, traffic signals, road edge lines, name labels.
Exterior detail pass (Nov 2026): every facade has a real normal map (recessed windows, louvre blades, ledges, sills, slab edges), some windows sit behind burglar bars, buildings get a plinth or painted base band, fascia boards, soffits and capped ridges and hips, parapet coping on flat roofs, duller older roofs, and instanced water tanks, rooftop stair heads, wall-mounted AC units and downpipes (about 6,600 AC units, 3,000 downpipes, 330 tanks).
Still rough: generic building shapes, no verandas or porches, no doors on generic buildings (only the Balme Library has real ones), and the trees are low-detail stand-ins.
Students (Nov 2026): 12 different students (6 men, 6 women, 11 different outfit-and-hair combinations) walk the real footpaths and road edges around you in ones and twos, and wait at bus stops; you cannot walk through them and they cannot be shot. Limits: the asset pack holds only a few face and body shapes (one skin texture per sex, tinted), the clothing catalogue has 12 outfits, nobody sits, talks, runs or reacts to you, and each student costs about 40,000 triangles (no low-detail version yet).
Elevation (Dec 2026): the ground is real hills. Heights come from public SRTM terrain tiles via the "Fetch elevation" GitHub Action (`npm run elevation` on your own computer does the same) and are committed as `data/elevation/legon.json`, a 20 m grid. The campus spans about 120 m from lowest to highest, and the Balme Library sits about 10 m above the Main Entrance on a levelled plaza. The hero walks and runs up and down slopes, roads, paths, fences, poles, street lights, trees, bus stops and students all sit on the ground, and buildings stand on a footing level with a concrete plinth down to the low side. Limits: the source is 30 m resolution and a surface model (tree tops and roofs leak in, even after smoothing), so small features are missing (kerbs, road cuttings, embankments, stream beds) and some slopes are noisier than the real ground; ponds and streams follow the slope instead of lying level; small buildings have no levelled pad of their own.
Next, in this order: (1) vehicles: trotros, taxis, okada and cars, built in code or from models the owner supplies with a clear licence, (2) stairs and the upper floor of the Balme Library, then more enterable interiors (lecture halls, a hall common room, Night Market stalls), (3) hand-built landmark buildings from the owner's photos (Balme Library, Great Hall, the halls, Night Market).
There is no railway inside the mapped area.

**Interior: the Balme Library (ground floor, Nov 2026).** The library footprint from OpenStreetMap (outer ring plus four courtyards) is walked inside: 44 doorways and windows with real reveals, glass and frames, a paved landing in front of each outside door, corridors round the courtyards, rooms behind doorways, 228 book stacks with rows of books, 49 reading tables with 197 chairs, 86 ceiling fans, 203 light panels and a few real lights near the player.
Rooms are classified by size (reading hall, stacks, office, corridor) and furnished by kind; a flood-fill test checks that no room is sealed off (`info.sealed` is 0). The layout is generated, **not** a copy of the real rooms: it is a stand-in until the owner's interior photos arrive.
Still missing: stairs and the upper floor (windows upstairs show a dark room, the floor above is not enterable), librarian desks, notice boards, signage, people, and the real room layout. Needs a real-GPU performance check (about 600 instanced shelf blocks and 200 chairs are drawn only within the building radius plus 40 m).

## M5: Gameplay
Combat beyond the range ([COMBAT.md](COMBAT.md)): enemies that hear noise and shoot back, melee and stealth takedowns, cover, Adinkra powers, ragdolls. The Carried are rescued, not killed; guns are for handlers and ledger-men.
Missions, interiors (hand-built or templated rooms), vehicles, hiding places, interactions, dynamic events (zombie surges, power cuts), day/night and weather, audio (Howler), save games.

## M6: Quality and scale
- Better character sources (licensed or commissioned), replacing the Mixamo-derived rigs.
- Texture baking via Blender (`bpy`, headless) if assets must also go to another engine.
- Mesh and texture compression (meshopt, KTX2), loading screens, performance budgets on mid-range phones.
- Decide the three.js upgrade path from 0.160.

## Decided
- Story: *Sankofa Line* (docs/STORY.md). Rescue over killing: you bring the infected back by finding and saying their names. Powers come from Adinkra symbols. No real company is named; the scam in the story follows the documented pattern of fake overseas-job offers.
- First area: University of Ghana, Legon and surroundings, plus imagined additions (a sealed colonial rail spur, a night train, an abandoned suspended tram).

## Needs your input
- Correct the landmark list in docs/STORY.md and say where campus feels most alive to you.
- Reference photos of campus corners, and any recordings of campus sounds (see docs/REALISM.md).
- ~~Hero: Kwesi, a woman, or a choice at the start?~~ Decided: choice at the start, both genders (the Choose hero page). Tell me the names you want.
- Whether you can scan volunteers' faces (with written consent) for the main cast.
- Public or private repo (see `docs/ASSETS.md`).
