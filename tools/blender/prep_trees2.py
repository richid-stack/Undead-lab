"""
Real scanned shade trees for the Legon scene (Sketchfab "PlantCatalog" Realistic HD scans and friends, CC-BY, see docs/TREES_CREDITS.md).

    python tools/blender/prep_trees2.py --src <folder with the extracted library zips> --out godot/trees [--only poinciana_a]

For each tree it writes three GLB files (the game switches between them by distance):
  <name>_hi.glb   up to ~60 m   the scan itself, trunk and twigs reduced, every leaf card kept (or thinned a little on the heaviest ones)
  <name>_lo.glb   up to ~170 m  trunk reduced a lot, leaf cards thinned and enlarged to keep the crown's fullness
  <name>_far.glb  beyond        an impostor: three crossed pictures of the real tree (front, side, top) rendered here, so far away it is still the real tree's
                                shape, colour and density, not a stand-in shape.
All leaf materials are alpha-cut (cast real shadows, no sorting cost).
"""
import argparse, glob, math, os, sys
import numpy as np
import bpy, bmesh
from mathutils import Vector, Matrix

ap = argparse.ArgumentParser()
ap.add_argument('--src', required=True)
ap.add_argument('--out', default='godot/trees')
ap.add_argument('--only', default='')
ap.add_argument('--tmp', default='/tmp/trees_tmp')
ap.add_argument('--res', type=int, default=384, help='impostor picture size')
ap.add_argument('--levels', default='hi,lo,far', help='which levels to write (the impostor is made from the close level, which is always built)')
args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
os.makedirs(args.out, exist_ok=True); os.makedirs(args.tmp, exist_ok=True)

# name: source file (no .glb), real height of the tree (m), leaf-card budget for the close and middle levels
TREES = {
    'poinciana_a':   dict(src='realistic-hd-royal-poinciana-36-40', H=8.0, hi_leaf=40000, lo_leaf=9000),
    'poinciana_b':   dict(src='realistic-hd-royal-poinciana-38-40', H=9.0, hi_leaf=48000, lo_leaf=9000),
    'poinciana_c':   dict(src='realistic-hd-royal-poinciana-39-40', H=8.5, hi_leaf=48000, lo_leaf=9000),
    'poinciana_red': dict(src='realistic-hd-royal-poinciana-7-40',  H=9.0, hi_leaf=48000, lo_leaf=9000),
    'banyan':        dict(src='chinese-banyan-ficus-microcarpa',    H=14.0, hi_leaf=26000, lo_leaf=7000),
}
LEAFY = ('leaf', 'leaves', 'flower', 'petal', 'bloom')


def find(src):
    hits = glob.glob(os.path.join(args.src, '**', src + '.glb'), recursive=True)
    if not hits: raise SystemExit('model not found: ' + src)
    return hits[0]


def bake_and_join(cfg):
    """import, bake the parents' transforms in, stand it on z = 0 with its trunk at the origin, scale to its real height; returns (wood, leaves) mesh objects"""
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
    wood = [o for o in meshes if not any(w in (o.data.materials[0].name.lower() if o.data.materials and o.data.materials[0] else '') for w in LEAFY)]
    leaf = [o for o in meshes if o not in wood]

    def merge(objs, name):
        if not objs: return None
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1: bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active; ob.name = name; return ob
    W = merge(wood, 'wood'); L = merge(leaf, 'leaves')
    objs = [o for o in (W, L) if o]
    allv = np.array([v.co[:] for o in objs for v in o.data.vertices], np.float32)
    mn, mx = allv.min(0), allv.max(0); s = cfg['H'] / (mx[2] - mn[2])
    base = allv[allv[:, 2] < mn[2] + (mx[2] - mn[2]) * .03]
    bx, by = base[:, 0].mean(), base[:, 1].mean()
    for o in objs:
        o.data.transform(Matrix.Translation((-bx, -by, -mn[2]))); o.data.transform(Matrix.Scale(s, 4)); o.data.update()
    for o in objs:
        for m in o.data.materials:
            if m is None: continue
            m.use_backface_culling = False
            b = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
            if b and (b.inputs['Alpha'].links or any(w in m.name.lower() for w in LEAFY) or 'twig' in m.name.lower() or 'cap' in m.name.lower() or 'branch' in m.name.lower()):
                m.blend_method = 'CLIP'; m.alpha_threshold = 0.5
                if hasattr(m, 'shadow_method'): m.shadow_method = 'CLIP'
            else:
                m.blend_method = 'OPAQUE'
    return W, L


def decimate(ob, faces):
    n = len(ob.data.polygons)
    if ob is None or n <= faces: return
    md = ob.modifiers.new('dec', 'DECIMATE'); md.ratio = max(0.02, faces / n); md.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier='dec')


def thin_leaves(L, faces, cap, seed=4):
    """keep a share of the leaf cards (by connected island), make the kept ones bigger so the crown's fullness stays; works on a copy"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    me = L.data
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.verts.ensure_lookup_table()
    n = len(bm.verts)
    edges = np.array([[e.verts[0].index, e.verts[1].index] for e in bm.edges], np.int64)
    g = coo_matrix((np.ones(len(edges)), (edges[:, 0], edges[:, 1])), shape=(n, n))
    nc, lab = connected_components(g, directed=False)
    fcount = np.bincount(lab[[f.verts[0].index for f in bm.faces]], minlength=nc)
    total = int(fcount.sum())
    keep_share = min(1.0, faces / max(total, 1))
    rs = np.random.RandomState(seed); keepc = rs.rand(nc) < keep_share
    co = np.array([v.co[:] for v in bm.verts], np.float32)
    cnt = np.maximum(np.bincount(lab, minlength=nc), 1)
    cen = np.c_[[np.bincount(lab, co[:, i], minlength=nc) / cnt for i in range(3)]].T
    sc = min(cap, 1.0 / math.sqrt(max(keep_share, 1e-3)))
    verts = list(bm.verts)                                  # (bmesh indices go stale once things are deleted, so remember each vertex's island now)
    kill = [f for f in bm.faces if not keepc[lab[f.verts[0].index]]]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    for v, l in zip(verts, lab):
        if v.is_valid and keepc[l]:
            c = Vector(cen[l].tolist()); v.co = c + (v.co - c) * sc
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(me); bm.free(); me.update()
    print(f'    leaf cards: {nc} islands, {total} faces -> keep {keep_share:.2f}, scale x{sc:.2f}, now {len(me.polygons)} faces')


def export(name, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    out = os.path.join(args.out, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_materials='EXPORT', export_yup=True, export_apply=True, export_image_format='AUTO')
    faces = sum(len(o.data.polygons) for o in objs)
    print('  wrote', name, os.path.getsize(out) // 1024, 'KB', faces, 'faces')


def impostor(name, objs, H):
    """render the tree flat-lit (plain colour, no shading) from three directions 60 degrees apart, a little above the horizon, and once from straight above;
    three upright cards and one flat card carry those pictures, so from the ground the crown is the real tree's and from the air the top of the real crown is
    what shows (three upright cards alone look like a dark six-armed star from above)"""
    sc = bpy.context.scene
    allv = np.array([(o.matrix_world @ v.co)[:] for o in objs for v in o.data.vertices], np.float32)
    mn, mx = allv.min(0), allv.max(0); ctr = Vector(((mn + mx) / 2).tolist())
    corners = np.array([[x, y, z] for x in (mn[0], mx[0]) for y in (mn[1], mx[1]) for z in (mn[2], mx[2])], np.float32)
    # every material becomes "emission = its own colour", so the picture holds the plain colour of leaves and bark
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        b = m.node_tree.nodes.get('Principled BSDF')
        if b is None: continue
        links = m.node_tree.links
        src = b.inputs['Base Color'].links[0].from_socket if b.inputs['Base Color'].links else None
        col = tuple(b.inputs['Base Color'].default_value)
        for l in list(b.inputs['Base Color'].links): links.remove(l)
        b.inputs['Base Color'].default_value = (0, 0, 0, 1)
        if src: links.new(src, b.inputs['Emission Color'])
        else: b.inputs['Emission Color'].default_value = col
        b.inputs['Emission Strength'].default_value = 1.0
        for k in ('Specular IOR Level', 'Specular'):
            if k in b.inputs: b.inputs[k].default_value = 0.0
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False
    sc.render.film_transparent = True; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('black'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 0.0; sc.world = w
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    R = args.res; sc.render.resolution_x = R; sc.render.resolution_y = R
    EL = math.radians(16); dist = float(np.linalg.norm(mx - mn)) * 2 + 10
    cards = []
    from PIL import Image
    from scipy import ndimage as ndi
    atlas = Image.new('RGBA', (R * 4, R), (0, 0, 0, 0))
    for i, az in enumerate((0, 60, 120)):
        a_ = math.radians(az)
        pos = ctr + Vector((math.sin(a_) * math.cos(EL), -math.cos(a_) * math.cos(EL), math.sin(EL))) * dist
        co.location = pos; q = (ctr - pos).to_track_quat('-Z', 'Y'); co.rotation_euler = q.to_euler()
        rot = q.to_matrix(); ux = Vector(rot.col[0]); vy = Vector(rot.col[1])
        pu = (corners - np.array(ctr[:])) @ np.array(ux[:]); pv = (corners - np.array(ctr[:])) @ np.array(vy[:])
        u0, u1, v0, v1 = pu.min(), pu.max(), pv.min(), pv.max()
        cu, cv = (u0 + u1) / 2, (v0 + v1) / 2; ext = max(u1 - u0, v1 - v0) * 1.04
        # the picture is centred on (cu, cv) and covers ext x ext; shift the camera so that point is in the middle
        co.location = pos + ux * cu + vy * cv; cam.ortho_scale = ext
        sc.render.filepath = os.path.join(args.tmp, f'{name}_{az}.png'); bpy.ops.render.render(write_still=True)
        am = np.array(Image.open(sc.render.filepath).convert('RGBA')).astype(np.float32) / 255.0
        alpha = am[..., 3]; rgb = am[..., :3]
        rgb = np.where(alpha[..., None] > 0.01, rgb / np.maximum(alpha[..., None], 0.01), 0)         # un-premultiply
        rgb = rgb * np.linspace(1.0, 0.7, R)[:, None, None] * 0.85         # a crown is shadier toward its underside; flat colour is also brighter than the lit scan
        solid = alpha > 0.5
        idx = ndi.distance_transform_edt(~solid, return_distances=False, return_indices=True)
        rgb = rgb[idx[0], idx[1]]                                           # colour bled under the clear pixels, so no light fringe appears
        out = np.dstack([np.clip(rgb, 0, 1), (alpha > 0.5).astype(np.float32)])
        atlas.paste(Image.fromarray((out * 255).astype(np.uint8), 'RGBA'), (i * R, 0))
        # the card: the part of the picture the tree really fills
        tv0 = (v0 - (cv - ext / 2)) / ext; tv1 = (v1 - (cv - ext / 2)) / ext; tu0 = (u0 - (cu - ext / 2)) / ext; tu1 = (u1 - (cu - ext / 2)) / ext
        cards.append((ctr + ux * u0 + vy * v0, ctr + ux * u1 + vy * v0, ctr + ux * u1 + vy * v1, ctr + ux * u0 + vy * v1, i, tu0, tu1, tv0, tv1))
    # the top view: camera straight down, picture axes = world x (right) and world y (up); a flat card at the height where most of the crown's leaves are
    zc = float(np.percentile(allv[:, 2], 70))
    cx_, cy_ = float((mn[0] + mx[0]) / 2), float((mn[1] + mx[1]) / 2); ext = float(max(mx[0] - mn[0], mx[1] - mn[1])) * 1.04
    co.location = (cx_, cy_, float(mx[2]) + dist); co.rotation_euler = (0, 0, 0); cam.ortho_scale = ext
    sc.render.filepath = os.path.join(args.tmp, f'{name}_top.png'); bpy.ops.render.render(write_still=True)
    am = np.array(Image.open(sc.render.filepath).convert('RGBA')).astype(np.float32) / 255.0
    alpha = am[..., 3]; rgb = am[..., :3]
    rgb = np.where(alpha[..., None] > 0.01, rgb / np.maximum(alpha[..., None], 0.01), 0) * 0.85
    solid = alpha > 0.5
    idx = ndi.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    rgb = rgb[idx[0], idx[1]]
    atlas.paste(Image.fromarray((np.dstack([np.clip(rgb, 0, 1), (alpha > 0.5).astype(np.float32)]) * 255).astype(np.uint8), 'RGBA'), (3 * R, 0))
    x0, x1, y0, y1 = cx_ - ext / 2, cx_ + ext / 2, cy_ - ext / 2, cy_ + ext / 2
    # trim the flat card to the crown's own footprint
    ys_, xs_ = np.where(alpha > 0.5)
    fx0, fx1 = xs_.min() / R, (xs_.max() + 1) / R; fy0, fy1 = 1 - (ys_.max() + 1) / R, 1 - ys_.min() / R
    flat = ((x0 + fx0 * ext, y0 + fy0 * ext, zc), (x0 + fx1 * ext, y0 + fy0 * ext, zc), (x0 + fx1 * ext, y0 + fy1 * ext, zc), (x0 + fx0 * ext, y0 + fy1 * ext, zc), 3, fx0, fx1, fy0, fy1)
    ap_ = os.path.join(args.tmp, f'{name}_impostor.png'); atlas.save(ap_)
    for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
    img = bpy.data.images.load(ap_); img.pack()
    m = bpy.data.materials.new(name + '_impostor'); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']; t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; t.interpolation = 'Linear'
    nt.links.new(t.outputs['Color'], b.inputs['Base Color']); nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    b.inputs['Roughness'].default_value = 1.0
    for k in ('Specular IOR Level', 'Specular'):
        if k in b.inputs: b.inputs[k].default_value = 0.0
    m.blend_method = 'CLIP'; m.alpha_threshold = 0.5; m.use_backface_culling = False
    if hasattr(m, 'shadow_method'): m.shadow_method = 'CLIP'
    me = bpy.data.meshes.new(name + '_far'); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
    for p0, p1, p2, p3, tile, tu0, tu1, tv0, tv1 in cards + [(Vector(flat[0]), Vector(flat[1]), Vector(flat[2]), Vector(flat[3]), 3, fx0, fx1, fy0, fy1)]:
        f = bm.faces.new([bm.verts.new(p[:]) for p in (p0, p1, p2, p3)])
        for l, (u, v) in zip(f.loops, ((tu0, tv0), (tu1, tv0), (tu1, tv1), (tu0, tv1))): l[uv].uv = ((tile + u) / 4.0, v)
    bm.to_mesh(me); bm.free(); me.materials.append(m)
    ob = bpy.data.objects.new(name + '_far', me); sc.collection.objects.link(ob)
    return ob


def prep(name, cfg):
    W, L = bake_and_join(cfg)
    print(f'{name}: wood {len(W.data.polygons) if W else 0} faces, leaves {len(L.data.polygons) if L else 0} faces')
    # keep a pristine copy of the leaves, the levels are made one after the other from the full scan
    sc = bpy.context.scene
    Wf = W.copy(); Wf.data = W.data.copy(); sc.collection.objects.link(Wf)
    Lf = L.copy(); Lf.data = L.data.copy(); sc.collection.objects.link(Lf)
    # close level
    decimate(W, 14000);
    if len(L.data.polygons) > cfg['hi_leaf']: thin_leaves(L, cfg['hi_leaf'], 1.35)
    if 'hi' in args.levels: export(name + '_hi', [W, L])
    # impostor first needs the full-looking hi tree, so render it before the other levels change anything
    far_src = [W.copy(), L.copy()]
    for o, d in zip(far_src, (W.data.copy(), L.data.copy())): o.data = d; sc.collection.objects.link(o)
    # middle level
    bpy.data.objects.remove(W, do_unlink=True); bpy.data.objects.remove(L, do_unlink=True)
    W2, L2 = Wf, Lf
    decimate(W2, 3500); thin_leaves(L2, cfg['lo_leaf'], 2.2)
    if 'lo' in args.levels: export(name + '_lo', [W2, L2])
    bpy.data.objects.remove(W2, do_unlink=True); bpy.data.objects.remove(L2, do_unlink=True)
    ob = impostor(name, far_src, cfg['H'])
    export(name + '_far', [ob])


if __name__ == '__main__':
    only = [x for x in args.only.split(',') if x]
    for name, cfg in TREES.items():
        if only and name not in only: continue
        prep(name, cfg)
