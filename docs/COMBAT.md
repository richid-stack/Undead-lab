# Combat design

Short answer to "will there be real guns, real shooting and real fighting?": **yes, and it is playable now at the firing range.**
Press **▶ Play**, then the **Range** button at the top of the screen. The rules below are what the story needs (see [STORY.md](STORY.md)); what is built today is marked **[built]**.

## Principles

1. **Shooting is real.** You aim with a crosshair, bullets are cast through the physics world and hit what they hit. Spread grows when you move or fire fast, recoil kicks the camera, magazines run dry, reloads take time. No auto-aim.
2. **Guns are scarce.** This is Ghana, not an arsenal. Ammunition is a resource you have to find, and the loudest weapon in the game is a decision, not a default.
3. **The Carried are victims, not monsters.** They were recruited, not bitten (see the story). Bullets do not kill them: they stagger them and buy you seconds. What brings a Carried person home is finding and saying their name. Guns are for the people who did this to them.
4. **Noise is the cost.** Every shot makes a noise event (position, loudness). Callers and handlers react to noise. A quiet fight with a plank is slower and safer than a rifle burst. **[built: events are recorded; enemies that react arrive with M3]**
5. **No gore on the Carried.** Hits show impact and stagger, not wounds. Fighting people who need rescuing should feel wrong in the right way. Handlers and ledger-men can be harder-edged, still not gratuitous.

## Who you fight

| Who | What they are | What works against them |
| --- | --- | --- |
| **The Carried** | Recruited victims, driven by the Callers. Fast in groups, fragile. | Do not kill. Stagger, evade, hold the line (Dwennimmen), say their name to bring them home. |
| **Callers** | The ones whose voice drives a crowd. | Noise draws them. Break line of sight, silence them, or out-sing them (Akoma). |
| **Halcyon handlers** | Armed people of the fictional Halcyon Passage Group. Human, organised, shoot back. | Cover, flanking, guns, melee from behind. These are the real gunfights. |
| **Ledger-men** | Uniformed shadows of earlier eras on the sealed Hill Line, with period rifles. | Light, sound, the Stationmaster's rules; ordinary bullets stagger them. |
| **The Stationmaster** | The boss. | A set-piece, not a damage race. |

## Weapons

**[built]** detailed animated models (see the Weapons page in the lab), procedural placeholder sound, real behaviour:

| Weapon | Fire | Magazine / reserve | Notes |
| --- | --- | --- | --- |
| Pistol | semi-auto, 380 rpm | 12 / 48 | accurate when aimed, loose from the hip |
| Assault rifle | full-auto, 600 rpm | 30 / 120 | big recoil climb, bloom while sustained |
| Dane gun | single shot, 9 pellets | 1 / 16 | the traditional long gun: slow reload, huge noise, wide spread, short range |

Planned finds: police post, army checkpoint, a handler's stash, a hunter's Dane gun at a village.
Planned melee and improvised: cutlass, iron pipe, plank, fire extinguisher (spray to blind or to push), thrown bottles to make noise elsewhere.
Planned powers (Adinkra): Sankofa = Echo, Akoma = Call, Dwennimmen = Hold the line, Nkyinkyim = Slip, Aya = Endure, Funtunfunefu-Denkyemfunefu = Link.

## How shooting works now

- **Hit-scan from the crosshair.** The ray starts at the hero's head-height shoulder point and follows the camera's aim direction inside a random cone. No bullet drop or travel time yet.
- **Spread** = weapon base + bloom from recent shots + movement speed × 0.22° + a hip-fire penalty. The crosshair on screen widens to match.
- **Aiming:** right-click or **Q** (hold). The camera moves over the shoulder and narrows the field of view; the hero strafes facing the crosshair and walks slower.
- **Recoil** lifts the muzzle (camera pitch) with a little sideways drift, then partly recovers after a pause.
- **Reloading:** manual (**R**) or automatic after the magazine empties; there is a progress bar and the gun dips.
- **Physics reactions:** drums, crates and cans are real rigid bodies and get an impulse capped by their mass; steel plates ring and wobble; mannequins take 2.5× on a headshot, fall back and stand up again.
- **Feedback:** tracers, muzzle flash, sparks, dust, bullet-hole decals, hit marker (red for headshots), procedural sound with an echo off the buildings.

Controls: **Q** or right-click aim · **F** or left-click fire (pointer must be captured) · **R** reload · **1 2 3** weapons. Phones: FIRE, AIM, R and ⇄ buttons.

## In the Godot game (the photoreal build, Dec 2026)

The browser prototype above proved the rules; the Godot game (`godot/`, built by `godot-build.yml`) now has them on the real Legon campus with real characters and recorded sound.
**[built]** unless marked.

- **The hero** is a Rocketbox man or woman (**Tab** switches) in an olive uniform, helmet, plate carrier, pack and radio, seen over the shoulder. The rifle is held with both hands: the arms are solved by IK to the weapon's grips, so the hands stay on it whatever the animation does (`gear.gd`, `weapon_follow.gd`). The weapon rides the chest bone while carried low; when it is shouldered the chest's twist is taken out again (`WeaponFollow.neutral`), so the barrel points where the body points and the crosshair is true. A dropped weapon (hero or soldier down) is released from all of this and falls to the ground. The weapon rides the chest bone while carried low; when it is shouldered the chest's twist is taken out again (`WeaponFollow.neutral`), so the barrel points where the body points and the crosshair is true. A dropped weapon (hero or soldier down) is released from all of this and falls to the ground.
- **Controls:** WASD move · Shift run · Space jump · mouse look · left click fire · right click aim · R reload · 1 AK-12 · 2 MP5 · 3 Remington 870 · 4 pistol (or the wheel) · Esc frees the mouse. Run with `--peace` and the soldiers never react.
- **Shooting:** hit-scan from the crosshair inside a spread cone (`player.gd`, numbers in `weapons.gd`). Spread = weapon base + bloom + movement; the crosshair opens to match. Recoil kicks the muzzle and the weapon model; the muzzle settles back part of the way. Shotgun fires nine pellets. Damage falls off with range. Ammunition is counted per weapon; an empty magazine clicks and reloads by itself.
- **Look and sound** (`fx.gd`): muzzle flash with a light, tracers (every second round for rifles), dust and sparks by surface (earth, concrete, metal), bullet-hole decals, hit marker (red for a headshot), recorded gunshots, reloads, ricochets and body falls from Freesound CC0 ([AUDIO_CREDITS.md](AUDIO_CREDITS.md)).
- **Armed patrols = Halcyon handlers** (`soldier.gd`): squads of three or four walk the campus roads in woodland, olive, black or desert uniforms with the weapons and kit of `GEAR_CREDITS.md`. A handler who sees the hero within 26 m, or hears a shot (rifles carry about 170 m), stops, shoulders his weapon and fires bursts; the squad joins in. His shots miss more at range and when you move, and each hit does a quarter of the weapon's damage so a firefight can be survived. Health regenerates after six quiet seconds; if you go down you drop the weapon and are back at the entrance after a few seconds.
- **They can be killed:** 100 health, headshots ×2.5; they stagger, then fall the way the bullet was going and drop the weapon on the ground.
- **Students and staff** are never hurt: a bullet that lands on one only makes them run away from you. This keeps principle 3 and the "no gore" rule.
- **Not built yet:** handlers moving to flank or take cover (they stand and shoot, no navmesh), first-person view, melee, ragdolls, the Carried and the Callers, rifle idle/aim animations (the hero stands in a generic idle with the rifle held by IK), strafing animations, shell ejection, interiors, phones.

## Honest limits of the prototype

- Gun models are procedural (bevelled, multi-part, with working parts), not scanned: good for a browser game, not photogrammetry. Seen from behind the shoulder a gun is foreshortened, as in any third-person shooter. Recorded sounds still come later (see [REALISM.md](REALISM.md)).
- Hands: fingers curl around the grips, but thumbs are not posed and the hero's hands are the stock rig's.
- Hit-scan only. Strafing while aiming plays the forward walk animation (no strafe/back clips yet). The cape looks like a flat slab when not aiming.
- Mannequins are static targets. Real enemies (hit reactions, ragdolls, cover, perception) arrive with M3 and the navmesh.
- The touch layout has not been tested on a real phone.
- Graphics are "good browser game", not console-grade.

## Next steps

1. Enemies with perception that reacts to noise events (M3), hit reactions and ragdolls (Rapier).
2. Melee: swing arcs, stagger, stealth takedowns from behind.
3. Cover and a basic handler AI that flanks.
4. Recorded audio, shell ejection, reload animations that move the hands to the magazine; bullet travel time for long shots.
5. Adinkra powers wired to the combat loop (Echo first: replays the last noise to draw enemies away).
