#!/bin/bash
# Render screenshots of a Godot scene with software Vulkan (no GPU needed). Usage: tools/godot_render.sh <outdir> [shots]   env GODOT=path to the godot binary
# With shots = all, the views are rendered in BATCHES separate Godot processes (default 4): the whole campus with its people and soldiers is heavy, and one process for everything has been killed on the runner.
set -e
HERE="$(cd "$(dirname "$0")/.." && pwd)"; GODOT="${GODOT:-godot}"; OUT="${1:-$HERE/docs/screens/godot}"; SHOTS="${2:-street,close,aerial}"; SCENE="${SCENE:-res://scenes/lookdev.tscn}"; BATCHES="${BATCHES:-4}"
mkdir -p "$OUT"
ICD="$(ls /usr/share/vulkan/icd.d/lvp_icd*.json 2>/dev/null | head -1)"
export VK_ICD_FILENAMES="${VK_ICD_FILENAMES:-$ICD}"
"$GODOT" --headless --path "$HERE/godot" --import > "$OUT/import.log" 2>&1 || true
run() { xvfb-run -a -s "-screen 0 1600x900x24" "$GODOT" --path "$HERE/godot" --rendering-driver vulkan --resolution 1600x900 "$SCENE" -- --out="$OUT" ${GODOT_ARGS} "$@" 2>&1 | grep -v ALSA | tail -40; }
if [ -n "$WALK" ]; then run --walk=$WALK
elif [ "$SHOTS" = "all" ] && [ "$BATCHES" -gt 1 ]; then
  for ((b = 0; b < BATCHES; b++)); do echo "=== batch $((b + 1)) of $BATCHES"; run --shots=all --batch=$b/$BATCHES; done
else run --shots="$SHOTS"; fi
