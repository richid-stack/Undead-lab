"""
Real car models for the Legon scene: take the Sketchfab vehicle models in the private library (CC-BY / CC0, see docs/VEHICLES_CREDITS.md), and make
game-ready copies: scaled to the real size of the car, wheels on z = 0, nose towards +X, simplified, all parts merged into one mesh (a few material
surfaces), pictures shrunk, exported as GLB for Godot.

    python tools/blender/prep_vehicles.py --src <folder with the extracted library zips> --out godot/assets/vehicles [--only corolla,sprinter]

Paint variants: a model may list a paint material and some colours; each colour is exported as its own GLB (corolla_silver.glb ...).
"""
import argparse, glob, math, os, sys, json
import bpy
from mathutils import Vector, Matrix

ap = argparse.ArgumentParser()
ap.add_argument('--src', required=True)
ap.add_argument('--out', default='godot/assets/vehicles')
ap.add_argument('--only', default='')
ap.add_argument('--maxtex', type=int, default=512)
args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
os.makedirs(args.out, exist_ok=True)

# name: source file (without .glb), pack_parent (pick only the meshes under that empty, for the multi-car packs), real length (m), face budget,
#       flip (turn it round so the nose points to +X), paint = (material name, {variant: linear rgb}), glass = materials made see-through
PACK = 'full-pack-traffic-bussid-part-1'
MODELS = {
    'corolla':    dict(src='2014-toyota-corolla-e180-eu-with-interior', L=4.62, faces=22000, flip=False,
                       paint=('main_paint', {'silver': (.50, .51, .53), 'black': (.015, .015, .02), 'blue': (.02, .05, .16), 'red': (.30, .015, .015)})),
    # (the Mercedes Sprinter in the library has no colours at all, every material is plain grey, so it is left out)
    'van_t1':     dict(src='european-delivery-van', L=5.1, faces=16000, flip=False),
    'hilux_blue': dict(src='jeep', L=5.1, faces=16000, flip=False),
    'hilux_olive': dict(src='pickup-truck', L=5.2, faces=8000, flip=False),
    'carry':      dict(src='carry-pickup-suzuki-game-ready', L=3.4, faces=14000, flip=False),
    'tuktuk':     dict(src='autorikshaw-indian-tuk-tuk', L=2.7, faces=8000, flip=False),
    'moped':      dict(src='piaggio-si-scooter', L=1.75, faces=9000, flip=False),
    'scooter':    dict(src='old-scooter', L=1.8, faces=6000, flip=False),
    'vespa':      dict(src='vespa', L=1.75, faces=3700, flip=False),
    'alphard':    dict(src=PACK, pack='Toyota Alphard', L=4.9, faces=2000, flip=False),
    'panther':    dict(src=PACK, pack='Isuzu Trooper', L=4.5, faces=2000, flip=False),
    'xenia':      dict(src=PACK, pack='Dihatsu Xenia', L=4.1, faces=2000, flip=False),
    'civic':      dict(src=PACK, pack='Honda Civic Civillian', L=4.5, faces=2000, flip=False),
    'fortuner':   dict(src=PACK, pack='Toyota Fortuner', L=4.8, faces=2500, flip=False),
    'innova':     dict(src=PACK, pack='Toyota Innova', L=4.6, faces=2500, flip=False),
    'angkot':     dict(src=PACK, pack='Suzuki Carry Ankot', L=3.9, faces=2000, flip=False),
}
if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'vehicle_flips.json')):
    FL = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'vehicle_flips.json')))
    for k, v in FL.items():
        if k in MODELS: MODELS[k]['flip'] = v
GLASS_WORDS = ('glass', 'klosz', 'translucent', 'window', 'windscreen', 'windshield')


def find(src):
    hits = glob.glob(os.path.join(args.src, '**', src + '.glb'), recursive=True)
    if not hits: raise SystemExit('model not found: ' + src)
    return hits[0]


def bbox(objs):
    mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
    for o in objs:
        for c in o.bound_box:
            p = o.matrix_world @ Vector(c)
            mn = Vector(map(min, mn, p)); mx = Vector(map(max, mx, p))
    return mn, mx


def prep(name, cfg):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=find(cfg['src']))
    sc = bpy.context.scene
    meshes = [o for o in sc.objects if o.type == 'MESH']
    if cfg.get('pack'):
        meshes = [o for o in meshes if o.parent and o.parent.name == cfg['pack']]
    keep = set(meshes)
    # detach the meshes first: the empties above them carry the model's scale and its Y-up rotation, so they must stay until the transforms are baked in
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(sc.objects):
        if o not in keep: bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.make_single_user(object=True, obdata=True, material=False, animation=False)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    total = sum(len(o.data.polygons) for o in meshes)
    if total > cfg['faces']:
        ratio = cfg['faces'] / total
        for o in meshes:
            if len(o.data.polygons) < 120: continue
            md = o.modifiers.new('dec', 'DECIMATE'); md.ratio = max(0.04, ratio); md.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier='dec')
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    car = bpy.context.view_layer.objects.active; car.name = name
    # the joined mesh sits at the origin with an identity transform, so we can move its vertices directly (no operators, no stale matrices)
    me = car.data
    def extent():
        xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; zs = [v.co.z for v in me.vertices]
        return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))
    mn, mx = extent(); size = mx - mn
    if size.y > size.x: me.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))        # long axis onto X
    if cfg['flip']: me.transform(Matrix.Rotation(math.pi, 4, 'Z'))
    mn, mx = extent(); s = cfg['L'] / (mx.x - mn.x)
    me.transform(Matrix.Scale(s, 4))
    mn, mx = extent()
    me.transform(Matrix.Translation((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z)))
    me.update()
    # materials: glass see-through, everything else opaque, no emission surprises
    for m in car.data.materials:
        if m is None: continue
        g = any(w in m.name.lower() for w in GLASS_WORDS)
        m.blend_method = 'BLEND' if g else 'OPAQUE'
        if hasattr(m, 'shadow_method'): m.shadow_method = 'NONE' if g else 'OPAQUE'
        b = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
        if b and g:
            b.inputs['Alpha'].default_value = min(b.inputs['Alpha'].default_value, 0.35)
            if not b.inputs['Alpha'].links: b.inputs['Base Color'].default_value = (0.02, 0.03, 0.035, 1)
    cap = args.maxtex if len(bpy.data.images) <= 8 else args.maxtex // 2          # a car with a full interior has dozens of pictures: keep them small
    for im in bpy.data.images:
        w, h = im.size
        if w > cap or h > cap:
            k = cap / max(w, h); im.scale(max(8, int(w * k)), max(8, int(h * k)))
    return car


def export(car, name):
    bpy.ops.object.select_all(action='DESELECT'); car.select_set(True); bpy.context.view_layer.objects.active = car
    out = os.path.join(args.out, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_materials='EXPORT', export_yup=True, export_apply=True,
                              export_image_format='AUTO', export_cameras=False, export_lights=False)
    xs = [v.co for v in car.data.vertices]; mn = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs))); mx = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs)))
    print('wrote', name, os.path.getsize(out) // 1024, 'KB', len(car.data.polygons), 'faces', 'size', [round(x, 2) for x in (mx - mn)])


if __name__ == '__main__':
    only = [x for x in args.only.split(',') if x]
    for name, cfg in MODELS.items():
        if only and name not in only: continue
        car = prep(name, cfg)
        export(car, name)
        if cfg.get('paint') and os.environ.get('BAKE_VARIANTS'):          # off by default: Godot recolours the paint surface at run time
            mat, variants = cfg['paint']
            pm = bpy.data.materials.get(mat)
            for vn, rgb in variants.items():
                if pm is None: break
                b = pm.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*rgb, 1)
                export(car, f'{name}_{vn}')
