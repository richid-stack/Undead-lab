# Assets and licences

Know this before the game is shared or sold. This is a summary, not legal advice.

## How the models get into the project

The binary models are **not committed to this repo**. `tools/fetch-assets.mjs` downloads them from the three.js examples
(tag `r160`) and, for the playable people, from one pinned commit of the open `NastyFFM/HumanGenWeb` repository (a web-ready copy of the CC0 MakeHuman community assets), into `public/models/` and checks each file against a SHA-256, so you always get exactly the files the game was built with.
It runs automatically before `npm run dev` and `npm run build`, including in the GitHub workflows.

| Asset | Where from | Terms | Action |
| --- | --- | --- | --- |
| Head scan (`head/*`) | Infinite / Lee Perry-Smith, triplegangers.com, via three.js examples | CC-BY 3.0: free use **with credit**. Credit is shown in the app and in `assets-licenses/head-scan-LeePerrySmith.txt`. | Keep the credit. |
| Soldier, Xbot, Michelle | three.js examples; the rigs and animations originate from Mixamo | Adobe Mixamo terms: usable inside projects, but **not redistributable as standalone files**. | Fine for prototyping. The repo does not contain the files, but a deployed game still serves them to players. Before a commercial release, confirm the terms for your use, or replace them with licensed or self-made characters. |
| People: body mesh, 700+ shape modifiers, skins, hair, clothes, shoes, hats, eyes, skeleton (`mh/*`, 115 files, 24 MB; list and hashes in `tools/mh-manifest.json`) | The MakeHuman community's system assets (makehumancommunity.org), CC0, as converted for the web by `NastyFFM/HumanGenWeb` (app code MIT, data CC0), pinned to commit `a8ee33f9…` | CC0 public domain: no credit required, credit is given anyway. The tees' MakeHuman logo is painted out at load time (`LOGO_PATCHES` in `mh.js`). | If that repo is ever deleted the build fails loudly (the SHA check): fork it into your own GitHub account and change `repo` in `tools/mh-manifest.json`. To add more items (the library has more CC0 packs: shirts, trousers, dresses, hats, glasses, gloves, underwear) record the new file list and run `node tools/mh-manifest.mjs`. |
| three.js | MIT | Keep the licence notice (Vite does this in the build). | - |
| Everything in `src/` | Written for this project | You own it; no licence file chosen yet. | Add a `LICENSE` when you decide. |

## Real photo textures (the Legon map)

`public/textures/pbr/<name>/{color,normal,rough}.jpg` are **CC0** PBR materials from [ambientCG](https://ambientcg.com) and [Poly Haven](https://polyhaven.com), resized to at most 1024 px and re-encoded as JPEG.
They are committed to the repo (about 8 MB) because they are small and public domain. CC0 needs no credit; credit is given anyway.
The AI workspace cannot reach those two sites, so the copies come from the `zuujis-cc0` mirror repositories on GitHub (also CC0, each with a `MANIFEST.tsv` of SHA-256 hashes).
`tools/pbr-sources.json` records, for every file, the asset, the source page, the mirror repository, the path it came from and the SHA-256 of the original, so any file can be checked against the source.

| Name in the game | Asset | Mirror repository |
| --- | --- | --- |
| `roof_clay` | [clay_roof_tiles_02](https://polyhaven.com/a/clay_roof_tiles_02) (Poly Haven) | `polyhaven-textures-ceramic` |
| `roof_clay2` | [RoofingTiles014A](https://ambientcg.com/a/RoofingTiles014A) (ambientCG) | `ambientcg-materials-roofing-tiles` |
| `plaster` | [Plaster001](https://ambientcg.com/a/Plaster001) (ambientCG) | `ambientcg-materials-more-5` |
| `plaster2` | [Plaster003](https://ambientcg.com/a/Plaster003) (ambientCG) | `ambientcg-materials-more-5` |
| `asphalt` | [Asphalt004](https://ambientcg.com/a/Asphalt004) (ambientCG) | `ambientcg-materials-asphalt` |
| `asphalt2` | [Asphalt001](https://ambientcg.com/a/Asphalt001) (ambientCG) | `ambientcg-materials-asphalt` |
| `laterite` | [Clay001](https://ambientcg.com/a/Clay001) (ambientCG) | `ambientcg-materials-more-2` |
| `grass` | [Grass006](https://ambientcg.com/a/Grass006) (ambientCG) | `ambientcg-materials-grass` |
| `grass2` | [Grass003](https://ambientcg.com/a/Grass003) (ambientCG) | `ambientcg-materials-grass` |
| `paver` | [PavingStones003](https://ambientcg.com/a/PavingStones003) (ambientCG) | `ambientcg-materials-paving-stones` |
| `concrete` | [Concrete034](https://ambientcg.com/a/Concrete034) (ambientCG) | `ambientcg-materials-concrete-2` |
| `bark` | [Bark001](https://ambientcg.com/a/Bark001) (ambientCG) | `ambientcg-materials-bark` |
| `palm_bark` | [palm_tree_bark](https://polyhaven.com/a/palm_tree_bark) (Poly Haven) | `polyhaven-textures-wood-3` |
| `floor` | [Marble018](https://ambientcg.com/a/Marble018) (ambientCG) | `ambientcg-materials-marble` |
| `ceiling` | [OfficeCeiling001](https://ambientcg.com/a/OfficeCeiling001) (ambientCG) | `ambientcg-materials-more-4` |
| `wood` | [Planks003](https://ambientcg.com/a/Planks003) (ambientCG) | `ambientcg-materials-planks` |

`src/game/pbr.js` loads them; a set that fails to load falls back to the procedural stand-in, so the map still builds.

## Furniture models (Balme Library interior)

`public/props/<name>/` holds six **CC0** glTF models from [Poly Haven](https://polyhaven.com) at 1k texture size (about 6 MB in total), used for the enterable library: `SchoolChair_01`, `SchoolDesk_01`, `steel_frame_shelves_01`, `ceiling_fan`, `metal_office_desk`, `WoodenTable_01`.
They come from the `zuujis-cc0` mirror repositories (`polyhaven-models-furniture`, `polyhaven-models-electronics-and-appliances`), and `tools/props-sources.json` records the page, mirror repository and SHA-256 of every file.
They live in `public/props`, not `public/models`, because `public/models` is git-ignored. `src/game/interior.js` loads them, flattens each into one geometry and instances them; if one fails to load, a plain box stands in.
Book rows, shelf frames, tables, light panels and the floor, ceiling and wall finishes are generated in code, so those need no files.

## Reference photos and videos (not used as game assets)

The photos and the two campus videos (`Campusvideos` release) are used **only as visual reference** for how Legon looks (colours, roof tiles, tree shapes, road and kerb details). No frame is copied into the game.
The videos are third-party YouTube content, so they should not stay in a public repository for long: keep them in a private place once the look is captured.

## Files that must not be used

The `asset` release holds four Unreal Engine marketplace packs (Ultra Dynamic Sky, Cinemotion, two templates). They are Unreal-only `.uasset` files, and the archives contain Telegram link files that are typical of unauthorised copies.
They are not used, extracted or converted anywhere in this project, and they should be removed from the public repository. The sky and the camera sway are written from scratch instead.

## Hosting

GitHub Pages is free only for **public** repos. Cloudflare Pages and Netlify have free tiers that can deploy from private repos.

## Where better character assets come from

The photo-scanned head is the only truly photoreal asset today. The bodies are stylised rigs made more convincing by shaders and gear.
The biggest quality jump is better source assets:

- Commission or buy character meshes with proper scans/textures, and check the licence allows web distribution.
- CC0 texture libraries (Poly Haven, ambientCG) are good for environments. They are not reachable from the AI workspace's network, but their GitHub mirrors are (see above), and that is where the Legon textures come from.
- Do not use ripped game assets or Google 3D map tiles; their terms forbid it.

## Map data (when the Ghana world is added)

OpenStreetMap data is ODbL: show "© OpenStreetMap contributors" in the game, and if you publish a derived map database, that database stays open under ODbL.
Renders and gameplay built from it are fine.

Terrain heights (`data/elevation/legon.json`) come from the Mapzen/Tilezen terrain tiles on AWS (a public dataset), which in Ghana are SRTM data (NASA/USGS, public domain); the tile provider asks for the credit shown in the game's footer, and the full source list is at https://github.com/tilezen/joerd/blob/master/docs/attribution.md.
