"""
Turn the photo-scanned Poly Haven trees (1-4 million triangles each, CC0) into game-ready props with Blender.

    python tools/blender/prep_trees.py --src godot/assets/polyhaven-models --out godot/world/props island_tree_01 island_tree_02 jacaranda_tree

For every tree it writes <name>_hi.glb (close, about 120k triangles), <name>_lo.glb (mid distance, about 20k) and <name>_far.glb (about 3k):
  * every scanned leaf is a leaf-shaped mesh of ~24 triangles; each kept leaf becomes ONE quad carrying the same piece of the leaf texture
    (the black background of the texture is cut away by the leaf shader in godot/scripts/world.gd), farther versions keep fewer, bigger leaves,
  * trunk and branches go through Blender's collapse decimator,
  * textures keep their photo detail, the leaf material is made opaque (no alpha sorting cost).
"""
import argparse, math, os, sys
import numpy as np
import bpy
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

ap = argparse.ArgumentParser()
ap.add_argument('--src', default='godot/assets/polyhaven-models')
ap.add_argument('--out', default='godot/world/props')
ap.add_argument('--lods', default='hi,lo,far', help='which levels of detail to build (a small machine can do one per run)')
ap.add_argument('names', nargs='+')
args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
os.makedirs(args.out, exist_ok=True)
LOD = {'hi': dict(quads=45000, cap=1.6, branch=30000), 'lo': dict(quads=22000, cap=3.4, branch=4000, solid=4), 'far': dict(quads=5500, cap=5.0, branch=1500, solid=3)}

def corner_normals(me):
    n = np.empty(len(me.loops) * 3, np.float32)
    try: me.corner_normals.foreach_get('vector', n)
    except Exception: me.loops.foreach_get('normal', n)
    return n.reshape(-1, 3)

def leaf_quads(ob, quads, cap, seed=3):
    me = ob.data; nl = len(me.loops); nv = len(me.vertices)
    lv = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', lv)
    co = np.empty(nv * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3).astype(np.float64)
    uvl = me.uv_layers.active; uv = np.empty(nl * 2, np.float32); uvl.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2).astype(np.float64)
    nrm = corner_normals(me).astype(np.float64)
    # leaves = connected pieces of the mesh
    me.calc_loop_triangles(); nt = len(me.loop_triangles)
    tv = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('vertices', tv); tv = tv.reshape(-1, 3)
    a_ = np.concatenate([tv[:, 0], tv[:, 1]]); b_ = np.concatenate([tv[:, 1], tv[:, 2]])
    nc, lab = connected_components(coo_matrix((np.ones(len(a_), np.int8), (a_, b_)), shape=(nv, nv)), directed=False)
    keep = min(1.0, quads / max(nc, 1)); sc = min(cap, 1 / math.sqrt(max(keep, 1e-4)))
    rs = np.random.RandomState(seed); pick = np.where(rs.rand(nc) < keep)[0]
    leaf_of_loop = lab[lv]; order = np.argsort(leaf_of_loop, kind='stable'); sl = leaf_of_loop[order]
    starts = np.searchsorted(sl, pick, 'left'); ends = np.searchsorted(sl, pick, 'right')
    verts, uvs, nrms, faces = [], [], [], []
    for st, en in zip(starts, ends):
        idx = order[st:en]
        if len(idx) < 3: continue
        V = co[lv[idx]]; U = uv[idx]; N = nrm[idx]; m = V.mean(0); X = V - m
        try: _, _, vt = np.linalg.svd(X, full_matrices=False)
        except np.linalg.LinAlgError: continue
        a, b = vt[0], vt[1]; u = X @ a; v = X @ b
        u0, u1, v0, v1 = u.min(), u.max(), v.min(), v.max()
        if u1 - u0 < 1e-5 or v1 - v0 < 1e-5: continue
        M = np.linalg.lstsq(np.c_[u, v, np.ones(len(u))], U, rcond=None)[0]
        uc, vc = (u0 + u1) / 2, (v0 + v1) / 2
        cn = np.array([[u0, v0], [u1, v0], [u1, v1], [u0, v1]]); cn = np.array([uc, vc]) + (cn - np.array([uc, vc])) * sc
        P3 = m + cn[:, :1] * a + cn[:, 1:] * b
        n = N.mean(0); n /= max(np.linalg.norm(n), 1e-9)
        i = len(verts); verts += P3.tolist(); uvs += (np.c_[cn, np.ones(4)] @ M).tolist(); nrms += [n.tolist()] * 4; faces.append((i, i + 1, i + 2, i + 3))
    new = bpy.data.meshes.new(ob.data.name + '_quads'); new.from_pydata(verts, [], faces)
    new.uv_layers.new(name='UVMap').data.foreach_set('uv', np.array(uvs, np.float32).ravel())
    for m_ in ob.data.materials: new.materials.append(m_)
    try: new.normals_split_custom_set(nrms)
    except Exception as ex: print('custom normals skipped:', ex)
    old = ob.data; ob.data = new; bpy.data.meshes.remove(old)
    print(f'  leaves: {nc} scanned leaves -> {len(faces)} quads ({len(faces) * 2} triangles), x{sc:.2f}')
    cnt = np.maximum(np.bincount(lab, minlength=nc), 1)
    return np.c_[[np.bincount(lab, co[:, i], minlength=nc) / cnt for i in range(3)]].T          # where every scanned leaf sits: the crown's real shape

def solidify(mat, rad):
    # a scanned compound leaf is a thin feather with gaps between its leaflets; seen from 60 m or more the gaps cut the crown to a skeleton.
    # Close the gaps in the colour picture (and fill them with the colour of the nearest leaflet) so each far-away leaf is one soft solid shape.
    from scipy import ndimage as ndi
    for n in mat.node_tree.nodes:
        if n.type != 'TEX_IMAGE' or n.image is None or 'diff' not in n.image.name.lower(): continue
        im = n.image; w, h = im.size; px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px); a = px.reshape(h, w, 4)
        lit = a[..., :3].max(-1) > 0.04
        disk = ndi.iterate_structure(ndi.generate_binary_structure(2, 1), rad)
        solid = ndi.binary_fill_holes(ndi.binary_closing(lit, structure=disk))
        idx = ndi.distance_transform_edt(~lit, return_distances=False, return_indices=True)
        new = a.copy(); fill = solid & ~lit
        new[fill, :3] = a[..., :3][idx[0], idx[1]][fill] * 0.85
        new[~solid, :3] = 0
        im.pixels.foreach_set(new.ravel()); im.update()
        print(f'  solidified {im.name}: leaf pixels {lit.mean():.2f} -> {solid.mean():.2f}')

def decimate(ob, target):
    me = ob.data; me.calc_loop_triangles(); nt = len(me.loop_triangles)
    if nt <= target: return
    md = ob.modifiers.new('dec', 'DECIMATE'); md.decimate_type = 'COLLAPSE'; md.ratio = target / nt
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.modifier_apply(modifier='dec')
    print(f'  {ob.name}: {nt} -> {len(ob.data.polygons)} triangles')

try: bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
except Exception: pass
for name in args.names:
    src = os.path.join(args.src, name, 'gltf', f'{name}_2k.gltf')
    for tag, p in LOD.items():
        if tag not in args.lods.split(','): continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        try: bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
        except Exception: pass
        bpy.ops.import_scene.gltf(filepath=src); print(name, tag)
        for ob in [o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.material_slots) > 1]:      # one object per material
            bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
            bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.separate(type='MATERIAL'); bpy.ops.object.mode_set(mode='OBJECT')
        for ob in bpy.context.scene.objects:
            if ob.type == 'MESH': print('   part', ob.name, ob.material_slots[0].material.name if ob.material_slots else '-', len(ob.data.polygons))
        for ob in list(bpy.context.scene.objects):
            if ob.type != 'MESH': continue
            mat = ob.material_slots[0].material if ob.material_slots else None
            if mat is not None and mat.name.endswith('leaves'):
                leaf_quads(ob, p['quads'], p['cap'])
                mat.blend_method = 'OPAQUE' if hasattr(mat, 'blend_method') else None
                mat.use_backface_culling = False
                bsdf = mat.node_tree.nodes.get('Principled BSDF')
                if bsdf and bsdf.inputs['Alpha'].links: mat.node_tree.links.remove(bsdf.inputs['Alpha'].links[0])
                if bsdf: bsdf.inputs['Alpha'].default_value = 1.0
            else: decimate(ob, p['branch'] // max(1, sum(1 for o in bpy.context.scene.objects if o.type == 'MESH' and not (o.material_slots and o.material_slots[0].material.name.endswith('leaves')))))
        px = {'hi': 2048, 'lo': 1024, 'far': 512}[tag]               # distant versions do not need the 2K photo textures
        for img in bpy.data.images:
            if img.size[0] > px and img.size[1] > px: img.scale(px, px)
        if p.get('solid'):
            for ob in bpy.context.scene.objects:
                for m_ in (ob.data.materials if ob.type == 'MESH' else []):
                    if m_ is not None and m_.name.endswith('leaves') and not m_.get('solidified'): m_['solidified'] = 1; solidify(m_, p['solid'])
        out = os.path.join(args.out, f'{name}_{tag}.glb')
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=88, export_materials='EXPORT', export_yup=True)
        print('wrote', out, os.path.getsize(out) // 1024, 'KB')
