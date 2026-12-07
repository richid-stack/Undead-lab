#!/usr/bin/env bash
# Make everything the Godot game needs that is not stored in git: library assets (CC0/MIT), the Legon world (Blender from OpenStreetMap + SRTM), decimated tree props.
# Needs: python 3.11 with  pip install bpy shapely numpy pillow scipy
set -euo pipefail
cd "$(dirname "$0")/.."
python3 tools/fetch_assets.py
python3 -I tools/skintone.py godot/assets/rocketbox-avatars
python3 -I tools/cloth_mask.py godot/assets/rocketbox-avatars
python3 tools/blender/build_world.py --out godot/world --radius "${RADIUS:-850}"
# the scanned shade trees (poinciana, banyan ...) are made once by tools/blender/prep_trees2.py and committed in godot/trees; nothing to build here
