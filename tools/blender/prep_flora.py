"""
Palms, garden shrubs and a power pole for the Legon scene, from the Sketchfab models in the private library (CC-BY, see docs/FLORA_CREDITS.md).

    python tools/blender/prep_flora.py --src <folder with the extracted library zips> --out godot/flora [--only palm_royal]

Each model is scaled to a real height, stood on z = 0 with its trunk (or its middle) at the origin, reduced, its parts merged into one mesh, its pictures shrunk,
and leaf materials switched to alpha-cut (so leaves cast proper shadows and cost no sorting). Exported as GLB.
"""
import argparse, glob, math, os, sys
import bpy
from mathutils import Vector

ap = argparse.ArgumentParser()
ap.add_argument('--src', required=True)
ap.add_argument('--out', default='godot/flora')
ap.add_argument('--only', default='')
ap.add_argument('--maxtex', type=int, default=1024)
args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
os.makedirs(args.out, exist_ok=True)

# name: source file, real height (m), face budget
MODELS = {
    'palm_royal':   dict(src='realistic-palm-tree-4-free', H=15.0, faces=9000),
    'palm_coconut': dict(src='palm-tree-realistic', H=11.0, faces=2500),
    'palm_fan':     dict(src='realistic-hd-windmill-palm-1-25', H=4.2, faces=14000),
    'palm_date':    dict(src='realistic-palm-tree-free', H=6.5, faces=14000),
    'bush_ixora':   dict(src='realistic-hd-chinese-jungle-geranium-1-10', H=1.1, faces=7000),
    'bush_green_a': dict(src='realistic-hd-chinese-jungle-geranium-6-10', H=1.3, faces=5000),
    'bush_green_b': dict(src='realistic-hd-chinese-jungle-geranium-7-10', H=1.2, faces=7000),
    'bush_hibiscus': dict(src='realistic-hd-chinese-hibiscus-6-20', H=1.8, faces=8000),
    'elephant_ear': dict(src='elephant-ear-bush', H=1.1, faces=2300),
    'pole_wood':    dict(src='13-8kv-power-pole', H=10.0, faces=1100),
    # street furniture (Sketchfab pack sketchfab-streetprops, CC-BY): arm = turn it so the lamp arm / open side points to +X, long_x = long side along X
    'lamp_road':    dict(src='street-lamp', H=9.0, faces=900, arm=True),
    'lamp_vintage': dict(src='vintage-lamp-post', H=4.2, faces=3000, arm=True),
    'pole_concrete': dict(src='rural-area-old-concrete-electric-utility-pole', H=9.5, faces=2500, arm=True),
    'bollard':      dict(src='concrete-bollard-scan-01-retopologized', H=0.85, faces=1200),
    'bins':         dict(src='trash-can', H=1.05, faces=2800, long_x=True),
    'dumpster':     dict(src='dumpster', H=1.5, faces=1100, long_x=True),
    'bus_shelter_a': dict(src='modern-bus-stop-shelter', H=2.7, faces=3500, long_x=True),
    'bus_shelter_b': dict(src='bus-stop-shelter', H=2.7, faces=700, long_x=True),
    'bench':        dict(src='outdoor-bench-low-poly', H=0.45, faces=350, long_x=True),
    'billboard':    dict(src='billboard', H=2.2, faces=3000),
    'fountain':     dict(src='simple-fountain', H=3.0, faces=5000),
}


def find(src):
    hits = glob.glob(os.path.join(args.src, '**', src + '.glb'), recursive=True)
    if not hits: raise SystemExit('model not found: ' + src)
    return hits[0]


def prep(name, cfg):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=find(cfg['src']))
    sc = bpy.context.scene
    meshes = [o for o in sc.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    keep = set(meshes)
    for o in list(sc.objects):
        if o not in keep: bpy.data.objects.remove(o, do_unlink=True)
    total = sum(len(o.data.polygons) for o in meshes)
    if total > cfg['faces']:
        ratio = max(0.1, cfg['faces'] / total)
        for o in meshes:
            if len(o.data.polygons) < 150: continue
            md = o.modifiers.new('dec', 'DECIMATE'); md.ratio = ratio; md.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier='dec')
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; me = ob.data
    co = [v.co.copy() for v in me.vertices]
    mn = Vector((min(c.x for c in co), min(c.y for c in co), min(c.z for c in co))); mx = Vector((max(c.x for c in co), max(c.y for c in co), max(c.z for c in co)))
    s = cfg['H'] / (mx.z - mn.z)
    base = [c for c in co if c.z < mn.z + (mx.z - mn.z) * .04]
    bx = sum(c.x for c in base) / len(base); by = sum(c.y for c in base) / len(base)
    from mathutils import Matrix
    me.transform(Matrix.Translation((-bx, -by, -mn.z))); me.transform(Matrix.Scale(s, 4)); me.update()
    if cfg.get('arm'):                                                            # lamp arm: the highest part of the model, to +X
        top = [v.co for v in me.vertices if v.co.z > cfg['H'] * .85]
        cx = sum(c.x for c in top) / len(top); cy = sum(c.y for c in top) / len(top)
        if math.hypot(cx, cy) > .15: me.transform(Matrix.Rotation(-math.atan2(cy, cx), 4, 'Z')); me.update()
    if cfg.get('long_x'):
        xs_ = [v.co.x for v in me.vertices]; ys_ = [v.co.y for v in me.vertices]
        if max(ys_) - min(ys_) > max(xs_) - min(xs_): me.transform(Matrix.Rotation(math.pi / 2, 4, 'Z')); me.update()
        cx = (max(v.co.x for v in me.vertices) + min(v.co.x for v in me.vertices)) / 2; cy = (max(v.co.y for v in me.vertices) + min(v.co.y for v in me.vertices)) / 2
        me.transform(Matrix.Translation((-cx, -cy, 0))); me.update()
    for m in me.materials:
        if m is None or not m.use_nodes: continue
        b = m.node_tree.nodes.get('Principled BSDF')
        if b and b.inputs['Alpha'].links:
            m.blend_method = 'CLIP'; m.alpha_threshold = 0.5
            if hasattr(m, 'shadow_method'): m.shadow_method = 'CLIP'
        else:
            m.blend_method = 'OPAQUE'
    cap = 512 if name.startswith(('bush', 'elephant')) else args.maxtex          # shrubs are small on screen
    for im in bpy.data.images:
        w, h = im.size
        if w > cap or h > cap:
            k = cap / max(w, h); im.scale(max(8, int(w * k)), max(8, int(h * k)))
    return ob


def export(ob, name):
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    out = os.path.join(args.out, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_materials='EXPORT', export_yup=True, export_apply=True, export_image_format='AUTO')
    xs = [v.co for v in ob.data.vertices]
    ext = [max(c[i] for c in xs) - min(c[i] for c in xs) for i in range(3)]
    print('wrote', name, os.path.getsize(out) // 1024, 'KB', len(ob.data.polygons), 'faces', 'size', [round(x, 2) for x in ext])


if __name__ == '__main__':
    only = [x for x in args.only.split(',') if x]
    for name, cfg in MODELS.items():
        if only and name not in only: continue
        export(prep(name, cfg), name)
