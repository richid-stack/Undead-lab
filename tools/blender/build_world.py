"""
Build the Godot version of the Legon map with Blender (bpy), from the same open data the three.js game uses.

    python tools/blender/build_world.py --out godot/world --radius 600

Reads   data/osm/legon.json        (OpenStreetMap, ODbL: buildings, roads, walls, water, land use)
        data/elevation/legon.json  (SRTM heights, ~20 m grid)
Writes  <out>/legon_<cx>_<cy>.glb  one file per 300 m square: ground, roads, buildings with real windows/sunshades/parapets, colliders
        <out>/splat.png            grass / bare soil / paving weights for the ground shader (R, G, B)
        <out>/world.json           chunk list, tree and prop positions, named views for the camera tests

Blender axes are x = east, y = north, z = up; the glTF exporter turns that into Godot's x = east, y = up, z = south.
The origin is the Legon Main Entrance, like the three.js game.
Run with Blender's Python module:  pip install bpy shapely numpy pillow  (python 3.11).
"""
import argparse, base64, colorsys, json, math, os, random, sys
from collections import defaultdict

import numpy as np
from scipy.spatial import Delaunay
import shapely, shapely.prepared
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import balme
from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree
import bpy

DEG = math.pi / 180
ap = argparse.ArgumentParser()
ap.add_argument('--osm', default='data/osm/legon.json')
ap.add_argument('--elev', default='data/elevation/legon.json')
ap.add_argument('--out', default='godot/world')
ap.add_argument('--radius', type=float, default=600)
ap.add_argument('--chunk', type=float, default=300)
ap.add_argument('--cell', type=float, default=4, help='ground mesh spacing, metres')
ap.add_argument('--seed', type=int, default=7)
ap.add_argument('--keep', default='', help='x,y,r (metres from the origin): write only the chunks and props within r of that point, for fast local pictures of one place')
args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
os.makedirs(args.out, exist_ok=True)
rng = random.Random(args.seed)
# which scanned tree a campus tree is (see godot/scripts/world.gd TREE_H; kinds that have no files are replaced by another at run time)
TREE_MIX = ['poinciana_a'] * 10 + ['poinciana_b'] * 10 + ['poinciana_c'] * 10 + ['poinciana_red'] * 2 + ['banyan'] * 1       # all real scans (docs/TREES_CREDITS.md); the Poly Haven jacaranda was dropped, its far level read as dark balls
R, CH = args.radius, args.chunk

# ------------------------------------------------------------------ data + projection
data = json.load(open(args.osm)); els = data['elements']
ent = next(e for e in els if e.get('tags', {}).get('name') == 'Legon Main Entrance' and 'bounds' in e)
LAT0 = (ent['bounds']['minlat'] + ent['bounds']['maxlat']) / 2; LON0 = (ent['bounds']['minlon'] + ent['bounds']['maxlon']) / 2
KX = 111320 * math.cos(LAT0 * DEG); KY = 110574
def proj(g): return ((g['lon'] - LON0) * KX, (g['lat'] - LAT0) * KY)

# ------------------------------------------------------------------ ground height raster (2 m) from SRTM, bicubic
E = json.load(open(args.elev)); rows, cols = E['rows'], E['cols']
Hg = np.frombuffer(base64.b64decode(E['data']), dtype='<i2')[:rows * cols].reshape(rows, cols).astype(np.float64) / 10
S, W, N, _E = E['bbox']; gx0 = (W - LON0) * KX; gyN = (N - LAT0) * KY; gsx = E['dLon'] * KX; gsy = E['dLat'] * KY
def cr(p0, p1, p2, p3, t): return .5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)
def srtm(x, y):
    u = np.clip((np.asarray(x) - gx0) / gsx, 0, cols - 1.001); v = np.clip((gyN - np.asarray(y)) / gsy, 0, rows - 1.001)
    c = np.floor(u).astype(int); r = np.floor(v).astype(int); fu = u - c; fv = v - r
    rr = [cr(*[Hg[np.clip(r + dr, 0, rows - 1), np.clip(c + dc, 0, cols - 1)] for dc in (-1, 0, 1, 2)], fu) for dr in (-1, 0, 1, 2)]
    return cr(*rr, fv)
RES = 2.0; NR = int(2 * R / RES) + 1
RX = np.linspace(-R, R, NR); GX, GY = np.meshgrid(RX, RX)          # GY[i, j] = y of row i (south..north)
ref = float(srtm(0, 0)); H = srtm(GX, GY) - ref
H0 = H.copy()
def hat(x, y):                                                      # bilinear height lookup on the working raster
    u = np.clip((np.asarray(x) + R) / RES, 0, NR - 1.001); v = np.clip((np.asarray(y) + R) / RES, 0, NR - 1.001)
    c = np.floor(u).astype(int); r = np.floor(v).astype(int); fu = u - c; fv = v - r
    return H[r, c] * (1 - fu) * (1 - fv) + H[r, c + 1] * fu * (1 - fv) + H[r + 1, c] * (1 - fu) * fv + H[r + 1, c + 1] * fu * fv
def window(minx, miny, maxx, maxy):                                 # raster index ranges covering a box
    return (max(0, int((minx + R) / RES)), min(NR, int((maxx + R) / RES) + 2), max(0, int((miny + R) / RES)), min(NR, int((maxy + R) / RES) + 2))
def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)
def level(poly, to, margin):                                        # make the ground inside poly flat at `to`, easing back to the old ground over `margin`
    c0, c1, r0, r1 = window(*poly.buffer(margin).bounds)
    if c1 <= c0 or r1 <= r0: return
    xs, ys = GX[r0:r1, c0:c1], GY[r0:r1, c0:c1]
    inside = shapely.contains_xy(poly, xs, ys); d = shapely.distance(poly, shapely.points(xs, ys))
    w = np.where(inside, 1.0, 1 - smooth(d / margin)); sub = H[r0:r1, c0:c1]; sub[:] = sub * (1 - w) + to * w

# ------------------------------------------------------------------ features
def ring(e):
    pts = [proj(g) for g in e.get('geometry', [])]
    if len(pts) > 1 and pts[0] == pts[-1]: pts = pts[:-1]
    return pts
def inside_box(pts, pad=0):
    return any(abs(x) < R + pad and abs(y) < R + pad for x, y in pts)

ROAD_W = {'trunk': 11, 'trunk_link': 6, 'primary': 10, 'primary_link': 6, 'secondary': 9, 'secondary_link': 5.5, 'tertiary': 7, 'tertiary_link': 5, 'residential': 6, 'unclassified': 5.5,
          'service': 4, 'track': 3.4, 'path': 1.6, 'footway': 1.8, 'cycleway': 2, 'pedestrian': 4, 'living_street': 5}
roads = []
BOX = shapely.geometry.box(-R - 10, -R - 10, R + 10, R + 10)
for e in els:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('highway') in ROAD_W and e.get('geometry') and t.get('area') != 'yes':
        pts = [proj(g) for g in e['geometry']]
        if len(pts) < 2 or not inside_box(pts, 10): continue
        w = ROAD_W[t['highway']]
        try: w = float(str(t.get('width', '')).split()[0])
        except (ValueError, IndexError): pass
        surf = t.get('surface', '')
        kind = 'asphalt' if (surf in ('asphalt', 'paved', 'concrete') or (not surf and t['highway'] not in ('track', 'path', 'footway', 'cycleway', 'pedestrian'))) else ('dirt' if surf in ('unpaved', 'dirt', 'ground', 'sand', 'earth', 'gravel', 'compacted', 'grass', 'mud', 'fine_gravel') or t['highway'] in ('track', 'path') else 'pave')
        cut = LineString(pts).intersection(BOX)
        for part in (cut.geoms if hasattr(cut, 'geoms') else [cut]):
            if part.geom_type == 'LineString' and part.length > 1: roads.append(dict(id=e['id'], hw=t['highway'], w=w, kind=kind, pts=[tuple(c) for c in part.coords], tags=t))
road_lines = [LineString(r['pts']) for r in roads]
road_tree = STRtree(road_lines) if road_lines else None

LEVELS = {'dormitory': 3, 'apartments': 3, 'university': 2, 'college': 2, 'school': 2, 'hospital': 3, 'commercial': 2, 'retail': 2, 'office': 3}
PUBLIC = {'university', 'college', 'school', 'hospital', 'commercial', 'retail', 'office', 'dormitory', 'apartments', 'civic', 'public', 'church', 'mosque'}
TINTS = [(.97, .96, .92), (.98, .97, .95), (.96, .94, .88), (.95, .91, .82), (.93, .94, .93), (.97, .95, .90), (.94, .88, .78), (.98, .98, .96)]      # mostly white-washed and cream, as in the reference photos
def building_polygon(e):
    """a shapely polygon (with courtyards) for a building way or a multipolygon relation, or None"""
    if e['type'] == 'way':
        pts = ring(e)
        if len(pts) < 3: return None
        pg = Polygon(pts)
    elif e['type'] == 'relation':
        outer = [LineString([proj(g) for g in m['geometry']]) for m in e.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
        inner = [LineString([proj(g) for g in m['geometry']]) for m in e.get('members', []) if m.get('role') == 'inner' and m.get('geometry')]
        if not outer: return None
        outs = list(shapely.ops.polygonize(shapely.ops.linemerge(outer)))
        if not outs: return None
        pg = max(outs, key=lambda q: q.area)
        holes = [q for q in shapely.ops.polygonize(shapely.ops.linemerge(inner))] if inner else []
        for h in holes: pg = pg.difference(h)
        if pg.geom_type != 'Polygon': pg = max(pg.geoms, key=lambda q: q.area)
    else: return None
    if not pg.is_valid: pg = pg.buffer(0)
    if pg.is_empty or pg.geom_type != 'Polygon' or pg.area < 6: return None
    pg = pg.simplify(.25)
    if pg.is_empty or pg.geom_type != 'Polygon': return None
    return shapely.geometry.polygon.orient(pg, 1.0)            # exterior counter-clockwise, courtyards clockwise: the right of every edge is outside the solid

import shapely.ops
buildings = []
for e in els:
    t = e.get('tags', {})
    if e['type'] not in ('way', 'relation') or 'building' not in t: continue
    poly = building_polygon(e)
    if poly is None or not inside_box(list(poly.exterior.coords), -20): continue
    kind = t['building']; A = poly.area
    informal = A < 40 or kind in ('shed', 'hut', 'kiosk', 'container', 'roof', 'garage', 'garages')
    lv = None
    try: lv = float(t.get('building:levels', ''))
    except ValueError: pass
    if not lv: lv = LEVELS.get(kind, 1 if (informal or kind in ('house', 'detached', 'bungalow', 'residential')) else (2 if A > 400 else 1))
    lv = max(1, int(round(lv)))
    h_tag = None
    try: h_tag = float(t.get('height', ''))
    except ValueError: pass
    buildings.append(dict(id=e['id'], poly=poly, kind=kind, informal=informal, lv=lv, htag=h_tag, name=t.get('name', ''), roof=t.get('roof:shape', ''), tint=TINTS[e['id'] % len(TINTS)], public=kind in PUBLIC or A > 500 or t.get('amenity') == 'library'))

walls = []
for e in els:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('barrier') in ('wall', 'fence', 'retaining_wall') and e.get('geometry'):
        pts = [proj(g) for g in e['geometry']]
        if inside_box(pts, 5): walls.append(dict(pts=pts, kind=t['barrier'], h=2.3 if t['barrier'] == 'wall' else 1.8))
waters = []
for e in els:
    t = e.get('tags', {})
    if e['type'] == 'way' and (t.get('natural') == 'water' or t.get('leisure') == 'swimming_pool') and e.get('geometry'):
        pts = ring(e)
        if len(pts) >= 3 and inside_box(pts, 0):
            pg = Polygon(pts)
            if pg.is_valid and pg.area > 5: waters.append(dict(poly=shapely.geometry.polygon.orient(pg, 1.0), pool=t.get('leisure') == 'swimming_pool'))
lawns, pitches, parks, carparks = [], [], [], []
for e in els:
    t = e.get('tags', {})
    if e['type'] != 'way' or not e.get('geometry'): continue
    pts = ring(e)
    if len(pts) < 3 or not inside_box(pts, 20): continue
    pg = Polygon(pts)
    if not pg.is_valid: pg = pg.buffer(0)
    if pg.is_empty or pg.geom_type != 'Polygon': continue
    if t.get('landuse') in ('grass', 'recreation_ground', 'meadow', 'village_green', 'cemetery') or t.get('leisure') in ('park', 'garden', 'golf_course') or t.get('natural') in ('wood', 'scrub', 'grassland', 'heath'): lawns.append(pg)
    elif t.get('leisure') == 'pitch': pitches.append(pg)
    elif t.get('amenity') == 'parking' or t.get('landuse') in ('commercial', 'retail', 'industrial'):
        parks.append(pg)
        if t.get('amenity') == 'parking' and t.get('parking', 'surface') in ('surface', 'street_side', 'lane', 'layby', 'surface;street_side'): carparks.append(pg)
print(f'{len(roads)} roads, {len(buildings)} buildings, {len(walls)} walls, {len(waters)} water, {len(lawns)} lawns, {len(pitches)} pitches, {len(parks)} parking')

# ------------------------------------------------------------------ shape the ground: building pads first, then roads
for b in buildings:
    if b['name'] == 'The Balme Library' and balme.applies(b['poly']): b.update(balme=True, tint=(.98, .97, .94), lv=2, htag=None, public=True)       # hand-built roofs, tower and porch (tools/blender/balme.py)
    poly = b['poly']; c0, c1, r0, r1 = window(*poly.bounds)
    xs, ys = GX[r0:r1, c0:c1], GY[r0:r1, c0:c1]; m = shapely.contains_xy(poly.buffer(1.5), xs, ys)
    vals = H[r0:r1, c0:c1][m]
    b['pad'] = float(np.median(vals)) if vals.size else float(hat(*poly.centroid.coords[0])) + .0
    b['pad'] = round(b['pad'] + .12, 2)
    level(poly.buffer(1.0), b['pad'] - .12, 5)
    if b.get('balme'): level(shapely.geometry.box(balme.XC - 30, 94, balme.XC + 30, balme.FRONT), b['pad'] - .62, 9)       # the paved forecourt, half a metre below the entrance floor
road_z = {}
order = sorted(range(len(roads)), key=lambda i: roads[i]['w'])   # wide roads last so they win at junctions
for i in order:
    r = roads[i]; ln = LineString(r['pts']); n = max(2, int(ln.length / 2.5) + 1)
    s = np.linspace(0, ln.length, n); P = np.array([ln.interpolate(v).coords[0] for v in s])
    z = hat(P[:, 0], P[:, 1]); k = 3
    z = np.convolve(np.pad(z, (k, k), mode='edge'), np.ones(2 * k + 1) / (2 * k + 1), mode='valid')   # a smooth profile along the road
    road_z[i] = (P, z)
    if r['w'] < 2.5: continue
    rad = r['w'] / 2 + .8
    for (px, py), pz in zip(P, z):
        c0, c1, r0, r1 = window(px - rad - 3, py - rad - 3, px + rad + 3, py + rad + 3)
        xs, ys = GX[r0:r1, c0:c1], GY[r0:r1, c0:c1]; d = np.hypot(xs - px, ys - py)
        w = 1 - smooth((d - rad) / 3); sub = H[r0:r1, c0:c1]; sub[:] = np.where(w > 0, sub * (1 - w) + pz * w, sub)

# ------------------------------------------------------------------ mesh helpers
MATS = {}
def material(name, rgb=(.8, .8, .8), rough=.8, metal=0.):
    if name not in MATS:
        m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
        MATS[name] = m
    return MATS[name]
PAL = {'plaster': (.9, .86, .78), 'concrete': (.62, .62, .6), 'glass': (.05, .08, .1), 'frame': (.15, .16, .18), 'door': (.2, .12, .08), 'roof_metal': (.45, .2, .15), 'roof_tile': (.55, .2, .12), 'roof_flat': (.35, .35, .34),
       'ground': (.4, .5, .2), 'asphalt': (.2, .2, .21), 'shoulder': (.55, .35, .25), 'mark': (.9, .9, .85), 'pave': (.6, .58, .5), 'dirt': (.5, .33, .24), 'water': (.1, .2, .25), 'room': (.5, .45, .4), 'wall_block': (.75, .72, .65), 'bcol': (1, 0, 1)}

class MB:
    def __init__(s): s.v = []; s.f = []; s.c = []
    def quad(s, a, b, c, d, col=None, flip_to=None, alpha=None):
        al = list(alpha) if alpha is not None else [1.0] * 4         # per-corner alpha: the plaster shader reads it as metres above the foot of the wall
        if flip_to is not None:                                      # make the face point along flip_to
            n = np.cross(np.subtract(b, a), np.subtract(c, a)) + np.cross(np.subtract(c, a), np.subtract(d, a))
            if np.dot(n, flip_to) < 0: a, b, c, d = d, c, b, a; al = al[::-1]
        i = len(s.v); s.v += [a, b, c, d]; s.f.append((i, i + 1, i + 2, i + 3)); rgb = tuple((col or (1, 1, 1))[:3]); s.c += [rgb + (float(x),) for x in al]
    def tri(s, a, b, c, col=None, flip_to=None, alpha=1.0):
        if flip_to is not None and np.dot(np.cross(np.subtract(b, a), np.subtract(c, a)), flip_to) < 0: b, c = c, b
        i = len(s.v); s.v += [a, b, c]; s.f.append((i, i + 1, i + 2)); s.c += [tuple((col or (1, 1, 1))[:3]) + (float(alpha),)] * 3
    def poly(s, pts, z, up=True, col=None):                          # a horizontal polygon (list of points or a shapely Polygon, holes allowed), triangulated
        pg = pts if isinstance(pts, Polygon) else Polygon(pts)
        if not pg.is_valid: pg = pg.buffer(0)
        if pg.is_empty or pg.geom_type != 'Polygon': return
        try: tris = shapely.constrained_delaunay_triangles(pg)
        except Exception: tris = []
        for t in getattr(tris, 'geoms', []):
            if not pg.buffer(.01).contains(t.representative_point()): continue
            q = list(t.exterior.coords)[:3]; s.tri((q[0][0], q[0][1], z), (q[1][0], q[1][1], z), (q[2][0], q[2][1], z), col, (0, 0, 1 if up else -1))
    def box(s, o, ax, ay, az, sx, sy, sz, col=None, bottom=True):  # a box from corner o along unit axes ax, ay, az with sizes sx, sy, sz
        o, ax, ay, az = map(np.array, (o, ax, ay, az)); p = lambda i, j, k: tuple(o + ax * sx * i + ay * sy * j + az * sz * k)
        for (a, b, c, d, nrm) in ((p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1), az), (p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1), -ay), (p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1), ax),
                                  (p(1, 1, 0), p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), ay), (p(0, 1, 0), p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), -ax)) + (((p(0, 1, 0), p(1, 1, 0), p(1, 0, 0), p(0, 0, 0), -az),) if bottom else ()):
            s.quad(a, b, c, d, col, nrm)

bank = defaultdict(MB)                       # (chunk, material) -> mesh builder
def chunk_of(x, y): return (int(math.floor(x / CH)), int(math.floor(y / CH)))
def B(x, y, mat): return bank[(chunk_of(x, y), mat)]

# ------------------------------------------------------------------ ground (smooth, shared vertices, vertex-welded across chunks by sampling the same raster)
ground_meshes = []
cells = int(round(CH / args.cell))
for cx in range(int(math.floor(-R / CH)), int(math.ceil(R / CH))):
    for cy in range(int(math.floor(-R / CH)), int(math.ceil(R / CH))):
        x0, y0 = cx * CH, cy * CH
        if x0 >= R or y0 >= R or x0 + CH <= -R or y0 + CH <= -R: continue
        xs = np.clip(x0 + np.arange(cells + 1) * args.cell, -R, R); ys = np.clip(y0 + np.arange(cells + 1) * args.cell, -R, R)
        gx, gy = np.meshgrid(xs, ys); gz = hat(gx, gy)
        ground_meshes.append(((cx, cy), gx, gy, gz))

# the far apron: the same SRTM ground, 40 m cells, from the edge of the detailed map out to 2.4 km, so the horizon is land and not a sky photo
AP = 40.0; EXT = R + 2400
ax = np.arange(-EXT, EXT + .1, AP); agx, agy = np.meshgrid(ax, ax); agz = srtm(agx, agy) - ref
ring_cells = np.maximum(abs(agx), abs(agy)) >= R - 1e-6
apron_cells = []
n_ap = len(ax)
for r_ in range(n_ap - 1):
    for q_ in range(n_ap - 1):
        cxm, cym = (ax[q_] + ax[q_ + 1]) / 2, (ax[r_] + ax[r_ + 1]) / 2
        if abs(cxm) < R and abs(cym) < R: continue
        apron_cells.append((r_ * n_ap + q_, r_ * n_ap + q_ + 1, (r_ + 1) * n_ap + q_ + 1, (r_ + 1) * n_ap + q_))
# the inner edge of the apron is stitched to the detailed raster so there is no step at the border
edge = (np.maximum(abs(agx), abs(agy)) <= R + 1e-6) & (np.maximum(abs(agx), abs(agy)) >= R - 1e-6)
agz[edge] = hat(np.clip(agx[edge], -R, R), np.clip(agy[edge], -R, R))

# ------------------------------------------------------------------ roads
def ribbon(mb, P, z, w, lift, col=None, off=0.):
    """a flat strip along polyline P (n x 2) at heights z + lift, width w, shifted sideways by off."""
    n = len(P)
    if n < 2: return
    d = np.gradient(P, axis=0); d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6); nr = np.stack([d[:, 1], -d[:, 0]], 1)
    L = P + nr * (off + w / 2); Rr = P + nr * (off - w / 2)
    for i in range(n - 1):
        mb.quad((L[i][0], L[i][1], z[i] + lift), (Rr[i][0], Rr[i][1], z[i] + lift), (Rr[i + 1][0], Rr[i + 1][1], z[i + 1] + lift), (L[i + 1][0], L[i + 1][1], z[i + 1] + lift), col, (0, 0, 1))
for i in order:
    r = roads[i]; P, z = road_z[i]
    if r['w'] < 1.2 or len(P) < 2: continue
    pri = {'trunk': 5, 'primary': 5, 'secondary': 4, 'tertiary': 3, 'residential': 2, 'unclassified': 2}.get(r['hw'], 1)
    seg = [(0, len(P))]
    # chop long roads so each piece belongs to one chunk (by its middle)
    pieces = []; start = 0
    for j in range(1, len(P) + 1):
        if j == len(P) or chunk_of(*P[j]) != chunk_of(*P[start]):
            pieces.append((max(0, start - (1 if start else 0)), j)); start = j
    for a, b in pieces:
        Pp, zz = P[a:b], z[a:b]
        if len(Pp) < 2: continue
        mid = Pp[len(Pp) // 2]; mat = r['kind'] if r['kind'] != 'asphalt' else 'asphalt'
        if r['kind'] == 'asphalt' and r['w'] >= 3.4: ribbon(B(*mid, 'shoulder'), Pp, zz, r['w'] + 1.6, .02 + pri * .002)
        ribbon(B(*mid, mat), Pp, zz, r['w'], .03 + pri * .002 + (.004 if r['kind'] != 'asphalt' else 0))
        if r['kind'] == 'asphalt' and r['w'] >= 5.4:                     # centre dashes (continuous line on the wide roads) and edge lines
            ln = LineString(Pp); L = ln.length; dash, gap = (L, 0) if r['hw'] in ('trunk', 'primary') else (3.0, 6.0)
            pos = 0.0; mk = B(*mid, 'mark')
            while pos < L - .5:
                e2 = min(L, pos + dash); n2 = max(2, int((e2 - pos) / 2) + 1); ss = np.linspace(pos, e2, n2)
                Q = np.array([ln.interpolate(v).coords[0] for v in ss]); Zq = np.interp(ss, np.linspace(0, L, len(Pp)), zz)
                ribbon(mk, Q, Zq, .14, .036 + pri * .002); pos = e2 + gap if gap else L
            if r['w'] >= 7:
                for sd in (-1, 1): ribbon(mk, Pp, zz, .12, .036 + pri * .002, off=sd * (r['w'] / 2 - .35))

# ------------------------------------------------------------------ buildings
FH = 3.4
def local_frame(p0, p1):
    d = np.subtract(p1, p0); L = float(np.hypot(*d)); d = d / L; return L, d, np.array([d[1], -d[0]])

def window_wall(mb_w, mb_g, mb_f, mb_c, mb_d, p0, p1, z_base, floors, col, style, door_bay=None, blank=False, mb_r=None, band=False):
    L, d, n = local_frame(p0, p1)
    def P(u, off, z): return (p0[0] + d[0] * u + n[0] * off, p0[1] + d[1] * u + n[1] * off, z)
    up = (0, 0, 1); ztop = z_base + floors * FH
    def panel(u0, u1, z0, z1, off=0.):
        if u1 - u0 > .01 and z1 - z0 > .01: mb_w.quad(P(u0, off, z0), P(u1, off, z0), P(u1, off, z1), P(u0, off, z1), col, (n[0], n[1], 0), alpha=(z0 - z_base + (100 if band else 0), z0 - z_base + (100 if band else 0), z1 - z_base + (100 if band else 0), z1 - z_base + (100 if band else 0)))
    if blank or L < 2.2:
        panel(0, L, z_base, ztop); return
    bay = 3.4 if style == 'public' else 3.0
    nb = max(1, int(round(L / bay))); bw = L / nb
    ww, wh, sill, dd = (1.7, 1.5, .95, .22) if style == 'public' else (1.15, 1.15, 1.0, .18)
    ww = min(ww, bw - .8)
    if ww < .5: panel(0, L, z_base, ztop); return
    for f in range(floors):
        zb = z_base + f * FH; zt = zb + FH; zl = zb + sill; zh = zl + wh
        for b in range(nb):
            u0, u1 = b * bw, (b + 1) * bw; uc = (u0 + u1) / 2; x0, x1 = uc - ww / 2, uc + ww / 2
            door = f == 0 and door_bay == b
            if door:
                dw, dh = 1.3, 2.25; x0, x1 = uc - dw / 2, uc + dw / 2; zl, zh = zb, zb + dh
            else: zl, zh = zb + sill, zb + sill + wh
            panel(u0, x0, zb, zt); panel(x1, u1, zb, zt); panel(x0, x1, zb, zl); panel(x0, x1, zh, zt)
            # reveals
            mb_w.quad(P(x0, 0, zl), P(x0, -dd, zl), P(x0, -dd, zh), P(x0, 0, zh), col, (d[0], d[1], 0))
            mb_w.quad(P(x1, 0, zl), P(x1, -dd, zl), P(x1, -dd, zh), P(x1, 0, zh), col, (-d[0], -d[1], 0))
            mb_w.quad(P(x0, 0, zh), P(x1, 0, zh), P(x1, -dd, zh), P(x0, -dd, zh), col, (0, 0, -1))
            if not door: mb_w.quad(P(x0, 0, zl), P(x1, 0, zl), P(x1, -dd, zl), P(x0, -dd, zl), col, (0, 0, 1))
            if door:                                                     # a dark wooden/steel leaf set back in the opening, with a concrete step and a canopy
                mb_d.quad(P(x0, -dd, zl), P(x1, -dd, zl), P(x1, -dd, zh), P(x0, -dd, zh), None, (n[0], n[1], 0))
                mb_c.box(P(x0 - .3, 0, zl - .02), d.tolist() + [0], (n[0], n[1], 0), up, (x1 - x0) + .6, .9, .18, None, True) if False else None
                mb_c.box(P(x0 - .4, 0, zh + .12), (d[0], d[1], 0), (n[0], n[1], 0), up, (x1 - x0) + .8, 1.3, .1)
                mb_c.box(P(x0 - .3, 0, zb - .02), (d[0], d[1], 0), (n[0], n[1], 0), up, (x1 - x0) + .6, .8, .16)
                continue
            # glass + frame (frame is a ring of four flat strips in front of the glass)
            mb_g.quad(P(x0, -dd, zl), P(x1, -dd, zl), P(x1, -dd, zh), P(x0, -dd, zh), None, (n[0], n[1], 0))
            if mb_r is not None:                                         # a dim room behind the glass: five faces, one random look per window (the shader reads it from the vertex colour)
                p_ = P(uc, 0, zl); rr = random.Random(hash((round(p_[0], 2), round(p_[1], 2), round(zl, 2))))
                rc = (rr.random(), rr.random(), rr.random()); ob = -(dd + 1.2)
                mb_r.quad(P(x0, ob, zl), P(x1, ob, zl), P(x1, ob, zh), P(x0, ob, zh), rc, (n[0], n[1], 0))
                mb_r.quad(P(x0, -dd, zl), P(x0, ob, zl), P(x0, ob, zh), P(x0, -dd, zh), rc, (d[0], d[1], 0))
                mb_r.quad(P(x1, -dd, zl), P(x1, ob, zl), P(x1, ob, zh), P(x1, -dd, zh), rc, (-d[0], -d[1], 0))
                mb_r.quad(P(x0, -dd, zl), P(x1, -dd, zl), P(x1, ob, zl), P(x0, ob, zl), rc, (0, 0, 1))
                mb_r.quad(P(x0, -dd, zh), P(x1, -dd, zh), P(x1, ob, zh), P(x0, ob, zh), rc, (0, 0, -1))
            fw = .06; o = -dd + .015
            for (a0, a1, b0, b1) in ((x0, x1, zl, zl + fw), (x0, x1, zh - fw, zh), (x0, x0 + fw, zl, zh), (x1 - fw, x1, zl, zh)):
                mb_f.quad(P(a0, o, b0), P(a1, o, b0), P(a1, o, b1), P(a0, o, b1), None, (n[0], n[1], 0))
            mb_f.quad(P(uc - .02, o + .005, zl), P(uc + .02, o + .005, zl), P(uc + .02, o + .005, zh), P(uc - .02, o + .005, zh), None, (n[0], n[1], 0))
            if style == 'public':                                        # concrete sunshade over the opening and a projecting sill
                mb_c.box(P(x0 - .25, 0, zh + .1), (d[0], d[1], 0), (n[0], n[1], 0), up, ww + .5, .65, .09)
            mb_c.box(P(x0 - .08, 0, zl - .06), (d[0], d[1], 0), (n[0], n[1], 0), up, ww + .16, .12, .06)

ROOF_TINTS = [(1.0, 1.0, 1.0), (0.93, 0.84, 0.80), (0.78, 0.66, 0.64), (0.62, 0.52, 0.52)]       # terracotta, a little faded, darker brick red, maroon

def hip_roof(b, K, top, rr):
    """Clay-tile hipped roof over any footprint. The height at every point is `pitch x distance to the eave line` (that is what a hip roof is), capped
    so a very wide building does not get a tower of a roof; the surface is triangulated from the eave line plus a grid of interior points."""
    poly = b['poly']; ov = .55
    eave = poly.buffer(ov, join_style=2, mitre_limit=3)
    if eave.is_empty: return False
    if eave.geom_type != 'Polygon': eave = max(eave.geoms, key=lambda g: g.area)
    eave = shapely.geometry.polygon.orient(eave, 1.0); bd = eave.boundary
    minx, miny, maxx, maxy = eave.bounds
    gx, gy = np.meshgrid(np.arange(minx, maxx + 1.2, 1.2), np.arange(miny, maxy + 1.2, 1.2)); g = np.c_[gx.ravel(), gy.ravel()]
    inside = shapely.contains_xy(eave, g[:, 0], g[:, 1]); g = g[inside]
    dg = shapely.distance(shapely.points(g[:, 0], g[:, 1]), bd) if len(g) else np.zeros(0)
    keep = dg > .5; g = g[keep]; dg = dg[keep]
    ring = []
    for r in [eave.exterior] + list(eave.interiors):
        L = r.length; n = max(int(L / 2.0), 4)
        ring += [r.interpolate(i * L / n).coords[0] for i in range(n)] + list(r.coords)[:-1]
    ring = np.unique(np.round(np.array(ring), 3), axis=0)
    dmax = max(float(dg.max()) if len(dg) else 0.0, .8)
    pitch = min(math.tan(25 * DEG), 3.6 / dmax)
    zeave = top - pitch * ov
    pts2 = np.vstack([ring, g]); dd = np.concatenate([np.zeros(len(ring)), dg])
    if len(pts2) < 4: return False
    try: tri = Delaunay(pts2)
    except Exception: return False
    tint = ROOF_TINTS[rr.choice([0, 0, 0, 1, 1, 2, 3])]; mt = K('roof_tile'); variant = 2.0 if rr.random() < .25 else 1.0     # 2 = the weathered, mossy tile scan
    P3 = lambda i: (pts2[i][0], pts2[i][1], zeave + pitch * dd[i])
    pe = shapely.prepared.prep(eave)
    for t in tri.simplices:
        cx_, cy_ = pts2[t].mean(0)
        if not pe.contains(Point(cx_, cy_)): continue
        mt.tri(P3(t[0]), P3(t[1]), P3(t[2]), tint, (0, 0, 1), alpha=variant)
    mc = K('concrete')
    for r in [eave.exterior]:                                             # fascia board round the eave and a flat soffit under the overhang
        cs = list(r.coords)
        for i in range(len(cs) - 1):
            a0, a1 = cs[i], cs[i + 1]
            if math.hypot(a1[0] - a0[0], a1[1] - a0[1]) < .05: continue
            mc.quad((a0[0], a0[1], zeave), (a1[0], a1[1], zeave), (a1[0], a1[1], zeave - .22), (a0[0], a0[1], zeave - .22), (.93, .92, .9), (a1[1] - a0[1], -(a1[0] - a0[0]), 0))
    try:
        sof = eave.difference(poly)
        for sg in (getattr(sof, 'geoms', [sof])): mc.poly(sg, zeave - .2, False, (.85, .84, .82))
    except Exception: pass
    return True

def build_building(b):
    poly = b['poly']; pts = list(poly.exterior.coords)[:-1]; c = poly.centroid; cx, cy = c.x, c.y
    rings = [pts] + [list(r.coords)[:-1] for r in poly.interiors]       # outer wall, then the walls round any courtyards (they run clockwise, so "right" is still outside the solid)
    ch = chunk_of(cx, cy); K = lambda m: bank[(ch, m)]
    pad = b['pad']; col = b['tint']
    mw, mg, mf, mc, md, mr = K('plaster'), K('glass'), K('frame'), K('concrete'), K('door'), K('room')
    floors = b['lv']; style = 'public' if b['public'] else 'house'
    H = floors * FH if not b['htag'] else b['htag']
    if b['informal']: floors, H = 1, 2.7; style = 'house'
    # older low halls have a red-painted band along the foot of the wall (reference photos); bo = 100 marks it for the plaster shader (vertex alpha = metres above the pad, +100 when banded)
    band = (not b['informal']) and floors <= 3 and random.Random(b['id'] + 99).random() < .5 and not b.get('balme'); bo = 100 if band else 0
    # the wall starts below the pad so it never floats over a slope
    zb = pad - .6
    ground = min(hat(x, y) for x, y in pts + [(cx, cy)])
    zb = min(zb, ground - .15)
    # the door faces the nearest road
    door_edge = None
    if road_tree is not None and not b['informal']:
        best = 1e9
        for i in range(len(pts)):
            p0, p1 = pts[i], pts[(i + 1) % len(pts)]
            if math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 4: continue
            mid = Point((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2)
            dd = min(road_lines[j].distance(mid) for j in road_tree.query(mid.buffer(80))) if len(road_tree.query(mid.buffer(80))) else 80
            if dd < best: best, door_edge = dd, i
    elif b['informal']: door_edge = None
    nedge = len(pts)
    for ri, rp in enumerate(rings):
      for i in range(len(rp)):
        p0, p1 = rp[i], rp[(i + 1) % len(rp)]
        L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        if L < .3: continue
        _, d, n = local_frame(p0, p1)
        mw.quad((p0[0], p0[1], zb), (p1[0], p1[1], zb), (p1[0], p1[1], pad), (p0[0], p0[1], pad), col, (n[0], n[1], 0), alpha=(zb - pad + bo, zb - pad + bo, bo, bo))     # plinth below the first floor
        blank = b['informal'] or (L < 2.5) or (rng.random() < .07 and L > 12)
        door_bay = None
        if ri == 0 and i == door_edge and L >= 3: door_bay = max(0, int(round(L / (3.4 if style == 'public' else 3.0))) // 2)
        window_wall(mw, mg, mf, mc, md, p0, p1, pad, floors, col, style, door_bay, blank, mr, band)
        if H > floors * FH + .05:                                          # wall above the windowed storeys, up to the roof edge
            mw.quad((p0[0], p0[1], pad + floors * FH), (p1[0], p1[1], pad + floors * FH), (p1[0], p1[1], pad + H), (p0[0], p0[1], pad + H), col, (n[0], n[1], 0), alpha=(floors * FH + bo, floors * FH + bo, H + bo, H + bo))
    top = pad + H
    # roof: gabled corrugated sheets on small rectangular buildings, otherwise flat with a parapet
    rect = poly.minimum_rotated_rectangle
    if not poly.interiors and (b['informal'] or not b['public']) and floors == 1 and rect.geom_type == 'Polygon' and poly.area / rect.area > .82 and poly.area < 400:
        rc = list(rect.exterior.coords)[:4]; e0 = np.subtract(rc[1], rc[0]); e1 = np.subtract(rc[2], rc[1])
        if np.hypot(*e0) < np.hypot(*e1): e0, e1 = e1, e0; rc = rc[1:] + rc[:1]
        a = e0 / np.hypot(*e0); bb = np.array([-a[1], a[0]]); hl, hw = np.hypot(*e0) / 2, np.hypot(*e1) / 2; C = np.array([c.x, c.y]); ov = .45
        slope = math.tan(20 * DEG) if not b['informal'] else math.tan(8 * DEG); rh = (hw + ov) * slope
        def Q(u, v, z): p = C + a * u + bb * v; return (p[0], p[1], z)
        mr = K('roof_metal' if b['informal'] else 'roof_tile')
        for sg in (-1, 1):
            mr.quad(Q(-hl - ov, sg * (hw + ov), top - ov * slope), Q(hl + ov, sg * (hw + ov), top - ov * slope), Q(hl + ov, 0, top + hw * slope), Q(-hl - ov, 0, top + hw * slope), None, (0, 0, 1))
            mr.quad(Q(-hl - ov, sg * (hw + ov), top - ov * slope), Q(hl + ov, sg * (hw + ov), top - ov * slope), Q(hl + ov, sg * (hw + ov), top - ov * slope - .08), Q(-hl - ov, sg * (hw + ov), top - ov * slope - .08), None, (bb[0] * sg, bb[1] * sg, 0))
        for sg in (-1, 1):
            mw.tri(Q(sg * hl, -hw, top), Q(sg * hl, hw, top), Q(sg * hl, 0, top + hw * slope), col, (a[0] * sg, a[1] * sg, 0))
        mw.poly([tuple(p) for p in pts], top - .05, True, col)            # ceiling cap so no sky shows through
    elif b.get('balme'):
        mw.poly(poly, top - .05, True, col)                                # flat ceiling under the roofs, so no sky shows through
        balme.build(K, b, pad, top, rng)
        slab = shapely.geometry.box(balme.XC - 30, 94, balme.XC + 30, balme.FRONT); K('pave').poly(slab, pad - .5, True)
        for (a0, a1, n_) in (((balme.XC - 30, 94), (balme.XC + 30, 94), (0, -1)), ((balme.XC - 30, 94), (balme.XC - 30, balme.FRONT), (-1, 0)), ((balme.XC + 30, 94), (balme.XC + 30, balme.FRONT), (1, 0))):
            mc.quad((a0[0], a0[1], pad - .75), (a1[0], a1[1], pad - .75), (a1[0], a1[1], pad - .45), (a0[0], a0[1], pad - .45), (.82, .8, .76), (n_[0], n_[1], 0))     # kerb
    elif (not b['informal']) and (floors <= 3 or (floors <= 5 and random.Random(b['id']).random() < .55)) and hip_roof(b, K, top, random.Random(b['id'] * 7 + 1)):
        pass                                                              # clay-tile hip roof, the Legon look (see the reference photos)
    else:
        par = .55; K('roof_flat')
        # inner ring of the parapet by mitred offset
        inner = []
        for i in range(nedge):
            pa, pb, pc = np.array(pts[i - 1]), np.array(pts[i]), np.array(pts[(i + 1) % nedge])
            d0 = pb - pa; d0 /= max(np.hypot(*d0), 1e-6); d1 = pc - pb; d1 /= max(np.hypot(*d1), 1e-6)
            n0 = np.array([-d0[1], d0[0]]); n1 = np.array([-d1[1], d1[0]])    # inward (left of travel for a ccw ring)
            den = 1 + float(np.dot(n0, n1)); m = (n0 + n1) / max(den, .25) * .22; inner.append(tuple(pb + m))
        ok = (not poly.interiors) and Polygon(inner).is_valid and Polygon(inner).area > poly.area * .5
        if ok:
            for i in range(nedge):
                a0, a1 = pts[i], pts[(i + 1) % nedge]; b0, b1 = inner[i], inner[(i + 1) % nedge]
                mw.quad((a0[0], a0[1], top), (a1[0], a1[1], top), (a1[0], a1[1], top + par), (a0[0], a0[1], top + par), col, (0, 0, 0) if False else (np.subtract(a1, a0)[1], -np.subtract(a1, a0)[0], 0))
                mc.quad((a0[0], a0[1], top + par), (a1[0], a1[1], top + par), (b1[0], b1[1], top + par), (b0[0], b0[1], top + par), None, (0, 0, 1))
                mw.quad((b0[0], b0[1], top), (b1[0], b1[1], top), (b1[0], b1[1], top + par), (b0[0], b0[1], top + par), col, (-(np.subtract(a1, a0)[1]), np.subtract(a1, a0)[0], 0))
            K('roof_flat').poly(inner, top + .01, True)
        else:
            K('roof_flat').poly(poly, top + .01, True)
            for rp in rings[:1]:                                            # a plain parapet wall on the outer edge only
                for i in range(len(rp)):
                    a0, a1 = rp[i], rp[(i + 1) % len(rp)]; dv = np.subtract(a1, a0)
                    mw.quad((a0[0], a0[1], top), (a1[0], a1[1], top), (a1[0], a1[1], top + par), (a0[0], a0[1], top + par), col, (dv[1], -dv[0], 0))
    # simple collider: the footprint prism (courtyards stay open)
    kc = K('bcol')
    for rp in rings:
        for i in range(len(rp)):
            p0, p1 = rp[i], rp[(i + 1) % len(rp)]; _, d, n = local_frame(p0, p1)
            kc.quad((p0[0], p0[1], zb), (p1[0], p1[1], zb), (p1[0], p1[1], top + .6), (p0[0], p0[1], top + .6), None, (n[0], n[1], 0))
    kc.poly(poly, top + .6, True)
    b['top'] = top
for b in buildings: build_building(b)

# ------------------------------------------------------------------ garden walls, water
for w in walls:
    P = np.array(w['pts']); z = hat(P[:, 0], P[:, 1]) + .0
    for i in range(len(P) - 1):
        p0, p1 = P[i], P[i + 1]; L, d, n = local_frame(p0, p1)
        if L < .2: continue
        mb = B(*((p0 + p1) / 2), 'wall_block'); th = .25 if w['kind'] == 'wall' else .06
        mb.box((p0[0] - n[0] * th / 2, p0[1] - n[1] * th / 2, min(z[i], z[i + 1]) - .3), (d[0], d[1], 0), (n[0], n[1], 0), (0, 0, 1), L, th, w['h'] + .3 + abs(z[i + 1] - z[i]) * .5)
for wt in waters:
    poly = wt['poly']; zz = float(min(hat(x, y) for x, y in poly.exterior.coords)) - (.2 if wt['pool'] else .05)
    c = poly.centroid; B(c.x, c.y, 'water').poly(list(poly.exterior.coords)[:-1], zz, True)
FOUNTAINS = []                                                                       # decorative fountains (amenity=fountain, e.g. the Balme Library Fountain): a raised stone basin with water; the jets are a model, placed with the street furniture
for e in els:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('amenity') == 'fountain' and e.get('geometry'):
        pts = ring(e)
        if len(pts) < 3 or not inside_box(pts, 0): continue
        pg = shapely.geometry.polygon.orient(Polygon(pts), 1.0)
        if pg.area < 25: continue
        zf = float(max(hat(x, y) for x, y in pg.exterior.coords)); P_ = np.array(pg.exterior.coords)
        for i in range(len(P_) - 1):
            p0, p1 = P_[i], P_[i + 1]; L, d, n = local_frame(p0, p1)
            if L < .2: continue
            B(*((p0 + p1) / 2), 'wall_block').box((p0[0] - n[0] * .3, p0[1] - n[1] * .3, zf - .6), (d[0], d[1], 0), (n[0], n[1], 0), (0, 0, 1), L, .6, 1.05)
        c = pg.centroid; B(c.x, c.y, 'water').poly(list(pg.exterior.coords)[:-1], zf + .3, True)
        mrr = pg.minimum_rotated_rectangle; rc = list(mrr.exterior.coords); e0 = np.array(rc[1]) - np.array(rc[0]); e1 = np.array(rc[2]) - np.array(rc[1])
        long_ = e0 if np.hypot(*e0) >= np.hypot(*e1) else e1; Ll = float(np.hypot(*long_)); ax = long_ / max(Ll, 1e-6)
        FOUNTAINS.append(dict(c=(c.x, c.y), ax=ax, L=Ll, w=float(min(np.hypot(*e0), np.hypot(*e1))), z=zf))

# ------------------------------------------------------------------ splat map (R grass, G bare soil, B paving) for the ground shader
from PIL import Image, ImageDraw, ImageFilter
PX = 0.6; SZ = int(2 * R / PX); sp = np.zeros((SZ, SZ, 3), np.uint8)
def px(pts): return [((x + R) / PX, (R - y) / PX) for x, y in pts]
noise = np.random.RandomState(args.seed)
def vnoise(shape, scale):
    g = noise.rand(shape[0] // scale + 3, shape[1] // scale + 3); img = Image.fromarray((g * 255).astype(np.uint8)).resize((shape[1], shape[0]), Image.BICUBIC); return np.asarray(img) / 255
n1 = vnoise((SZ, SZ), 160); n2 = vnoise((SZ, SZ), 40)
grass = np.clip(.93 + (n1 - .5) * .6 + (n2 - .5) * .25, 0, 1)
img = Image.new('RGB', (SZ, SZ)); arr = np.stack([grass * 255, (1 - grass) * 255 * .8, np.zeros_like(grass)], 2).astype(np.uint8); img = Image.fromarray(arr); dr = ImageDraw.Draw(img)
for pg in lawns: dr.polygon(px(list(pg.exterior.coords)), fill=(255, 20, 0))
for pg in pitches: dr.polygon(px(list(pg.exterior.coords)), fill=(255, 0, 0))
for pg in parks: dr.polygon(px(list(pg.exterior.coords)), fill=(10, 40, 220))
for r in roads:
    if r['w'] < 1.2: continue
    ln = LineString(r['pts']).buffer(r['w'] / 2 + (1.6 if r['kind'] == 'asphalt' else .9), cap_style=2)
    if ln.geom_type == 'Polygon': dr.polygon(px(list(ln.exterior.coords)), fill=(30, 200, 0) if r['kind'] != 'pave' else (10, 60, 200))
for b in buildings:
    ap_ = b['poly'].buffer(2.6)
    if ap_.geom_type == 'Polygon': dr.polygon(px(list(ap_.exterior.coords)), fill=(20, 150, 90))
img = img.filter(ImageFilter.GaussianBlur(2)); img.save(os.path.join(args.out, 'splat.png'))

# ------------------------------------------------------------------ trees: a jittered grid, thinned by the lawn weights, kept off buildings and roads
obst = [b['poly'].buffer(3.5) for b in buildings] + [ln.buffer(r['w'] / 2 + 2.2) for ln, r in zip(road_lines, roads) if r['w'] >= 1.2]
if any(b.get('balme') for b in buildings): obst.append(shapely.geometry.box(balme.XC - 48, 60, balme.XC + 48, balme.FRONT + 2))        # no trees on the library's forecourt and the open lawn in front of it
otree = STRtree(obst) if obst else None
trees = []; sp_arr = np.asarray(img)
step = 11.0
for gx_ in np.arange(-R + 5, R - 5, step):
    for gy_ in np.arange(-R + 5, R - 5, step):
        x, y = gx_ + rng.uniform(-4.5, 4.5), gy_ + rng.uniform(-4.5, 4.5)
        ix, iy = int((x + R) / PX), int((R - y) / PX); gr = sp_arr[iy, ix, 0] / 255; soil = sp_arr[iy, ix, 1] / 255; pv = sp_arr[iy, ix, 2] / 255
        # clumpy density: low-frequency noise
        dens = n1[iy, ix] * .8 + n2[iy, ix] * .2
        if rng.random() > .12 + .5 * gr * dens - pv or pv > .3: continue
        pt = Point(x, y)
        if otree is not None and len(otree.query(pt)) and any(obst[j].contains(pt) for j in otree.query(pt)): continue
        trees.append(dict(x=round(x, 2), y=round(y, 2), z=round(float(hat(x, y)), 2), kind=rng.choice(TREE_MIX), yaw=round(rng.uniform(0, 6.283), 2), s=round(rng.uniform(.85, 1.4), 2)))
print(len(trees), 'trees')

# far-field trees on the apron (R .. R + 1.5 km): only the impostor level is ever drawn for them (godot world.gd, info.ftrees). Own random stream, so nothing
# placed later changes. The real surroundings of the campus are wooded suburbs, so the density follows slow noise: dense woods, thinner lawns and roofs between.
frng = np.random.default_rng(77); ph = frng.uniform(0, 6.28, 4)
ftrees = []
FAR_EXT = R + 1500
for gx_ in np.arange(-FAR_EXT, FAR_EXT, 34.0):
    for gy_ in np.arange(-FAR_EXT, FAR_EXT, 34.0):
        x, y = gx_ + frng.uniform(-15, 15), gy_ + frng.uniform(-15, 15)
        if max(abs(x), abs(y)) < R + 12 or max(abs(x), abs(y)) > FAR_EXT: continue
        nz = .5 + .25 * np.sin(x / 310 + ph[0]) * np.cos(y / 270 + ph[1]) + .25 * np.sin((x + y) / 190 + ph[2])
        if frng.random() > .22 + .6 * nz: continue
        ftrees.append((TREE_MIX[int(frng.integers(len(TREE_MIX)))], x, y, round(frng.uniform(0, 6.283), 2), round(frng.uniform(2.0, 3.2), 2)))
fz = srtm(np.array([t[1] for t in ftrees]), np.array([t[2] for t in ftrees])) - ref if ftrees else []
ftrees = [[t[0], round(float(t[1]), 1), round(float(z), 1), round(float(-t[2]), 1), t[3], t[4]] for t, z in zip(ftrees, fz)]      # Godot coordinates (x, up, -north)
print(len(ftrees), 'far trees')

# ------------------------------------------------------------------ cars: parking bays, kerbside cars, trotros at the bus stops, tuk-tuks and mopeds
# real car models (tools/blender/prep_vehicles.py); the cars list is [kind, x, y, z, yaw, pitch, roll, paint], Godot coordinates
import shapely.affinity
CAR_LEN = dict(corolla=4.62, civic=4.5, xenia=4.1, innova=4.6, fortuner=4.8, panther=4.5, alphard=4.9, hilux_blue=5.1, hilux_olive=5.2, carry=3.4, van_t1=5.1, angkot=3.9, tuktuk=2.7, moped=1.75, scooter=1.8, vespa=1.75)
CAR_WID = dict(tuktuk=1.4, moped=.6, scooter=.7, vespa=.6)
CARS_PARK = [('corolla', 30), ('civic', 7), ('xenia', 7), ('innova', 8), ('fortuner', 5), ('panther', 5), ('alphard', 3), ('hilux_blue', 3), ('hilux_olive', 2), ('carry', 3), ('van_t1', 4), ('angkot', 5)]
CARS_KERB = CARS_PARK + [('tuktuk', 3), ('moped', 6), ('scooter', 2), ('vespa', 1)]
TROTRO = [('angkot', 5), ('van_t1', 4), ('alphard', 2), ('innova', 2), ('panther', 1)]
PAINT_W = [(0, 38), (1, 24), (2, 16), (3, 12), (4, 10)]           # corolla: white, silver, black, blue, red
def wpick(lst):
    tot = sum(w for _, w in lst); t = rng.random() * tot
    for k, w in lst:
        t -= w
        if t <= 0: return k
    return lst[-1][0]
btree_cars = STRtree([b['poly'].buffer(.5) for b in buildings]) if buildings else None
cars = []; car_fps = []
def footprint(x, y, a, kind):
    L, W = CAR_LEN[kind], CAR_WID.get(kind, 1.95)
    return shapely.affinity.translate(shapely.affinity.rotate(shapely.geometry.box(-L / 2 - .25, -W / 2 - .15, L / 2 + .25, W / 2 + .15), a, use_radians=True, origin=(0, 0)), x, y)
car_tree_items = []
def free(fp, own_road=None, in_lot=None):
    if btree_cars is not None and any(buildings[j]['poly'].buffer(.5).intersects(fp) for j in btree_cars.query(fp)): return False
    if in_lot is None and road_tree is not None:
        for j in road_tree.query(fp):
            if j != own_road and roads[j]['w'] >= 2.5 and road_lines[j].distance(fp) < roads[j]['w'] / 2 + .2: return False
    for q in car_fps:
        if q.intersects(fp): return False
    return True
def add_car(kind, x, y, a, zc=None, pitch=None, roll=0.0, fp=None):
    if kind == 'corolla': col = wpick(PAINT_W)
    else: col = 0
    z = float(hat(x, y)) + .03 if zc is None else zc
    if pitch is None:
        L = CAR_LEN[kind] * .38; zf = float(hat(x + np.cos(a) * L, y + np.sin(a) * L)); zb = float(hat(x - np.cos(a) * L, y - np.sin(a) * L)); pitch = np.arctan2(zf - zb, 2 * L)
    cars.append([kind, *G(x, y, z), round(float(a), 3), round(float(pitch), 3), round(float(roll), 3), col])
    if fp is not None: car_fps.append(fp)
def G(x, y, z): return [round(float(x), 2), round(float(z), 2), round(float(-y), 2)]
# -- car parks (amenity=parking): rows of bays, nose in, with an aisle between pairs of rows
for pg in carparks:
    if pg.area < 120 or pg.area > 40000: continue
    mrr = pg.minimum_rotated_rectangle; cs = list(mrr.exterior.coords)
    e0 = np.array(cs[1]) - np.array(cs[0]); e1 = np.array(cs[2]) - np.array(cs[1])
    long_e = e0 if np.hypot(*e0) >= np.hypot(*e1) else e1
    ang = float(np.arctan2(long_e[1], long_e[0]))                                    # rows run along the long side, cars point across it
    inner = pg.buffer(-.5)
    if inner.is_empty: continue
    rot = shapely.affinity.rotate(inner, -ang, use_radians=True, origin=(0, 0))
    minx, miny, maxx, maxy = rot.bounds; occ = rng.uniform(.35, .85)
    v = miny
    cu, su = np.cos(ang), np.sin(ang)
    while v < maxy - 2.5:
        for row, (dv, face) in enumerate(((2.5, 1.0), (7.5, -1.0))):
            vc = v + dv; u = minx + 1.4
            while u < maxx - 1.2:
                if rng.random() < occ:
                    kind = wpick(CARS_PARK); a_loc = ang + (np.pi / 2) * face
                    x = u * cu - vc * su; y = u * su + vc * cu                          # back to the real coordinates
                    fp = footprint(x, y, a_loc, kind)
                    if inner.contains(fp) and free(fp, in_lot=True): add_car(kind, x, y, a_loc, fp=fp)
                u += 2.75
        v += 16.0
# -- kerbside cars, mopeds and tuk-tuks along the paved roads
for i, r in enumerate(roads):
    if r['kind'] != 'asphalt' or r['hw'] not in ('residential', 'tertiary', 'secondary', 'unclassified', 'service', 'living_street') or r['w'] < 5.0: continue
    ln = road_lines[i]; P, zz = road_z[i]
    if ln.length < 24: continue
    s_ = rng.uniform(8, 16); prob = {'residential': .30, 'service': .28, 'living_street': .3, 'unclassified': .2, 'tertiary': .14, 'secondary': .08}[r['hw']]
    sdist = np.linspace(0, ln.length, len(P))
    while s_ < ln.length - 8:
        p0 = np.array(ln.interpolate(s_).coords[0]); p1 = np.array(ln.interpolate(s_ + 1.5).coords[0]); d = p1 - p0; d = d / max(np.hypot(*d), 1e-6)
        if rng.random() < prob:
            kind = wpick(CARS_KERB); side = 1 if rng.random() < .5 else -1                # +1 = left of the direction of travel
            a = float(np.arctan2(d[1], d[0])) + (np.pi if side > 0 else 0.0)              # right-hand traffic: parked facing the way that lane flows
            inset = .7 if CAR_LEN[kind] > 2.5 else .45
            off = side * (r['w'] / 2 - inset); c = p0 + np.array([-d[1], d[0]]) * off
            fp = footprint(c[0], c[1], a, kind)
            if free(fp, own_road=i):
                zc = float(np.interp(s_, sdist, zz)) + .04; za = float(np.interp(s_ + CAR_LEN[kind] * .38, sdist, zz)); zb = float(np.interp(s_ - CAR_LEN[kind] * .38, sdist, zz))
                pitch = np.arctan2(za - zb, 2 * CAR_LEN[kind] * .38) * (1 if side < 0 else -1)
                add_car(kind, c[0], c[1], a, zc=zc, pitch=pitch, fp=fp)
        s_ += rng.uniform(7, 14) * (1 if r['hw'] != 'service' else 1.6)
# -- trotros (minibuses) waiting at the bus stops
n_stop = 0
for e in els:
    t = e.get('tags', {})
    if e['type'] != 'node' or t.get('highway') != 'bus_stop' or road_tree is None: continue
    sx, sy = proj(e)
    if abs(sx) > R - 20 or abs(sy) > R - 20: continue
    pt = Point(sx, sy); best = None
    for j in road_tree.query(pt.buffer(18)):
        r = roads[j]
        if r['kind'] != 'asphalt' or r['w'] < 5: continue
        dd = road_lines[j].distance(pt)
        if best is None or dd < best[0]: best = (dd, j)
    if best is None or rng.random() > .75: continue
    j = best[1]; ln = road_lines[j]; r = roads[j]; sp = ln.project(pt); p0 = np.array(ln.interpolate(sp).coords[0]); p1 = np.array(ln.interpolate(min(ln.length, sp + 1.5)).coords[0])
    if np.allclose(p0, p1): p1 = np.array(ln.interpolate(max(0, sp - 1.5)).coords[0]); p0, p1 = p1, p0
    d = p1 - p0; d = d / max(np.hypot(*d), 1e-6); nl = np.array([-d[1], d[0]]); side = 1 if np.dot(np.array([sx, sy]) - p0, nl) > 0 else -1
    for k in range(2 if rng.random() < .3 else 1):
        kind = wpick(TROTRO); sp2 = sp - k * 9.0
        if sp2 < 4: continue
        q0 = np.array(ln.interpolate(sp2).coords[0]); c = q0 + nl * side * (r['w'] / 2 - 1.15)
        a = float(np.arctan2(d[1], d[0])) + (np.pi if side > 0 else 0.0)
        fp = footprint(c[0], c[1], a, kind)
        if free(fp, own_road=j):
            P_, zz_ = road_z[j]; sd_ = np.linspace(0, ln.length, len(P_)); add_car(kind, c[0], c[1], a, zc=float(np.interp(sp2, sd_, zz_)) + .04, pitch=0.0, fp=fp); n_stop += 1
print(len(cars), 'cars (', n_stop, 'trotros at bus stops)')

# ------------------------------------------------------------------ palms in front of the public buildings, shrub rows along their walls, wooden power poles on the main roads
# real models (tools/blender/prep_flora.py); flora rows are [kind, x, y, z, yaw, scale], Godot coordinates
PALMS = [('palm_royal', 45), ('palm_coconut', 20), ('palm_fan', 20), ('palm_date', 15)]
BUSHES = [('bush_green_a', 30), ('bush_green_b', 25), ('bush_ixora', 25), ('bush_hibiscus', 12), ('elephant_ear', 8)]
flora = []
def off_road(x, y, m):
    pt = Point(x, y)
    return not any(roads[j]['w'] >= 1.2 and road_lines[j].distance(pt) < roads[j]['w'] / 2 + m for j in road_tree.query(pt.buffer(14))) if road_tree is not None else True
def off_building(x, y, m):
    pt = Point(x, y)
    return not (btree_cars is not None and any(buildings[j]['poly'].buffer(m).contains(pt) for j in btree_cars.query(pt.buffer(m + 1))))
def off_water(x, y):
    pt = Point(x, y); return not any(wt['poly'].contains(pt) for wt in waters)
for b in buildings:
    if b.get('informal'): continue
    ext = list(b['poly'].exterior.coords); pub = b['public']
    segs = [(np.array(ext[i]), np.array(ext[i + 1])) for i in range(len(ext) - 1)]
    segs = [(p0, p1) for p0, p1 in segs if np.hypot(*(p1 - p0)) >= 5]
    if not segs: continue
    if pub:                                                                         # palms stand in front of the public buildings
        for _ in range(rng.choice([0, 1, 2, 2, 3, 3, 4])):
            p0, p1 = segs[rng.randrange(len(segs))]; d = p1 - p0; L = np.hypot(*d); d = d / L; nrm = np.array([d[1], -d[0]])
            c = p0 + d * rng.uniform(.15, .85) * L + nrm * rng.uniform(5, 10)
            if off_road(c[0], c[1], 3.0) and off_building(c[0], c[1], 3.0) and off_water(c[0], c[1]):
                kind = wpick(PALMS); flora.append([kind, *G(c[0], c[1], float(hat(*c))), round(rng.uniform(0, 6.283), 2), round(rng.uniform(.75, 1.15), 2)])
    for p0, p1 in segs:                                                              # hedge rows of shrubs along the wall
        if rng.random() > (.4 if pub else .22): continue
        d = p1 - p0; L = np.hypot(*d); d = d / L; nrm = np.array([d[1], -d[0]]); k = wpick(BUSHES); u = 1.2
        while u < L - 1.2:
            c = p0 + d * u + nrm * 1.6
            if off_road(c[0], c[1], 1.2) and off_building(c[0], c[1], 1.0) and off_water(c[0], c[1]):
                flora.append([k if rng.random() < .8 else wpick(BUSHES), *G(c[0], c[1], float(hat(*c))), round(rng.uniform(0, 6.283), 2), round(rng.uniform(.8, 1.3), 2)])
            u += rng.uniform(1.6, 2.3)
n_bush = sum(1 for f in flora if f[0].startswith(('bush', 'elephant')))
n_pole = 0
for i, r in enumerate(roads):                                                        # poles along the main roads, one side each
    if r['hw'] not in ('secondary', 'tertiary', 'primary', 'trunk', 'residential') or r['kind'] != 'asphalt' or r['w'] < 5: continue
    ln = road_lines[i]; side = 1 if i % 2 else -1; s_ = rng.uniform(5, 25)
    while s_ < ln.length - 5:
        p0 = np.array(ln.interpolate(s_).coords[0]); p1 = np.array(ln.interpolate(s_ + 2).coords[0]); d = p1 - p0; d = d / max(np.hypot(*d), 1e-6)
        c = p0 + np.array([-d[1], d[0]]) * side * (r['w'] / 2 + 2.6)
        if rng.random() < (.7 if r['hw'] != 'residential' else .35) and off_road(c[0], c[1], 1.6) and off_building(c[0], c[1], 2.0) and off_water(c[0], c[1]):
            if rng.random() < .35: flora.append(['pole_concrete', *G(c[0], c[1], float(hat(*c))), round(float(np.arctan2(-side * d[0], side * d[1])), 3), 1.0])   # bracket towards the road
            else: flora.append(['pole_wood', *G(c[0], c[1], float(hat(*c))), round(float(np.arctan2(d[1], d[0])), 3), 1.0])
            n_pole += 1
        s_ += rng.uniform(38, 50)
print(len(flora), 'flora (', n_bush, 'shrubs,', n_pole, 'poles )')

# ------------------------------------------------------------------ street furniture (real models, tools/blender/prep_flora.py, credits in docs/FLORA_CREDITS.md):
# road lamps, bus shelters, benches, bins, dumpsters, billboards, bollards and lamps on the library forecourt, a fountain in its pool. Yaw is the angle (from east towards north) of the model's +X.
def put(kind, x, y, yaw, s=1.0, z=None):
    flora.append([kind, *G(x, y, float(hat(x, y)) if z is None else z), round(float(yaw), 3), s])
n_lamp = n_shel = n_furn = n_bill = 0
for i, r in enumerate(roads):                                                        # road lamps on the side opposite the poles, the arm reaching over the road
    if r['hw'] not in ('secondary', 'tertiary', 'primary', 'trunk', 'residential') or r['kind'] != 'asphalt' or r['w'] < 5: continue
    ln = road_lines[i]; lside = -1 if i % 2 else 1; s_ = rng.uniform(8, 30); main = r['hw'] != 'residential'
    while s_ < ln.length - 8:
        p0 = np.array(ln.interpolate(s_).coords[0]); p1 = np.array(ln.interpolate(s_ + 2).coords[0]); d = p1 - p0; d = d / max(np.hypot(*d), 1e-6); nl = np.array([-d[1], d[0]]) * lside
        c = p0 + nl * (r['w'] / 2 + 1.5)
        if rng.random() < (.8 if main else .4) and off_road(c[0], c[1], .9) and off_building(c[0], c[1], 1.5) and off_water(c[0], c[1]):
            put('lamp_road', c[0], c[1], np.arctan2(-nl[1], -nl[0])); n_lamp += 1
        s_ += rng.uniform(36, 46) if main else rng.uniform(46, 62)
for e in els:                                                                        # a shelter at every bus stop on a proper road
    t = e.get('tags', {})
    if e['type'] != 'node' or t.get('highway') != 'bus_stop' or road_tree is None: continue
    sx, sy = proj(e)
    if abs(sx) > R - 20 or abs(sy) > R - 20: continue
    pt = Point(sx, sy); best = None
    for j in road_tree.query(pt.buffer(18)):
        if roads[j]['kind'] != 'asphalt' or roads[j]['w'] < 5: continue
        dd = road_lines[j].distance(pt)
        if best is None or dd < best[0]: best = (dd, j)
    if best is None: continue
    j = best[1]; ln = road_lines[j]; r = roads[j]; sp = ln.project(pt); p0 = np.array(ln.interpolate(sp).coords[0]); p1 = np.array(ln.interpolate(min(ln.length, sp + 1.5)).coords[0])
    if np.allclose(p0, p1): p1 = np.array(ln.interpolate(max(0, sp - 1.5)).coords[0]); p0, p1 = p1, p0
    d = p1 - p0; d = d / max(np.hypot(*d), 1e-6); nl = np.array([-d[1], d[0]]); side = 1 if np.dot(np.array([sx, sy]) - p0, nl) > 0 else -1
    for off in (3.2, 4.6, 6.0):
        c = p0 + nl * side * (r['w'] / 2 + off)
        if off_building(c[0], c[1], 1.2) and off_water(c[0], c[1]) and off_road(c[0], c[1], .8):
            phi = np.arctan2(-nl[1] * side, -nl[0] * side)                           # the open side faces the road
            if e['id'] % 2: put('bus_shelter_a', c[0], c[1], phi + np.pi / 2)        # (its open side is the model's -Y)
            else: put('bus_shelter_b', c[0], c[1], phi - np.pi / 2)                  # (its open side is +Y)
            n_shel += 1; break
for b in buildings:                                                                  # benches, bins, dumpsters by the walls
    if b.get('informal'): continue
    ext = list(b['poly'].exterior.coords); pub = b['public']
    segs = [(np.array(ext[i]), np.array(ext[i + 1])) for i in range(len(ext) - 1)]
    segs = [(p0, p1) for p0, p1 in segs if np.hypot(*(p1 - p0)) >= 7]
    if not segs: continue
    def at_wall(kind, back, along, p0, p1):
        d = p1 - p0; L = np.hypot(*d); d = d / L; nrm = np.array([d[1], -d[0]]); c = p0 + d * along * L + nrm * back
        if off_road(c[0], c[1], 1.6) and off_building(c[0], c[1], 1.4) and off_water(c[0], c[1]):
            put(kind, c[0], c[1], np.arctan2(d[1], d[0]) + (np.pi if kind == 'bins' and rng.random() < .5 else 0)); return True
        return False
    if pub:
        for _ in range(rng.choice([0, 1, 1, 2, 2])):
            p0, p1 = segs[rng.randrange(len(segs))]; n_furn += at_wall('bench', rng.uniform(2.6, 4.0), rng.uniform(.25, .75), p0, p1)
        if rng.random() < .4:
            p0, p1 = segs[rng.randrange(len(segs))]; n_furn += at_wall('bins', 1.5, rng.uniform(.1, .9), p0, p1)
    elif b['poly'].area > 300 and rng.random() < .25:
        p0, p1 = segs[rng.randrange(len(segs))]; n_furn += at_wall('dumpster', 3.0, rng.uniform(.2, .8), p0, p1)
for i, r in enumerate(roads):                                                        # a few advertising boards along the big roads, readable from the carriageway
    if r['hw'] not in ('trunk', 'primary') or r['kind'] != 'asphalt' or r['w'] < 6 or n_bill >= 10: continue
    ln = road_lines[i]; s_ = rng.uniform(30, 120)
    while s_ < ln.length - 20 and n_bill < 10:
        p0 = np.array(ln.interpolate(s_).coords[0]); p1 = np.array(ln.interpolate(s_ + 2).coords[0]); d = p1 - p0; d = d / max(np.hypot(*d), 1e-6); nl = np.array([-d[1], d[0]]) * (1 if i % 2 else -1)
        c = p0 + nl * (r['w'] / 2 + 7.0)
        if abs(c[0]) < R - 60 and abs(c[1]) < R - 60 and off_road(c[0], c[1], 3.0) and off_building(c[0], c[1], 3.0) and off_water(c[0], c[1]):
            phi = np.arctan2(-nl[1], -nl[0]); put('billboard', c[0], c[1], phi + np.pi / 2 + rng.uniform(-.25, .25)); n_bill += 1; s_ += rng.uniform(220, 320)
        else: s_ += 25
bal_ = next((b for b in buildings if b.get('balme')), None)
if bal_:                                                                             # the library forecourt: a row of bollards on its edge, globe lamps behind them
    zf = bal_['pad'] - .5
    for xx in np.arange(balme.XC - 30, balme.XC + 30.1, 6.0): put('bollard', xx, 94.6, 0.0, z=zf)
    for xx in (-30, -15, 0, 15, 30): put('lamp_vintage', balme.XC + xx, 96.5, np.pi / 2, z=zf)
for fo in FOUNTAINS:                                                                 # jets along the long axis of every decorative fountain pool
    cnt = max(1, int(fo['L'] // 11)); sc_ = float(np.clip(fo['w'] / 3.2, .8, 1.6))
    for k in range(cnt):
        u = (k - (cnt - 1) / 2) * min(11.0, fo['L'] / cnt); put('fountain', fo['c'][0] + fo['ax'][0] * u, fo['c'][1] + fo['ax'][1] * u, 0.0, sc_, z=fo['z'] + .15)
print('street furniture:', n_lamp, 'lamps,', n_shel, 'bus shelters,', n_furn, 'benches/bins/dumpsters,', n_bill, 'billboards;', len(flora), 'flora in all')

# ------------------------------------------------------------------ write meshes and export one glb per chunk
def export_chunk(ch, name):
    objs = []
    for (c_, mat), mb in list(bank.items()):
        if c_ != ch or not mb.f: continue
        mesh = bpy.data.meshes.new(f'{mat}_{name}'); mesh.from_pydata([tuple(map(float, v)) for v in mb.v], [], mb.f); mesh.validate()
        if mat in ('ground', 'asphalt', 'shoulder', 'dirt', 'pave', 'mark', 'water'): mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))      # terrain and road surfaces are smooth; only buildings keep hard edges
        if mat != 'bcol': mesh.materials.append(material(mat, PAL.get(mat, (.7, .7, .7))))
        att = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); att.data.foreach_set('color', [x for c in mb.c for x in (tuple(c) + (1.0,))[:4]])
        ob = bpy.data.objects.new((f'{mat}_{name}' + ('-colonly' if mat == 'bcol' else '')), mesh); bpy.context.scene.collection.objects.link(ob); objs.append(ob)
    for (c_, gx, gy, gz) in ground_meshes:
        if c_ != ch: continue
        n = gx.shape[0]; verts = [(float(x), float(y), float(z)) for x, y, z in zip(gx.ravel(), gy.ravel(), gz.ravel())]; faces = []
        for r in range(n - 1):
            for q in range(n - 1):
                i = r * n + q; faces.append((i, i + 1, i + n + 1, i + n))
        mesh = bpy.data.meshes.new(f'ground_{name}'); mesh.from_pydata(verts, [], faces); mesh.validate(); mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
        mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons)); mesh.materials.append(material('ground', PAL['ground']))
        att = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); att.data.foreach_set('color', [1.0] * (4 * len(verts)))
        ob = bpy.data.objects.new(f'ground_{name}-col', mesh); bpy.context.scene.collection.objects.link(ob); objs.append(ob)
    if ch == 'apron':
        verts = [(float(x), float(y), float(z) - .02) for x, y, z in zip(agx.ravel(), agy.ravel(), agz.ravel())]
        mesh = bpy.data.meshes.new('ground_apron'); mesh.from_pydata(verts, [], apron_cells); mesh.validate()
        mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons)); mesh.materials.append(material('ground', PAL['ground']))
        att = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); att.data.foreach_set('color', [1.0] * (4 * len(verts)))
        ob = bpy.data.objects.new('ground_apron', mesh); bpy.context.scene.collection.objects.link(ob); objs.append(ob)
    if not objs: return None
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    path = os.path.join(args.out, f'legon_{name}.glb')
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_materials='EXPORT', export_image_format='NONE', export_normals=True)
    try: bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
    except TypeError:
        try: bpy.ops.export_scene.gltf(**kw, export_colors=True)
        except TypeError: bpy.ops.export_scene.gltf(**kw)
    for o in objs:
        m = o.data; bpy.data.objects.remove(o, do_unlink=True); bpy.data.meshes.remove(m)
    return os.path.basename(path)

try: bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
except Exception: pass
bpy.ops.wm.read_factory_settings(use_empty=True)
try: bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
except Exception: pass
MATS.clear()
chunks = []
keys = sorted({c_ for (c_, m) in bank} | {c_ for (c_, *_r) in ground_meshes}) + ['apron']
KEEP = [float(v) for v in args.keep.split(',')] if args.keep else None
def near_keep(x0, y0, x1, y1):                 # does the square touch the --keep circle?
    if not KEEP: return True
    dx = max(x0 - KEEP[0], 0, KEEP[0] - x1); dy = max(y0 - KEEP[1], 0, KEEP[1] - y1); return math.hypot(dx, dy) <= KEEP[2]
for ch in keys:
    if KEEP and (ch == 'apron' or not near_keep(ch[0] * CH, ch[1] * CH, (ch[0] + 1) * CH, (ch[1] + 1) * CH)): continue
    name = 'apron' if ch == 'apron' else f"{'n' if ch[0] < 0 else 'p'}{abs(ch[0])}_{'n' if ch[1] < 0 else 'p'}{abs(ch[1])}"
    f = export_chunk(ch, name)
    if f: chunks.append(f); print('exported', f, os.path.getsize(os.path.join(args.out, f)) // 1024, 'KB')

# ------------------------------------------------------------------ world.json (Godot coordinates: x east, y up, z south)
def G(x, y, z): return [round(float(x), 2), round(float(z), 2), round(float(-y), 2)]
def find(name):
    for b in buildings:
        if name.lower() in b['name'].lower(): return b
bal = find('The Balme Library') or find('Balme Library')
views = []
if bal and bal.get('balme'):
    X_, F_ = balme.XC, balme.FRONT; pd_ = bal['pad']
    views += [dict(name='library_front', pos=G(X_ + 6, F_ - 42, hat(X_ + 6, F_ - 42) + 1.7), look=G(X_, F_, pd_ + 10)),
              dict(name='library_aerial', pos=G(X_ + 70, F_ - 120, hat(X_ + 70, F_ - 120) + 60), look=G(X_, 150, pd_ + 4)),
              dict(name='library_corner', pos=G(X_ - 36, F_ - 21, hat(X_ - 36, F_ - 21) + 1.7), look=G(X_ + 4, F_ + 2, pd_ + 8)),
              dict(name='library_wing', pos=G(-694.0, 104.0, hat(-694.0, 104.0) + 1.7), look=G(-694.0, 146.1, pd_ + 3.5)),
              dict(name='library_tower', pos=G(X_ + 10, F_ - 38, hat(X_ + 10, F_ - 38) + 1.7), look=G(X_, 125, pd_ + 19))]
elif bal:
    c = bal['poly'].centroid; dirv = np.array([-c.x, -c.y]); dirv = dirv / max(np.hypot(*dirv), 1)
    step = 20.0
    while step < 160 and bal['poly'].distance(Point(c.x + dirv[0] * step, c.y + dirv[1] * step)) < 24: step += 4
    cam = np.array([c.x + dirv[0] * step, c.y + dirv[1] * step])
    near = bal['poly'].exterior.interpolate(bal['poly'].exterior.project(Point(*cam))); tgt = np.array([near.x, near.y])
    views += [dict(name='library_front', pos=G(cam[0], cam[1], hat(*cam) + 1.7), look=G(tgt[0], tgt[1], bal['top'] - 2.5)),
              dict(name='library_aerial', pos=G(cam[0] + dirv[0] * 90, cam[1] + dirv[1] * 90, hat(*cam) + 85), look=G(c.x, c.y, bal['top']))]
def _from(f, ang, dist, up, name, tz=1.0):                                           # a picture of one flora instance, from `dist` m away in direction `ang` (east towards north)
    x, y = f[1], -f[3]; cx, cy = x + dist * math.cos(ang), y + dist * math.sin(ang)
    views.append(dict(name=name, pos=G(cx, cy, hat(cx, cy) + up), look=G(x, y, hat(x, y) + tz)))
for _kind, _nm, _fr in (('bus_shelter_a', 'prop_shelter_a', -.5), ('bus_shelter_b', 'prop_shelter_b', .5), ('lamp_road', 'prop_lamp', 0), ('bins', 'prop_bins', 0), ('bench', 'prop_bench', 0), ('billboard', 'prop_billboard', 0), ('pole_concrete', 'prop_pole', 0)):
    _l = [f for f in flora if f[0] == _kind and (not KEEP or math.hypot(f[1] - KEEP[0], -f[3] - KEEP[1]) <= KEEP[2])]
    if not _l: continue
    f = _l[0]; a = f[4]
    if _kind == 'bus_shelter_a': _from(f, a - math.pi / 2 + .5, 10, 1.7, _nm, 1.2)
    elif _kind == 'bus_shelter_b': _from(f, a + math.pi / 2 - .5, 10, 1.7, _nm, 1.2)
    elif _kind == 'billboard': _from(f, a - math.pi / 2 - .3, 14, 1.7, _nm, 1.5)
    elif _kind in ('lamp_road', 'pole_concrete'): _from(f, a + math.pi / 2 + .4, 16, 1.7, _nm, 5.0)
    else: _from(f, a + math.pi / 2 + .5, 6, 1.6, _nm, .5)
if bal and bal.get('balme'):
    views += [dict(name='library_plaza', pos=G(balme.XC + 22, 70, hat(balme.XC + 22, 70) + 1.7), look=G(balme.XC - 4, 96, bal['pad'] + 1.2)),
              dict(name='library_fountain', pos=G(balme.XC + 14, 6, hat(balme.XC + 14, 6) + 1.7), look=G(balme.XC, 52, hat(balme.XC, 52) + 2.0))]
# a few street-level views along the longest paved roads near the Main Entrance
cand = sorted([(i, r) for i, r in enumerate(roads) if r['kind'] == 'asphalt' and r['w'] >= 6 and LineString(r['pts']).length > 160 and LineString(r['pts']).distance(Point(0, 0)) < 260],
              key=lambda t: -LineString(t[1]['pts']).length)
for k, (i, r) in enumerate(cand[:3]):
    ln = LineString(r['pts']); s0 = min(30.0, ln.length * .2); p0 = np.array(ln.interpolate(s0).coords[0]); p1 = np.array(ln.interpolate(s0 + 3).coords[0]); p2 = np.array(ln.interpolate(min(ln.length, s0 + 70)).coords[0])
    dv = (p1 - p0) / max(np.hypot(*(p1 - p0)), 1e-6); right = np.array([dv[1], -dv[0]]); cp = p0 + right * (r['w'] / 4)
    views.append(dict(name=f'road_{k}', pos=G(cp[0], cp[1], hat(*cp) + 1.7), look=G(p2[0], p2[1], hat(*p2) + 2.2)))
# cars: one view on the densest cluster of parked cars, one on a trotro at a bus stop
if cars:
    cells = {}
    for c in cars:
        cx, cy = c[1], -c[3]
        if np.hypot(cx, cy) < 380: cells.setdefault((int(cx // 30), int(cy // 30)), []).append(c)
    if cells:
        best = max(cells.values(), key=len); mx_ = float(np.mean([c[1] for c in best])); my_ = float(-np.mean([c[3] for c in best]))
        dv_ = np.array([-mx_, -my_]); dv_ = dv_ / max(np.hypot(*dv_), 1)
        cp_ = np.array([mx_, my_]) + dv_ * 17
        views.append(dict(name='cars_lot', pos=G(cp_[0], cp_[1], hat(*cp_) + 1.75), look=G(mx_, my_, hat(mx_, my_) + .8)))
    tr = [c for c in cars if c[0] in ('angkot', 'van_t1', 'alphard')]
    if tr:
        c = min(tr, key=lambda q: np.hypot(q[1], q[3])); tx, ty = c[1], -c[3]; a_ = c[4]
        cp_ = np.array([tx - np.cos(a_) * 10 + np.sin(a_) * 3.5, ty - np.sin(a_) * 10 - np.cos(a_) * 3.5])
        views.append(dict(name='trotro', pos=G(cp_[0], cp_[1], hat(*cp_) + 1.7), look=G(tx, ty, hat(tx, ty) + 1.0)))
# palms and shrubs: one view on the nearest palm, with the shrub rows round it
pl = [f for f in flora if f[0].startswith('palm')]
if pl:
    f = min(pl, key=lambda q: np.hypot(q[1], q[3]) + (0 if q[0] == 'palm_royal' else 40)); px_, py_ = f[1], -f[3]
    dv_ = np.array([-px_, -py_]); dv_ = dv_ / max(np.hypot(*dv_), 1); cp_ = np.array([px_, py_]) + dv_ * 17
    views.append(dict(name='palms', pos=G(cp_[0], cp_[1], hat(*cp_) + 1.7), look=G(px_, py_, hat(px_, py_) + 6.0)))
# the entrance view looks along the clearest line from the gate (a building a few metres ahead made a picture of a bare wall)
from shapely.ops import unary_union
_bu = unary_union([b['poly'] for b in buildings]); _ep = (0.0, -14.0); _best = (-1e9, 0.0)
for _a in range(0, 360, 10):
    _d = (math.sin(math.radians(_a)), math.cos(math.radians(_a)))
    _x = _bu.intersection(LineString([_ep, (_ep[0] + 90 * _d[0], _ep[1] + 90 * _d[1])]))
    _free = 90.0 if _x.is_empty else Point(_ep).distance(_x)
    _sc = _free - .15 * min(_a, 360 - _a)                    # prefer north, into the campus
    if _sc > _best[0]: _best = (_sc, float(_a))
_ed = (math.sin(math.radians(_best[1])), math.cos(math.radians(_best[1])))
views += [dict(name='entrance', pos=G(_ep[0], _ep[1], hat(*_ep) + 1.7), look=G(_ep[0] + 40 * _ed[0], _ep[1] + 40 * _ed[1], hat(_ep[0] + 40 * _ed[0], _ep[1] + 40 * _ed[1]) + 3.5)), dict(name='campus_aerial', pos=G(-250, -250, 160), look=G(0, 60, 0))]
# walkable lines for people (Godot coordinates, ground height + 6 cm), from the roads and footways near the middle of the map
paths = []
for i, r in enumerate(roads):
    if r['hw'] in ('trunk', 'trunk_link', 'primary_link') or r['w'] < 1.2: continue
    P, z = road_z[i]
    if len(P) < 4 or LineString(r['pts']).length < 25 or LineString(r['pts']).distance(Point(0, 0)) > 380: continue
    paths.append(dict(w=r['w'], hw=r['hw'], pts=[G(x, y, zz + .06) for (x, y), zz in zip(P, z)]))
if KEEP:                                       # test pictures of one place: only the props near it (Godot rows are x, up, -north)
    _n = lambda r, i=1: math.hypot(r[i] - KEEP[0], -r[i + 2] - KEEP[1]) <= KEEP[2] + 150
    trees = [t for t in trees if math.hypot(t['x'] - KEEP[0], t['y'] - KEEP[1]) <= KEEP[2] + 150]; ftrees = []; cars = [c_ for c_ in cars if _n(c_)]; flora = [f_ for f_ in flora if _n(f_)]
world = dict(origin=dict(lat=LAT0, lon=LON0), radius=R, chunk=CH, chunks=chunks, splat=dict(size=2 * R, px=SZ), trees=[[t['kind'], *G(t['x'], t['y'], t['z']), t['yaw'], t['s']] for t in trees], ftrees=ftrees, views=views, paths=paths, cars=cars, flora=flora,
             library=(G(bal['poly'].centroid.x, bal['poly'].centroid.y, hat(bal['poly'].centroid.x, bal['poly'].centroid.y)) if bal else None), attribution='Buildings, roads, land use: (c) OpenStreetMap contributors, ODbL. Terrain: SRTM via Mapzen/Tilezen.')
json.dump(world, open(os.path.join(args.out, 'world.json'), 'w'))
print('done', len(chunks), 'chunks')
