"""
Turn the photo-scanned Poly Haven trees (1-4 million triangles each, CC0) into game-ready props with Blender.

    python tools/blender/prep_trees.py --src godot/assets/polyhaven-models --out godot/world/props island_tree_01 island_tree_02 jacaranda_tree

For every tree it writes <name>_hi.glb (close, about 120k triangles), <name>_lo.glb (mid distance, about 20k) and <name>_far.glb (about 3k):
  * leaves are real leaf-shaped meshes, so we keep a random share of whole leaves and scale them up to cover the same canopy (keeps the scanned look),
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
ap.add_argument('names', nargs='+')
args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
os.makedirs(args.out, exist_ok=True)
LOD = {'hi': dict(keep=.30, cap=1.7, leaf_ratio=.30, branch=30000), 'lo': dict(keep=.07, cap=3.0, leaf_ratio=.25, branch=4000), 'far': dict(keep=.025, cap=4.6, leaf_ratio=.3, branch=1500)}

def corner_normals(me):
    n = np.empty(len(me.loops) * 3, np.float32)
    try: me.corner_normals.foreach_get('vector', n)
    except Exception: me.loops.foreach_get('normal', n)
    return n.reshape(-1, 3)

def thin(ob, keep, cap, seed=3):
    me = ob.data; me.calc_loop_triangles()
    nv, nt = len(me.vertices), len(me.loop_triangles)
    tv = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('vertices', tv); tv = tv.reshape(-1, 3)
    tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('loops', tl); tl = tl.reshape(-1, 3)
    co = np.empty(nv * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    uvl = me.uv_layers.active; uv = np.empty(len(me.loops) * 2, np.float32); uvl.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    nrm = corner_normals(me)
    a = np.concatenate([tv[:, 0], tv[:, 1]]); b = np.concatenate([tv[:, 1], tv[:, 2]])
    nc, lab = connected_components(coo_matrix((np.ones(len(a), np.int8), (a, b)), shape=(nv, nv)), directed=False)
    rs = np.random.RandomState(seed); pick = rs.rand(nc) < keep
    s = min(cap, 1 / math.sqrt(max(keep, 1e-4)))
    cnt = np.bincount(lab, minlength=nc).astype(np.float32).clip(1)
    cen = np.stack([np.bincount(lab, weights=co[:, k], minlength=nc) / cnt for k in range(3)], 1)
    vp = pick[lab]; co2 = co.copy(); co2[vp] = cen[lab[vp]] + (co[vp] - cen[lab[vp]]) * s
    sel = pick[lab[tv[:, 0]]]; used = np.unique(tv[sel]); remap = np.full(nv, -1, np.int64); remap[used] = np.arange(len(used))
    faces = remap[tv[sel]]; loops = tl[sel].ravel()
    new = bpy.data.meshes.new(ob.data.name + '_thin'); new.from_pydata(co2[used].tolist(), [], faces.tolist())
    new.uv_layers.new(name='UVMap').data.foreach_set('uv', uv[loops].ravel())
    for m in ob.data.materials: new.materials.append(m)
    try: new.normals_split_custom_set(nrm[loops].tolist())
    except Exception as ex: print('custom normals skipped:', ex)
    old = ob.data; ob.data = new; bpy.data.meshes.remove(old)
    print(f'  leaves: {nt} -> {len(faces)} triangles ({int(pick.sum())} of {nc} leaves, x{s:.2f})')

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
                thin(ob, p['keep'], p['cap']); decimate(ob, int(len(ob.data.polygons) * p['leaf_ratio']))
                mat.blend_method = 'OPAQUE' if hasattr(mat, 'blend_method') else None
                mat.use_backface_culling = False
                bsdf = mat.node_tree.nodes.get('Principled BSDF')
                if bsdf and bsdf.inputs['Alpha'].links: mat.node_tree.links.remove(bsdf.inputs['Alpha'].links[0])
                if bsdf: bsdf.inputs['Alpha'].default_value = 1.0
            else: decimate(ob, p['branch'] // max(1, sum(1 for o in bpy.context.scene.objects if o.type == 'MESH' and not (o.material_slots and o.material_slots[0].material.name.endswith('leaves')))))
        px = {'hi': 2048, 'lo': 1024, 'far': 512}[tag]               # distant versions do not need the 2K photo textures
        for img in bpy.data.images:
            if img.size[0] > px and img.size[1] > px: img.scale(px, px)
        out = os.path.join(args.out, f'{name}_{tag}.glb')
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=88, export_materials='EXPORT', export_yup=True)
        print('wrote', out, os.path.getsize(out) // 1024, 'KB')
