# What Legon looks like: notes from the reference photos and videos

Sources: the 17 campus photos (aerials, Balme Library and its tower, the entrance sign) and the two videos in the `Campusvideos` release (a 2022 ground-level campus tour and a drone tour). They are reference only; no frame is used in the game.
**Every build and every render is checked against these notes** (and against fresh frames pulled from the videos), because the first thing that goes wrong is the generic look.

## Buildings

* **Roofs: clay pantiles, orange-red, pitched (hipped or gabled), with deep eaves.** This is the single biggest cue from the air: almost every older hall, block and house has one. Newer hostels and the 6-7 storey blocks have flat or very low roofs, some in dark red sheeting.
* **Walls: whitewash and cream**, not grey. Older halls have a **red-painted band along the foot of the wall** (about 0.9 m), dark brown timber trim, shuttered windows, arcaded verandas with arches, **white lattice / breeze-block screen walls**, and rubble-stone retaining walls and steps.
* New blocks: white/cream concrete with long balcony galleries, dark rails, coloured (teal/blue) doors and shutters, window air-conditioners, water tanks beside them.
* Hero: the **Balme Library**: a white block with red-tile roofs, a white clock tower with a red-tile cap, a statue on the lawn in front, a wide paved forecourt, fountains and a long axis (Central Avenue) with the roundabout.

## Ground

* Roads: dark asphalt, **white dashed centre line**, white edge lines, concrete kerbs painted white/black, concrete drain channels with grating beside the road, patched potholes.
* **Interlocking pavers** (pinkish brown) for footpaths and car parks; red-brown **laterite soil** shows through at edges and in bare patches; lawns are cut short and bright green; round beds with a statue on the roundabouts.
* Low rubble-stone walls along the road, white-painted bollards, tall grey lamp poles, blue-and-white University of Ghana sign boards, green bins.

## Trees and plants

* Huge spreading **rain trees / African locust / mahogany** with thick grey-brown trunks and wide flat crowns, in rows along the athletic oval and the avenues; **royal and fan palms** at the roundabouts; **frangipani**, ornamental palms along the walkways, spiky agave beside the road, potted plants in whitewashed pots.
* Sky: warm, often hazy (harmattan), soft clouds; the light is bright but not harsh.

## Life

* Cars parked along every road: SUVs (Kia Sportage, Honda CR-V, Hyundai), sedans, white minibuses (trotro). Motorbikes (okada) with riders. Students walking in small groups.

## What the Godot build does about each point (and what is still missing)

| Point | State |
| --- | --- |
| Clay-tile pitched roofs | **Done** (`hip_roof` in `build_world.py`, `roof_tile.gdshader`) |
| White/cream walls | **Done** (palette); red wall base band: next |
| Window screens, arches, verandas | Missing |
| Interlocking paver paths, drains, kerbs | Partly (pave material exists, drains missing) |
| Palms, bigger rain trees | **Done**: real scanned palms and shrubs (docs/FLORA_CREDITS.md) and wide-crowned scanned shade trees (Royal poinciana x4 incl. one in red bloom, Chinese banyan; docs/TREES_CREDITS.md; scan up close, thinned scan mid-range, impostor far away: four renders of the real tree, three from the side and one from above, lit as if facing the sun; the land beyond the map edge is wooded with the same impostors, ~5-9k of them). Missing: a true rain tree (Samanea) and mango/neem scans (none of good quality found on Sketchfab) |
| Lamp posts, signs, bollards, bins | **Partly done**: real models (docs/FLORA_CREDITS.md): road lamps with the arm over the carriageway (~190), concrete and wooden power poles, bus shelters at the OSM bus stops, benches and wheelie bins by the public buildings, dumpsters behind others, a few billboards on the big roads, bollards and globe lamps on the library forecourt. Missing: road signs, Ghana-specific signage/adverts, street-name boards, drains, traffic lights, power lines between the poles |
| Parked cars, trotros, motorbikes, tuk-tuks | Done: 16 real textured CC-BY models from the private library (Corolla in 5 paints, Hilux-type pickups, Fortuner, Innova, Civic, trotro vans, mopeds ...), placed in car parks, along kerbs and at bus stops. Credits: docs/VEHICLES_CREDITS.md. Missing: moving traffic, Kia/Sportage-type SUVs, Ghana number plates (the T1 van still wears a German plate) |
| Balme Library + tower hand-modelled | **Mostly done** (`tools/blender/balme.py`): the real OSM plan (double quadrangle, 160 m wide) with a clay-tile hip roof on every arm, raised central hall, 5 m clock tower with louvred belfry and red cap, arched porch with steps, paved forecourt and a statue on its plinth. wing arcades with balcony galleries, and the fountain pool in front (OSM way 'Balme Library Fountain', three tiered fountains in a stone-rimmed basin). Missing: the brown timber lattice on the wings, window shutters and white frames, a better statue, the roundabout, interior |
