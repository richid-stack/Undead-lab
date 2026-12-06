"""
Weapons and combat gear for the Godot characters, from the Sketchfab models in the private library (CC-BY, see docs/GEAR_CREDITS.md).

    python tools/blender/prep_gear.py --src <folder with the extracted library zips> --out godot/gear [--only ak47,helmet] [--check <folder for test pictures>]

Weapons: the model is turned so that the muzzle points to +Y (Blender; that is -Z, Godot's "forward", after the glTF export) and up is +Z, scaled to its real length,
reduced, textures shrunk, and the origin is moved to the place where the shooting hand holds it. Empties are exported with the mesh and give the game its points:
  grip_r (origin) · grip_l (the hand under the handguard) · muzzle (flash and bullet start) · shoulder (butt of the stock)
Gear (helmet, vest, backpack, radio, balaclava): turned so the front is +Y, scaled to a real width, origin at the bottom centre (helmet, balaclava) or at the centre.
"""
import argparse, glob, math, os, sys
import bpy
import numpy as np
from mathutils import Vector, Matrix

ap = argparse.ArgumentParser()
ap.add_argument('--src', required=True)
ap.add_argument('--out', default='godot/gear')
ap.add_argument('--only', default='')
ap.add_argument('--maxtex', type=int, default=1024)
ap.add_argument('--check', default='')
args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
os.makedirs(args.out, exist_ok=True)

# weapons: source file, real length (m), face budget, kind
WEAPONS = {
    'ak12':    dict(src='ak-12-low-poly-game-ready-4k-hd-pbr', L=.94, faces=12000, kind='rifle'),
    'ak105':   dict(src='ak-105', L=.73, faces=10000, kind='rifle'),
    'mp5':     dict(src='hk-mp5-smg', L=.68, faces=9000, kind='smg'),
    'shotgun': dict(src='remington-870-pbr-gr', L=1.05, faces=4400, kind='shotgun'),
    'pistol':  dict(src='springfield-xd-mod2-tan', L=.19, faces=6000, kind='pistol'),
    'makarov': dict(src='bulgarian-makarov', L=.161, faces=5000, kind='pistol'),
}
# gear: source file, size ('w' = width in X, 'h' = height in Z, 'd' = depth in Y), turn about Z in degrees so the front is +Y, origin ('bottom' or 'center'), face budget
GEAR = {
    'helmet':      dict(src='pbr-tactical-helmet', w=.25, rot=180, origin='bottom', faces=8000, drop=['Mask']),
    'vest_olive':  dict(src='military-armor-3d-model', w=.40, rot=180, origin='center', faces=9000),
    'pack':        dict(src='low-poly-game-ready-military-tactical-backpack', w=.32, rot=0, origin='center', faces=2800),
    'radio':       dict(src='walkie-talkie-baofeng-uv-5r', h=.16, rot=0, origin='center', faces=3000),
    'balaclava':   dict(src='military-balaclava-and-headset', h=.30, rot=180, origin='bottom', faces=6000),
}


def find(src):
    hits = glob.glob(os.path.join(args.src, '**', src + '.glb'), recursive=True)
    if not hits: raise SystemExit('model not found: ' + src)
    return hits[0]


def load_joined(cfg, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=find(cfg['src']))
    sc = bpy.context.scene
    for o in list(sc.objects):                                                  # parts the game does not want (a face mask that would hide the face)
        if o.type == 'MESH' and any(d in o.name for d in cfg.get('drop', [])): bpy.data.objects.remove(o, do_unlink=True)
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
        ratio = max(0.08, cfg['faces'] / total)
        for o in meshes:
            if len(o.data.polygons) < 150: continue
            md = o.modifiers.new('dec', 'DECIMATE'); md.ratio = ratio; md.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier='dec')
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name
    return ob


def verts(ob):
    return np.array([tuple(v.co) for v in ob.data.vertices], dtype=float)


def put_verts(ob, a):
    for v, c in zip(ob.data.vertices, a): v.co = Vector(c)
    ob.data.update()


def finish_materials(ob):
    me = ob.data
    for m in me.materials:
        if m is None or not m.use_nodes: continue
        b = m.node_tree.nodes.get('Principled BSDF')
        if b and b.inputs['Alpha'].links:
            m.blend_method = 'CLIP'; m.alpha_threshold = 0.5
        else:
            m.blend_method = 'OPAQUE'
    for im in bpy.data.images:
        w, h = im.size
        if w > args.maxtex or h > args.maxtex:
            k = args.maxtex / max(w, h); im.scale(max(8, int(w * k)), max(8, int(h * k)))


def add_empty(ob, name, p):
    e = bpy.data.objects.new(name, None); e.empty_display_type = 'PLAIN_AXES'; e.empty_display_size = .02
    bpy.context.scene.collection.objects.link(e); e.parent = ob; e.location = Vector(p)
    return e


def prep_weapon(name, cfg):
    ob = load_joined(cfg, name)
    a = verts(ob)
    ext = a.max(0) - a.min(0)
    la = int(np.argmax(ext)); others = [i for i in range(3) if i != la]
    ua = others[0] if ext[others[0]] >= ext[others[1]] else others[1]; wa = [i for i in others if i != ua][0]
    mid = (a.max(0) + a.min(0)) / 2
    up_sign = -1.0 if a[:, ua].mean() < mid[ua] else 1.0                       # the grip and magazine hang below, so the mean of the vertices is on the 'down' side of the middle
    # long axis sign: the muzzle end is the thinner one
    lo, hi = a[:, la].min(), a[:, la].max(); span = hi - lo
    def thick(sel):
        s = a[sel]
        return (s[:, ua].max() - s[:, ua].min()) if len(s) else 0.0
    t_lo = thick(a[:, la] < lo + .18 * span); t_hi = thick(a[:, la] > hi - .18 * span)
    ls = 1.0 if t_hi < t_lo else -1.0                                          # muzzle at the high end -> +Y
    b = np.zeros_like(a)
    b[:, 1] = (a[:, la] - mid[la]) * ls; b[:, 2] = (a[:, ua] - mid[ua]) * up_sign; b[:, 0] = (a[:, wa] - mid[wa])
    # keep the handedness: swapping axes can mirror the model; flip X when the permutation is odd
    M = np.zeros((3, 3)); M[1, la] = ls; M[2, ua] = up_sign; M[0, wa] = 1.0
    if np.linalg.det(M) < 0: b[:, 0] *= -1
    k = cfg['L'] / (b[:, 1].max() - b[:, 1].min()); b *= k
    put_verts(ob, b)
    L0, L1 = b[:, 1].min(), b[:, 1].max(); L = L1 - L0; kind = cfg['kind']
    def sl(f0, f1): return b[(b[:, 1] >= L0 + f0 * L) & (b[:, 1] <= L0 + f1 * L)]
    cx = float(np.median(b[:, 0]))
    if kind == 'pistol':
        s = sl(.05, .45); zlow = s[:, 2].min(); low = s[s[:, 2] < zlow + .03]
        gr = (cx, float(low[:, 1].mean()) + .005, zlow + .05); gl = (cx, gr[1] + .02, gr[2] + .01)
    else:
        f0, f1 = {'rifle': (.18, .40), 'smg': (.16, .40), 'shotgun': (.28, .46)}[kind]
        s = sl(f0, f1); zlow = s[:, 2].min(); low = s[s[:, 2] < zlow + .035]
        gr = (cx, float(low[:, 1].mean()), zlow + .075)
        g0, g1 = {'rifle': (.62, .76), 'smg': (.55, .70), 'shotgun': (.58, .72)}[kind]
        s2 = sl(g0, g1); gl = (cx, float((s2[:, 1].min() + s2[:, 1].max()) / 2), float(np.median(s2[:, 2])) - .012)
    s3 = sl(.97, 1.0); mz = (cx, L1, float(s3[:, 2].mean()))
    s4 = sl(0, .04); sh = (cx, L0, float(s4[:, 2].mean()))
    o = np.array(gr)
    b -= o; put_verts(ob, b)
    finish_materials(ob)
    for nm, p in (('grip_r', (0, 0, 0)), ('grip_l', tuple(np.array(gl) - o)), ('muzzle', tuple(np.array(mz) - o)), ('shoulder', tuple(np.array(sh) - o))): add_empty(ob, nm, p)
    return ob


def prep_gear(name, cfg):
    ob = load_joined(cfg, name)
    a = verts(ob)
    if cfg.get('rot'):
        R = np.array(Matrix.Rotation(math.radians(cfg['rot']), 3, 'Z')); a = a @ R.T
    ext = a.max(0) - a.min(0)
    k = (cfg['w'] / ext[0]) if 'w' in cfg else (cfg['h'] / ext[2]) if 'h' in cfg else cfg['d'] / ext[1]
    a *= k
    mn, mx = a.min(0), a.max(0)
    cx = (mn[0] + mx[0]) / 2; cy = (mn[1] + mx[1]) / 2
    a[:, 0] -= cx; a[:, 1] -= cy
    a[:, 2] -= mn[2] if cfg['origin'] == 'bottom' else (mn[2] + mx[2]) / 2
    put_verts(ob, a)
    finish_materials(ob)
    return ob


def export(ob, name):
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
    for c in ob.children: c.select_set(True)
    bpy.context.view_layer.objects.active = ob
    out = os.path.join(args.out, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_materials='EXPORT', export_yup=True, export_apply=True, export_image_format='JPEG', export_jpeg_quality=85)
    a = verts(ob); ext = a.max(0) - a.min(0)
    print('wrote', name, os.path.getsize(out) // 1024, 'KB', len(ob.data.polygons), 'faces', 'size', [round(float(x), 3) for x in ext])
    if args.check: check_pic(ob, name)


def check_pic(ob, name):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x = 500; sc.render.resolution_y = 500
    w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .65, .75, 1); sc.world = w
    a = verts(ob); ctr = Vector((a.max(0) + a.min(0)) / 2); r = float(max(a.max(0) - a.min(0)))
    for e in ob.children:
        s = bpy.data.objects.new('m_' + e.name, bpy.data.meshes.new('m'))
        import bmesh
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=.012 * max(r, .3) / .5); bm.to_mesh(s.data); bm.free()
        sc.collection.objects.link(s); s.location = e.location
        mat = bpy.data.materials.new('c'); mat.diffuse_color = {'grip_l': (0, 1, 0, 1), 'muzzle': (1, 0, 0, 1), 'shoulder': (0, 0, 1, 1)}.get(e.name, (1, 1, 0, 1)); s.data.materials.append(mat)
        s.parent = ob
    sc.display.shading.color_type = 'TEXTURE'
    cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; cam.clip_end = 100; cam.type = 'ORTHO'
    outs = []
    for tag, d, up in (('side', Vector((1, 0, 0)), None), ('front', Vector((0, -1, 0)), None), ('back', Vector((0, 1, 0)), None), ('top', Vector((0, 0, 1)), Vector((0, 1, 0)))):
        co.location = ctr + d * (r * 3); co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler() if up is None else (-d).to_track_quat('-Z', 'Y').to_euler()
        cam.ortho_scale = r * 1.25
        sc.render.filepath = os.path.join(args.check, f'{name}__{tag}.png'); bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    only = [x for x in args.only.split(',') if x]
    if args.check: os.makedirs(args.check, exist_ok=True)
    for name, cfg in WEAPONS.items():
        if only and name not in only: continue
        export(prep_weapon(name, cfg), name)
    for name, cfg in GEAR.items():
        if only and name not in only: continue
        export(prep_gear(name, cfg), name)
