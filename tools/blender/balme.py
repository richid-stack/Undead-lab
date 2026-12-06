"""
The Balme Library, University of Ghana: roofs, raised central hall, clock tower, entrance porch, steps and forecourt.

The walls come from the generic building code in build_world.py (real OpenStreetMap outline: a double quadrangle, central block with two courtyards and a
wing either side, 160 m wide, two storeys, white-washed); this file replaces the single giant roof that code would make with what the reference photos show:
 * a red clay-tile hip roof on every arm of the plan, crossing where the arms cross (the "spine" at the back runs the whole width)
 * a raised central hall at the front with its own hip roof and, standing on it, the square clock tower with a louvred belfry and a red pyramid cap
 * a deep entrance porch with a tall arched opening and a flight of steps down to the paved forecourt, a statue on a plinth in the middle of the forecourt
All coordinates are the world's (x east, y north, z up, metres). The plan below is read from the OSM relation (check_date 2026-11-27); if the map changes
and the building is no longer where it was, `applies()` says so and the generic roof is used instead.
"""
import math
import numpy as np

XC = -654.4                       # axis of symmetry of the central block
FRONT = 116.7                     # y of the front of the two front pavilions (south)
HALL_FACE = 121.1                 # y of the front wall of the central hall, behind the porch
# roof rectangles (x0, y0, x1, y1); ridge runs along the long side. Equal-width arms cross in proper valleys.
ARMS = [(-718.8, 120.9, -704.6, 186.3), (-683.6, FRONT, -668.9, 186.3), (-640.1, FRONT, -625.2, 186.3), (-602.6, 120.9, -588.6, 186.3)]
SPINE = (-734.0, 146.1, -573.8, 160.7)
LINKS = [(-668.9, HALL_FACE, -640.1, 129.8), (-668.9, 176.3, -640.1, 186.3), (-704.6, 176.3, -683.6, 184.3), (-625.2, 176.3, -602.6, 184.3)]
PITCH = math.tan(27 * math.pi / 180)
OV = .9                           # eave overhang


def applies(poly):
    c = poly.centroid
    return abs(c.x + 654) < 12 and abs(c.y - 150) < 12 and 5500 < poly.area < 9500


def _hip(K, rect, zt, tint, ov=OV, pitch=PITCH, variant=1.0):
    """clay-tile hip roof over rect with the wall tops at zt, eaves overhanging by ov; returns the ridge height"""
    x0, y0, x1, y1 = rect; X0, Y0, X1, Y1 = x0 - ov, y0 - ov, x1 + ov, y1 + ov
    ze = zt - pitch * ov; w, l = X1 - X0, Y1 - Y0
    mt, mc = K('roof_tile'), K('concrete')
    A, B, C, D = (X0, Y0, ze), (X1, Y0, ze), (X1, Y1, ze), (X0, Y1, ze)
    if w >= l:
        h = l / 2 * pitch; ym = (Y0 + Y1) / 2; r0 = (X0 + l / 2, ym, ze + h); r1 = (X1 - l / 2, ym, ze + h)
        mt.quad(A, B, r1, r0, tint, (0, 0, 1), alpha=(variant,) * 4); mt.quad(D, C, r1, r0, tint, (0, 0, 1), alpha=(variant,) * 4)
        mt.tri(A, D, r0, tint, (0, 0, 1), alpha=variant); mt.tri(B, C, r1, tint, (0, 0, 1), alpha=variant)
    else:
        h = w / 2 * pitch; xm = (X0 + X1) / 2; r0 = (xm, Y0 + w / 2, ze + h); r1 = (xm, Y1 - w / 2, ze + h)
        mt.quad(A, D, r1, r0, tint, (0, 0, 1), alpha=(variant,) * 4); mt.quad(B, C, r1, r0, tint, (0, 0, 1), alpha=(variant,) * 4)
        mt.tri(A, B, r0, tint, (0, 0, 1), alpha=variant); mt.tri(D, C, r1, tint, (0, 0, 1), alpha=variant)
    col = (.94, .93, .9)                                              # fascia board round the eave, soffit underneath
    for (p, q, n) in ((A, B, (0, -1, 0)), (B, C, (1, 0, 0)), (C, D, (0, 1, 0)), (D, A, (-1, 0, 0))):
        mc.quad(p, q, (q[0], q[1], ze - .26), (p[0], p[1], ze - .26), col, n)
    mc.quad((X0, Y0, ze - .24), (X1, Y0, ze - .24), (X1, Y1, ze - .24), (X0, Y1, ze - .24), (.86, .85, .82), (0, 0, -1))
    return ze + (min(w, l) / 2) * pitch


def _vq(mb, p, q, z0, z1, col, n, alpha=None):
    """a vertical quad from (p, z0) along to (q, z1)"""
    mb.quad((p[0], p[1], z0), (q[0], q[1], z0), (q[0], q[1], z1), (p[0], p[1], z1), col, n, alpha=alpha)


def _disc(mb, c, ax, z, r, n, col, off=0.0, seg=28):
    """a flat vertical disc of radius r at (c, z), facing the unit vector n (horizontal), pushed out by off"""
    ux, uy = -n[1], n[0]
    ctr = (c[0] + n[0] * off, c[1] + n[1] * off, z)
    pts = [(ctr[0] + ux * r * math.cos(2 * math.pi * i / seg), ctr[1] + uy * r * math.cos(2 * math.pi * i / seg), z + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    for i in range(seg): mb.tri(ctr, pts[i], pts[(i + 1) % seg], col, (n[0], n[1], 0))


def _arch_face(K, x_c, y, zf, ztop, half_w, spring, a, depth, col, alpha0):
    """the front face (normal -y) of a porch: plaster with a round-headed opening, reveals, and a dark door leaf set back by `depth`"""
    mw, md, mc = K('plaster'), K('door'), K('concrete')
    L, R_ = x_c - half_w, x_c + half_w; zs = zf + spring; n = (0, -1, 0)
    al = lambda z: z - zf + alpha0
    mw.quad((L, y, zf), (x_c - a, y, zf), (x_c - a, y, ztop), (L, y, ztop), col, n, alpha=(al(zf), al(zf), al(ztop), al(ztop)))
    mw.quad((x_c + a, y, zf), (R_, y, zf), (R_, y, ztop), (x_c + a, y, ztop), col, n, alpha=(al(zf), al(zf), al(ztop), al(ztop)))
    seg = 16
    pts = [(x_c + a * math.cos(math.pi - math.pi * i / seg), zs + a * math.sin(math.pi * i / seg)) for i in range(seg + 1)]      # left to right over the top
    for i in range(seg):
        (xa, za), (xb, zb) = pts[i], pts[i + 1]
        mw.quad((xa, y, za), (xb, y, zb), (xb, y, ztop), (xa, y, ztop), col, n, alpha=(al(za), al(zb), al(ztop), al(ztop)))
        mc.quad((xa, y, za), (xb, y, zb), (xb, y + depth, zb), (xa, y + depth, za), (.9, .89, .86), (x_c - (xa + xb) / 2, 0, zs - (za + zb) / 2))   # soffit of the arch, facing the middle of the opening
        md.tri((x_c, y + depth, zs), (xa, y + depth, za), (xb, y + depth, zb), None, n)
    for sx, nx in ((x_c - a, 1), (x_c + a, -1)):                      # reveals: the two jambs below the spring line
        mc.quad((sx, y, zf), (sx, y + depth, zf), (sx, y + depth, zs), (sx, y, zs), (.9, .89, .86), (nx, 0, 0))
    md.quad((x_c - a, y + depth, zf), (x_c + a, y + depth, zf), (x_c + a, y + depth, zs), (x_c - a, y + depth, zs), None, n)


def build(K, b, pad, top, rr):
    """all the Balme Library extras. `top` is the wall-top height of the two storeys; returns the height of the tallest point"""
    tint = (1.0, 1.0, 1.0)
    for r in ARMS + [SPINE] + LINKS: _hip(K, r, top, tint)
    mw, mc, mf, md, mg = K('plaster'), K('concrete'), K('frame'), K('door'), K('glass')
    white = (.98, .97, .94); trim = (.93, .92, .88); brown = (.28, .16, .1)

    # ---- raised central hall: 24 x 7 m, one more storey of tall louvred windows, hip roof of its own
    hx0, hx1, hy0, hy1 = XC - 12, XC + 12, HALL_FACE + .6, 129.2
    hz1 = top + 3.4
    for (p, q, n) in (((hx0, hy0), (hx1, hy0), (0, -1)), ((hx1, hy0), (hx1, hy1), (1, 0)), ((hx1, hy1), (hx0, hy1), (0, 1)), ((hx0, hy1), (hx0, hy0), (-1, 0))):
        _vq(mw, p, q, top - .3, hz1, white, (n[0], n[1], 0), alpha=(top - pad, top - pad, hz1 - pad, hz1 - pad))
    n_w = 7                                                           # a row of tall louvred openings in the front and back faces
    for yy, nn in ((hy0, -1), (hy1, 1)):
        for k in range(n_w):
            xm = hx0 + (k + .5) * (hx1 - hx0) / n_w
            wd, z0, z1 = .85, top + .6, top + 2.8
            for dz in (0,):
                md.quad((xm - wd / 2, yy + .02 * nn, z0), (xm + wd / 2, yy + .02 * nn, z0), (xm + wd / 2, yy + .02 * nn, z1), (xm - wd / 2, yy + .02 * nn, z1), None, (0, nn, 0))
            mc.quad((xm - wd / 2 - .1, yy + .03 * nn, z1), (xm + wd / 2 + .1, yy + .03 * nn, z1), (xm + wd / 2 + .1, yy + .03 * nn, z1 + .12), (xm - wd / 2 - .1, yy + .03 * nn, z1 + .12), trim, (0, nn, 0))
    # string course between the storeys
    mc.box((hx0 - .1, hy0 - .12, top - .05), (1, 0, 0), (0, 1, 0), (0, 0, 1), hx1 - hx0 + .2, .12, .22, trim)
    ridge_h = _hip(K, (hx0, hy0, hx1, hy1), hz1, tint, ov=.8, pitch=PITCH * 1.05)

    # ---- the tower: square shaft standing on the hall roof
    tx, ty, tw = XC, (hy0 + hy1) / 2, 2.6                             # half-width 2.6: a 5.2 m square shaft
    z_base = hz1 - .5; z_belfry = pad + 22.6; z_cap = pad + 27.0
    for (p, q, n) in (((tx - tw, ty - tw), (tx + tw, ty - tw), (0, -1)), ((tx + tw, ty - tw), (tx + tw, ty + tw), (1, 0)), ((tx + tw, ty + tw), (tx - tw, ty + tw), (0, 1)), ((tx - tw, ty + tw), (tx - tw, ty - tw), (-1, 0))):
        _vq(mw, p, q, z_base, z_cap, white, (n[0], n[1], 0), alpha=(z_base - pad, z_base - pad, z_cap - pad, z_cap - pad))
        mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2; ux, uy = (q[0] - p[0]) / (2 * tw), (q[1] - p[1]) / (2 * tw)
        # clock: white face, dark rim, two hands
        zc = pad + 18.6
        _disc(mf, (mx, my), None, zc, 1.5, n, (.12, .12, .13), .03)
        _disc(mc, (mx, my), None, zc, 1.34, n, (.97, .96, .92), .06)
        for ang, ln, wd in ((95, 1.15, .09), (-20, .85, .11)):
            a = ang * math.pi / 180; ex, ez = math.cos(a) * ln, math.sin(a) * ln
            c0 = (mx + n[0] * .09, my + n[1] * .09, zc); c1 = (c0[0] + ux * ex, c0[1] + uy * ex, zc + ez)
            mf.quad((c0[0] - ux * wd, c0[1] - uy * wd, c0[2]), (c0[0] + ux * wd, c0[1] + uy * wd, c0[2]), (c1[0] + ux * wd, c1[1] + uy * wd, c1[2]), (c1[0] - ux * wd, c1[1] - uy * wd, c1[2]), None, (n[0], n[1], 0))
        # belfry: a tall round-headed louvred opening in every face
        zs = z_belfry + 1.0; a_ = .8
        for i in range(12):
            t0, t1 = math.pi - math.pi * i / 12, math.pi - math.pi * (i + 1) / 12
            md.tri((mx + ux * 0, my + uy * 0, zs), (mx + ux * a_ * math.cos(t0) + n[0] * .04, my + uy * a_ * math.cos(t0) + n[1] * .04, zs + a_ * math.sin(t0)),
                   (mx + ux * a_ * math.cos(t1) + n[0] * .04, my + uy * a_ * math.cos(t1) + n[1] * .04, zs + a_ * math.sin(t1)), None, (n[0], n[1], 0))
        md.quad((mx - ux * a_ + n[0] * .04, my - uy * a_ + n[1] * .04, z_belfry - .2), (mx + ux * a_ + n[0] * .04, my + uy * a_ + n[1] * .04, z_belfry - .2),
                (mx + ux * a_ + n[0] * .04, my + uy * a_ + n[1] * .04, zs), (mx - ux * a_ + n[0] * .04, my - uy * a_ + n[1] * .04, zs), None, (n[0], n[1], 0))
    for zb_, hh in ((z_base + 1.2, .22), (z_belfry - .6, .26)):         # string courses round the shaft
        mc.box((tx - tw - .12, ty - tw - .12, zb_), (1, 0, 0), (0, 1, 0), (0, 0, 1), 2 * tw + .24, 2 * tw + .24, hh, trim)
    mc.box((tx - tw - .35, ty - tw - .35, z_cap - .25), (1, 0, 0), (0, 1, 0), (0, 0, 1), 2 * tw + .7, 2 * tw + .7, .3, trim)       # cornice under the cap
    cap_top = _pyr(K, tx, ty, tw + .45, z_cap + .05, 6.2, tint)
    mf.box((tx - .06, ty - .06, cap_top), (1, 0, 0), (0, 1, 0), (0, 0, 1), .12, .12, 1.6, None)       # finial / lightning rod

    # ---- entrance porch: 9 x 4.4 m in front of the hall, round-headed opening, own hip roof, steps down to the forecourt
    px0, px1 = XC - 4.5, XC + 4.5; py1 = HALL_FACE; ph = top - .6
    for (p, q, n) in (((px1, FRONT), (px1, py1), (1, 0)), ((px0, py1), (px0, FRONT), (-1, 0))):
        _vq(mw, p, q, pad - .5, ph, white, (n[0], n[1], 0), alpha=(-.5, -.5, ph - pad, ph - pad))
    _arch_face(K, XC, FRONT, pad - .3, ph, 4.5, 2.9, 1.9, .9, white, 0.0)
    mw.quad((px0, FRONT, ph), (px1, FRONT, ph), (px1, py1, ph), (px0, py1, ph), white, (0, 0, 1))        # flat top under the hip roof
    _hip(K, (px0, FRONT, px1, py1), ph, tint, ov=.7, pitch=PITCH * .9)
    zt0 = pad - .5
    for k in range(4):                                                  # four steps, full width of the porch plus a little
        d = 4 - k
        mc.box((px0 - .4, FRONT - .42 * d - .2, zt0), (1, 0, 0), (0, 1, 0), (0, 0, 1), (px1 - px0) + .8, .42 * d + .2, .15 * (k + 1) + .02, (.82, .8, .76))
    # ---- statue: a bronze-grey figure with a raised arm on a plinth, centred on the axis in the forecourt
    sy = FRONT - 11.5
    mc.box((XC - 1.7, sy - 1.7, zt0), (1, 0, 0), (0, 1, 0), (0, 0, 1), 3.4, 3.4, .45, (.8, .78, .74))
    mc.box((XC - 1.15, sy - 1.15, zt0 + .45), (1, 0, 0), (0, 1, 0), (0, 0, 1), 2.3, 2.3, 2.6, (.78, .76, .72))
    mc.box((XC - 1.35, sy - 1.35, zt0 + 3.05), (1, 0, 0), (0, 1, 0), (0, 0, 1), 2.7, 2.7, .25, (.82, .8, .76))
    _figure(K, XC, sy, zt0 + 3.3)
    for (a0, a1, yw) in ARCADES: _arcade(K, a0, a1, yw, pad)
    return tx, ty, cap_top + 1.6



# south-facing wall segments (x0, x1, y of the wall) that get a ground-floor arcade with a balcony gallery above it, like the wings in the reference photos
ARCADES = [(-704.6, -683.6, 146.1), (-625.2, -602.6, 146.1), (-734.0, -718.8, 146.1), (-588.6, -573.8, 146.1), (-718.8, -704.6, 120.9), (-602.6, -588.6, 120.9)]


def _arcade(K, x0, x1, yw, pad):
    """white round arches on square piers along a south-facing wall, a concrete balcony slab on top with a brown timber balustrade"""
    mw, mc, md = K('plaster'), K('concrete'), K('door')
    white = (.98, .97, .94); trim = (.93, .92, .88)
    dep = 2.7; yf = yw - dep; zf = pad - .45; zs = pad + 2.45; zb = pad + 3.05            # floor (below pad), arch springing, underside of the beam
    n = max(2, int(round((x1 - x0) / 3.6))); bay = (x1 - x0) / n; pw = .55
    al = lambda z: z - pad + .45
    for i in range(n + 1):                                                                # square piers (the end ones sit at the corners)
        px = x0 + i * bay; xa = min(max(px - pw / 2, x0), x1 - pw); 
        mw.box((xa, yf, zf), (1, 0, 0), (0, 1, 0), (0, 0, 1), pw, pw, zs - zf, white, False)
    seg = 12
    for i in range(n):
        xl, xr = x0 + i * bay + pw / 2, x0 + (i + 1) * bay - pw / 2; xc = (xl + xr) / 2; r = (xr - xl) / 2
        if i == 0: xl = x0 + pw
        if i == n - 1: xr = x1 - pw
        xc = (xl + xr) / 2; r = (xr - xl) / 2
        zsp = zs - max(0.0, r - (zb - zs) + .15)                                          # lower the springing a little on very wide bays so the arch fits under the beam
        pts = [(xc - r * math.cos(math.pi * k / seg), zsp + r * math.sin(math.pi * k / seg)) for k in range(seg + 1)]
        for k in range(seg):
            (xa, za), (xb, zb_) = pts[k], pts[k + 1]
            mw.quad((xa, yf, za), (xb, yf, zb_), (xb, yf, zb), (xa, yf, zb), white, (0, -1, 0), alpha=(al(za), al(zb_), al(zb), al(zb)))      # spandrel, front face
            mw.quad((xa, yf, za), (xb, yf, zb_), (xb, yw, zb_), (xa, yw, za), white, (xc - (xa + xb) / 2, 0, zsp + r * .3 - (za + zb_) / 2))   # intrados of the arch, facing the opening
            mw.quad((xa, yf, zb), (xb, yf, zb), (xb, yw, zb), (xa, yw, zb), white, (0, 0, -1))                                                   # veranda ceiling
    mc.box((x0 - .15, yf - .15, zb), (1, 0, 0), (0, 1, 0), (0, 0, 1), x1 - x0 + .3, dep + .15, .38, trim)                                       # balcony slab and fascia
    # balustrade: posts every 1.4 m and two rails, dark timber
    zt = zb + .38; m = max(2, int(round((x1 - x0) / 1.4)))
    for i in range(m + 1):
        px = x0 + i * (x1 - x0) / m
        md.box((px - .045, yf - .1, zt), (1, 0, 0), (0, 1, 0), (0, 0, 1), .09, .09, 1.0, None, False)
    for zr_ in (zt + .45, zt + .95):
        md.box((x0 - .1, yf - .12, zr_), (1, 0, 0), (0, 1, 0), (0, 0, 1), x1 - x0 + .2, .08, .06, None)
    for sx in (x0 - .15, x1 + .15 - .06):                                                  # the two returns of the balcony at its ends
        md.box((sx, yf - .1, zt + .45), (1, 0, 0), (0, 1, 0), (0, 0, 1), .06, dep, .06, None)


def _pyr(K, cx, cy, hw, z0, h, tint):
    """square pyramid of clay tile (the tower cap); returns the apex height"""
    mt = K('roof_tile'); A, B, C, D = (cx - hw, cy - hw, z0), (cx + hw, cy - hw, z0), (cx + hw, cy + hw, z0), (cx - hw, cy + hw, z0); T = (cx, cy, z0 + h)
    for p, q in ((A, B), (B, C), (C, D), (D, A)): mt.tri(p, q, T, tint, (0, 0, 1), alpha=1.0)
    return z0 + h


def _figure(K, x, y, z):
    """a simple standing figure about 3.2 m high with one arm raised: built from tapered prisms, in stone grey"""
    mc = K('concrete'); col = (.62, .6, .57)
    def prism(cx, cy, z0, z1, r0, r1, n=10, sx=1.0, sy=1.0):
        pts0 = [(cx + sx * r0 * math.cos(2 * math.pi * i / n), cy + sy * r0 * math.sin(2 * math.pi * i / n)) for i in range(n)]
        pts1 = [(cx + sx * r1 * math.cos(2 * math.pi * i / n), cy + sy * r1 * math.sin(2 * math.pi * i / n)) for i in range(n)]
        for i in range(n):
            j = (i + 1) % n; mc.quad((*pts0[i], z0), (*pts0[j], z0), (*pts1[j], z1), (*pts1[i], z1), col, (pts0[i][0] + pts0[j][0] - 2 * cx, pts0[i][1] + pts0[j][1] - 2 * cy, 0))
        mc.poly(pts1, z1, True, col)
    prism(x - .16, y, z, z + 1.35, .2, .17, sx=1, sy=1.1); prism(x + .16, y, z, z + 1.35, .2, .17, sx=1, sy=1.1)          # legs
    prism(x, y, z + 1.3, z + 2.3, .42, .36, sx=1.25, sy=.8)                                                                # robe / torso
    prism(x, y, z + 2.28, z + 2.5, .15, .12)                                                                               # neck
    prism(x, y, z + 2.48, z + 2.84, .17, .14)                                                                              # head
    # raised right arm, tilted up and out (three segments), left arm down
    ax, az = x + .46, z + 2.15
    for k in range(3):
        prism(ax + .14 * k, y, az + .38 * k, az + .38 * (k + 1), .09, .08, n=8)
    prism(x - .5, y, z + 1.3, z + 2.15, .09, .08, n=8)
