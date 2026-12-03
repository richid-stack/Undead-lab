#!/bin/bash
# Render screenshots of a Godot scene with software Vulkan (no GPU needed). Usage: tools/godot_render.sh <outdir> [shots]   env GODOT=path to the godot binary
set -e
HERE="$(cd "$(dirname "$0")/.." && pwd)"; GODOT="${GODOT:-godot}"; OUT="${1:-$HERE/docs/screens/godot}"; SHOTS="${2:-street,close,aerial}"; SCENE="${SCENE:-res://scenes/lookdev.tscn}"
mkdir -p "$OUT"
ICD="$(ls /usr/share/vulkan/icd.d/lvp_icd*.json 2>/dev/null | head -1)"
export VK_ICD_FILENAMES="${VK_ICD_FILENAMES:-$ICD}"
"$GODOT" --headless --path "$HERE/godot" --import > "$OUT/import.log" 2>&1 || true
xvfb-run -a -s "-screen 0 1600x900x24" "$GODOT" --path "$HERE/godot" --rendering-driver vulkan --resolution 1600x900 "$SCENE" -- --out="$OUT" ${GODOT_ARGS} ${WALK:+--walk=$WALK} ${WALK:---shots="$SHOTS"} 2>&1 | grep -v ALSA | tail -40
