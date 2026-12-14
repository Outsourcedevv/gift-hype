# Builds Rooftop Runner's police officer in Blender and exports it as public/kq/models/cop.glb.
#   blender -b --python tools/blender/build_people.py -- public/kq/models
# Everything is modelled in the game's own space (Y up, the officer facing +Z, his left on +X, metres,
# feet on y = 0) and turned into Blender's Z-up just before export, so the glTF comes out the same way.
# Parts are melted into smooth skins (voxel remesh + smoothing), then thinned to a game-sized budget.
# Each vertex is weighted to the game's joints (hipL/R, kneeL/R, spine, head, shL/R, elL/R, wrL/R),
# in the rest pose the game builds: arms hanging down, opened ARM_A out from the body.
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, 'build_bubblewrap.py'), encoding='utf-8').read()
helpers = src.split('# ---------------------------------------------------------------- materials (shared names)')[0]
skin = src.split('# ---------------------------------------------------------------- skin: smooth limbs from a stick skeleton')[1].split('# ----------------------------------------------------------------')[0]
exec(helpers.replace("OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'public/models'", "OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'public/kq/models'"))
exec(skin)

ARM_A = 0.1                                   # the arms hang this far out from the body (radians)
J = {                                         # the game's joints, world positions in the rest pose
    'spine': (0, 0.95, 0), 'head': (0, 1.59, 0),
    'hipL': (-0.1, 0.95, 0), 'kneeL': (-0.1, 0.48, 0), 'hipR': (0.1, 0.95, 0), 'kneeR': (0.1, 0.48, 0),
}
for s, n in ((-1, 'L'), (1, 'R')):
    d = Vector((s * math.sin(ARM_A), -math.cos(ARM_A), 0))
    S = Vector((s * 0.235, 1.5, 0))
    J['sh' + n] = tuple(S); J['el' + n] = tuple(S + d * 0.29); J['wr' + n] = tuple(S + d * 0.542)
PARENT = {'head': 'spine', 'shL': 'spine', 'shR': 'spine', 'elL': 'shL', 'elR': 'shR', 'wrL': 'elL', 'wrR': 'elR', 'kneeL': 'hipL', 'kneeR': 'hipR'}

V = Vector
ROLE = {}                                     # object name -> how its vertices are weighted


def tube(name, pts, radii, m, subdiv=2, target=360):
    """A smooth tapering limb through pts (a chain), thinned to about target triangles."""
    o = skinned(name, pts, [(i, i + 1) for i in range(len(pts) - 1)], radii, m, subdiv=subdiv)
    return thin(o, target) if target else o


def tag(o, role):
    ROLE[o.name] = role
    return o


def ell(name, c, r, m, segs=22, rings=12, rot=None):
    """An ellipsoid: centre c, radii r = (x, y, z)."""
    o = sphere(name, 1.0, (0, 0, 0), m, segs=segs, rings=rings, scale=r)
    if rot:
        o.data.transform(Euler(rot).to_matrix().to_4x4())
    o.data.transform(Matrix.Translation(V(c)))
    return o


def rbox(name, size, c, m, bevel=0.006, segs=3, rot=None):
    """A box with rounded edges, built at the origin, turned by rot, then moved to c."""
    o = box(name, size, (0, 0, 0), m, bevel=bevel, segs=segs)
    apply_mods(o)
    if rot:
        o.data.transform(Euler(rot).to_matrix().to_4x4())
    o.data.transform(Matrix.Translation(V(c)))
    finish(o, None, angle=35)
    return o


def ycyl(name, r, h, c, m, verts=32, r2=None, sx=1.0, sz=1.0):
    """A cylinder standing up the Y axis (scaled sx across, sz front to back)."""
    o = cyl(name, r, h, (0, 0, 0), m, verts=verts, r2=r2)
    o.data.transform(Matrix.Rotation(-math.pi / 2, 4, 'X'))
    o.data.transform(Matrix.Diagonal((sx, 1, sz, 1)))
    o.data.transform(Matrix.Translation(V(c)))
    return o


def lathe(name, prof, m, c=(0, 0, 0), sx=1.0, sz=1.0, steps=48):
    """profile = [(y, radius)] turned round the Y axis, then scaled sx across and sz front to back."""
    o = revolve(name, prof, m, 'Z', (0, 0, 0), steps=steps)     # Z here = up the profile; turned to Y below
    o.data.transform(Matrix.Rotation(-math.pi / 2, 4, 'X'))
    o.data.transform(Matrix.Diagonal((sx, 1, sz, 1)))
    o.data.transform(Matrix.Translation(V(c)))
    o.location = (0, 0, 0)
    return o


def fuse(name, parts, voxel, target, smooth=0.5, reps=5):  # noqa
    """Melts the parts into one smooth skin and thins it to about target triangles."""
    o = join(name, parts)
    rm = o.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel; rm.adaptivity = 0.0
    sm = o.modifiers.new('smooth', 'SMOOTH'); sm.factor = smooth; sm.iterations = reps
    apply_mods(o)
    return thin(o, target)


def thin(o, target):
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if tris > target:
        dc = o.modifiers.new('dec', 'DECIMATE'); dc.ratio = target / tris
        apply_mods(o)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def hit(o, x, y, z0=0.6, back=False):
    """Where a ray from the front (or the back) at (x, y) meets o's surface: (point, normal)."""
    bpy.context.view_layer.update()
    org = V((x, y, -z0 if back else z0)); dr = V((0, 0, 1 if back else -1))
    ok, p, n, _ = o.ray_cast(org, dr)
    if not ok:
        raise RuntimeError(f'no surface at {x}, {y} on {o.name}')
    return p, n


def top(o, x, z):
    """Where a ray straight down at (x, z) first meets o's surface."""
    bpy.context.view_layer.update()
    ok, p, n, _ = o.ray_cast(V((x, 3.0, z)), V((0, -1, 0)))
    if not ok:
        raise RuntimeError(f'no top at {x}, {z} on {o.name}')
    return p


def strip(name, pts, widths, thick, m, bevel=0.0015):
    """A flat band (a tie, a placket) through pts, facing +Z: widths across X, thick along Z."""
    bm = bmesh.new()
    secs = []
    for (x, y, z), w in zip(pts, widths):
        secs.append([bm.verts.new((x - w, y, z - thick / 2)), bm.verts.new((x + w, y, z - thick / 2)),
                     bm.verts.new((x + w, y, z + thick / 2)), bm.verts.new((x - w, y, z + thick / 2))])
    for a, b in zip(secs, secs[1:]):
        for i in range(4):
            bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]))
    bm.faces.new(secs[0]); bm.faces.new(list(reversed(secs[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    o.data.materials.append(m)
    bv = o.modifiers.new('bev', 'BEVEL'); bv.width = bevel; bv.segments = 2
    apply_mods(o)
    return finish(o, None, angle=40)


def on(o, x, y, lift=0.0, back=False):
    p, n = hit(o, x, y, back=back)
    return p + n * lift, n


def align_to(n):
    """A rotation turning +Z to face along n (for things stuck flat on a surface)."""
    return V((0, 0, 1)).rotation_difference(n.normalized()).to_matrix().to_4x4()


def flat(name, o_surf, x, y, size, m, lift=0.004, bevel=0.003, back=False, spin=0.0):
    """A thin rounded plate lying on o_surf's surface at (x, y)."""
    p, n = on(o_surf, x, y, lift, back)
    b = box(name, size, (0, 0, 0), m, bevel=bevel, segs=2)
    apply_mods(b)
    b.data.transform(Matrix.Rotation(spin, 4, 'Z'))
    b.data.transform(align_to(n))
    b.data.transform(Matrix.Translation(p))
    return finish(b, None, angle=35)


def star_mesh(name, r_out, r_in, depth, m, points=5):
    bm = bmesh.new()
    vs = []
    for i in range(points * 2):
        a = math.pi / 2 + i * math.pi / points
        r = r_out if i % 2 == 0 else r_in
        vs.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, 0)))
    f = bm.faces.new(vs)
    ex = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in ex['geom']:
        if isinstance(v, bmesh.types.BMVert):
            v.co.z += depth
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    o.data.materials.append(m)
    bev = o.modifiers.new('bev', 'BEVEL'); bev.width = depth * 0.45; bev.segments = 2
    apply_mods(o)
    return finish(o, None, angle=30)


def shield_mesh(name, w, h, depth, m):
    """A police shield / patch outline (pointed at the bottom), flat in XY, depth along +Z."""
    pts = [(0, h * 0.5), (w * 0.35, h * 0.44), (w * 0.5, h * 0.3), (w * 0.47, -h * 0.05), (w * 0.3, -h * 0.32), (0, -h * 0.5),
           (-w * 0.3, -h * 0.32), (-w * 0.47, -h * 0.05), (-w * 0.5, h * 0.3), (-w * 0.35, h * 0.44)]
    bm = bmesh.new()
    f = bm.faces.new([bm.verts.new((x, y, 0)) for x, y in pts])
    ex = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in ex['geom']:
        if isinstance(v, bmesh.types.BMVert):
            v.co.z += depth
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    o.data.materials.append(m)
    bev = o.modifiers.new('bev', 'BEVEL'); bev.width = depth * 0.4; bev.segments = 2
    apply_mods(o)
    return finish(o, None, angle=30)


def stick(o, o_surf, x, y, lift=0.002, back=False, spin=0.0):
    """Lays a flat-built (XY, facing +Z) object onto o_surf's surface at (x, y)."""
    p, n = on(o_surf, x, y, lift, back)
    o.data.transform(Matrix.Rotation(spin, 4, 'Z'))
    o.data.transform(align_to(n))
    o.data.transform(Matrix.Translation(p))
    return o


def carve(o, drop):
    """Deletes the vertices of o where drop(x, y, z) is true."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if drop(*v.co)], context='VERTS')
    bm.to_mesh(o.data); bm.free()
    return o


def cut(o, co, no):
    """Removes the part of o on the normal side of the plane (co, no)."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
    bm.to_mesh(o.data); bm.free()
    return o


# ---------------------------------------------------------------- the officer
def build_cop():
    reset()
    skin = mat('Skin', '#f0b48e', 0.55)
    lip = mat('Lip', '#a8524a', 0.5)
    shirt = mat('Shirt', '#1f2759', 0.8)
    trous = mat('Trousers', '#1b2152', 0.82)
    seam = mat('Seam', '#161b45', 0.85)
    black = mat('Leather', '#121214', 0.38)
    shoe = mat('Shoe', '#0c0c0e', 0.16)
    sole = mat('Sole', '#060607', 0.7)
    gold = mat('Gold', '#e0b04a', 0.28, 0.9)
    tie = mat('Tie', '#17140f', 0.42)
    hair = mat('Hair', '#5a3a22', 0.62)
    capm = mat('Cap', '#1d2457', 0.66)
    peak = mat('Peak', '#070709', 0.08)
    eye_w = mat('EyeWhite', '#f6f4ef', 0.25)
    iris = mat('Iris', '#5a3520', 0.3)
    pupil = mat('Pupil', '#050505', 0.2)
    shine = mat('Shine', '#ffffff', 0.1, emit='#ffffff', strength=1.5)
    gun = mat('Gun', '#1c1d20', 0.3, 0.6)

    # ---------------- the head
    hp = [ell('Cranium', (0, 1.80, -0.008), (0.1, 0.113, 0.108), skin),
          ell('Face', (0, 1.72, 0.022), (0.086, 0.082, 0.085), skin),
          ell('Jaw', (0, 1.684, 0.016), (0.08, 0.043, 0.074), skin),
          ell('Chin', (0, 1.664, 0.066), (0.034, 0.027, 0.03), skin),
          ell('Brow', (0, 1.806, 0.07), (0.079, 0.02, 0.032), skin),
          tube('Neck', [(0, 1.48, -0.016), (0, 1.6, -0.014), (0, 1.69, -0.006)], [(0.064, 0.064), (0.06, 0.06), (0.056, 0.056)], skin, target=0),
          tube('NoseBridge', [(0, 1.792, 0.098), (0, 1.77, 0.108), (0, 1.75, 0.117)], [(0.010, 0.010), (0.012, 0.012), (0.014, 0.014)], skin, target=0),
          ell('NoseTip', (0, 1.743, 0.119), (0.018, 0.017, 0.018), skin)]
    for s in (-1, 1):
        hp += [ell('Cheek', (s * 0.046, 1.736, 0.07), (0.03, 0.025, 0.027), skin),
               ell('Ala', (s * 0.016, 1.738, 0.109), (0.011, 0.01, 0.011), skin),
               ell('Ear', (s * 0.098, 1.775, -0.022), (0.011, 0.027, 0.018), skin, rot=(0, -s * 0.3, 0)),
               ell('EarLobe', (s * 0.099, 1.752, -0.016), (0.008, 0.01, 0.009), skin)]
    head = tag(fuse('Head', hp, 0.0022, 9000, smooth=0.45, reps=4), 'head')

    # eyes: a white, a brown iris, a black pupil, a glint; an upper lid; a brow
    for s in (-1, 1):
        ex, ey = s * 0.036, 1.782
        p, n = hit(head, ex, ey)
        c = V((ex, ey, p.z - 0.0145))
        tag(ell('Eye', c, (0.0185, 0.0185, 0.0185), eye_w, segs=24, rings=12), 'head')
        f = c + V((0.0, -0.0005, 0.0152))
        tag(ell('Iris', f, (0.0108, 0.0108, 0.004), iris, segs=24, rings=8), 'head')
        tag(ell('Pupil', f + V((0, 0, 0.0028)), (0.0055, 0.0055, 0.0025), pupil, segs=16, rings=6), 'head')
        tag(ell('Glint', f + V((0.0035, 0.0035, 0.0046)), (0.002, 0.002, 0.001), shine, segs=8, rings=4), 'head')
        lid = ell('Lid', c, (0.0205, 0.0205, 0.0205), skin, segs=24, rings=12)
        cut(lid, c + V((0, 0.0045, 0)), V((0, -1, 0.3)))
        low = ell('LowLid', c, (0.0198, 0.0198, 0.0198), skin, segs=24, rings=12)
        cut(low, c + V((0, -0.0115, 0)), V((0, 1, 0.2)))
        tag(low, 'head')         # keep the top: covers the eye's upper part
        lid.data.transform(Matrix.Translation(-c)); lid.data.transform(Matrix.Rotation(-0.12, 4, 'X')); lid.data.transform(Matrix.Translation(c))
        tag(lid, 'head')
        # the brow: a soft arch over the eye
        bp = []
        for k in range(5):
            u = k / 4
            x = s * (0.014 + u * 0.05)
            y = 1.809 + math.sin(u * math.pi) * 0.007 - u * 0.004
            q, _ = hit(head, x, y)
            bp.append((x, y, q.z + 0.001))
        tag(tube('BrowHair', bp, [(0.0068, 0.0068), (0.0085, 0.0085), (0.008, 0.008), (0.0066, 0.0066), (0.0045, 0.0045)], hair), 'head')
    # a friendly closed smile, with little dimples at the corners
    mp = []
    for k in range(7):
        u = (k / 6) * 2 - 1
        x = u * 0.031
        y = 1.705 + (u * u) * 0.008
        q, _ = hit(head, x, y)
        mp.append((x, y, q.z - 0.0005))
    tag(tube('Smile', mp, [(0.0026, 0.0026)] + [(0.0034, 0.0034)] * 5 + [(0.0026, 0.0026)], lip), 'head')
    ul = []
    for k in range(5):
        u = (k / 4) * 2 - 1
        x = u * 0.022
        y = 1.711 + abs(u) * 0.004 - (0.0015 if abs(u) < 0.3 else 0)
        q, _ = hit(head, x, y)
        ul.append((x, y, q.z - 0.001))
    tag(tube('UpperLip', ul, [(0.003, 0.003)] * 5, skin), 'head')

    # hair: a short brown cut showing round the back and sides under the cap, sideburns, a little at the temples
    hb = ell('HairBack', (0, 1.798, -0.014), (0.105, 0.113, 0.112), hair, segs=96, rings=48)
    # a short back-and-sides: nothing over the face, a window round each ear, a neat neckline low at the back
    carve(hb, lambda x, y, z: z > 0.062 or (y < 1.79 and z > 0.045)
          or (abs(x) > 0.05 and ((y - 1.77) / 0.034) ** 2 + ((z + 0.012) / 0.036) ** 2 < 1)
          or (abs(x) > 0.05 and z > -0.03 and y < 1.77)
          or y < 1.676 + max(0.0, z + 0.04) * 1.4)
    hb = tag(hb, 'head')
    for s in (-1, 1):
        q, nq = hit(head, s * 0.09, 1.765)
        tag(ell('Sideburn', (s * 0.094, 1.778, 0.035), (0.01, 0.028, 0.016), hair), 'head')

    # the cap: a black band, a wide flat navy crown that flares out over it, a shiny peak, a gold badge
    bandc = (0, 1.866, -0.004)
    band = tag(lathe('CapBand', [(-0.024, 0.0), (-0.024, 1.0), (0.024, 1.0), (0.024, 0.0)], black, bandc, sx=0.108, sz=0.121), 'head')
    crown = tag(lathe('CapCrown', [(1.885, 0.0), (1.885, 0.104), (1.897, 0.113), (1.918, 0.134), (1.937, 0.149), (1.95, 0.154), (1.958, 0.15),
                                    (1.963, 0.136), (1.966, 0.1), (1.967, 0.0)], capm, (0, 0, -0.012), sx=1.0, sz=1.08), 'head')
    crown.data.transform(Matrix.Translation(V((0, -1.9, 0.0)))); crown.data.transform(Matrix.Rotation(-0.08, 4, 'X')); crown.data.transform(Matrix.Translation(V((0, 1.9, 0.0))))
    # (the crown's profile was in absolute heights: lathe() adds c, so undo the doubled height)
    crown.data.transform(Matrix.Translation(V((0, 0, 0))))
    tag(ell('CapTop', (0, 1.96, -0.02), (0.138, 0.009, 0.152), capm, segs=40, rings=12, rot=(-0.08, 0, 0)), 'head')
    pk = ell('Peak', (0, 1.85, 0.07), (0.112, 0.011, 0.105), peak, segs=40, rings=14)
    cut(pk, (0, 0, 0.07), (0, 0, -1))
    pk.data.transform(Matrix.Translation(V((0, -1.85, -0.07)))); pk.data.transform(Matrix.Rotation(0.32, 4, 'X')); pk.data.transform(Matrix.Translation(V((0, 1.85, 0.07))))
    tag(pk, 'head')
    ring = lambda a, y: (math.sin(a) * 0.111, y, math.cos(a) * 0.124 - 0.004)
    tag(tube('Cord', [ring(a, 1.857) for a in (-1.15, -0.6, 0.0, 0.6, 1.15)], [(0.0034, 0.0034)] * 5, gold), 'head')
    for s in (-1, 1):
        tag(ell('CapButton', ring(s * 1.2, 1.857), (0.008, 0.008, 0.008), gold, segs=12, rings=6), 'head')
    tag(stick(shield_mesh('CapBadge', 0.044, 0.05, 0.006, gold), crown, 0, 1.92, 0.0), 'head')
    tag(stick(star_mesh('CapStar', 0.012, 0.005, 0.003, gold), crown, 0, 1.921, 0.005), 'head')

    piv = V((0, 1.62, 0))
    for o in list(bpy.context.scene.objects):
        if o.type == 'MESH' and ROLE.get(o.name) == 'head':
            apply_mods(o)
            o.data.transform(Matrix.Translation(piv + V((0, -0.012, 0))) @ Matrix.Scale(1.1, 4) @ Matrix.Translation(-piv))

    # ---------------- the shirt (the torso) - broad chest, shoulders, a waist going into the trousers
    tp = [ell('Chest', (0, 1.36, 0.012), (0.17, 0.16, 0.124), shirt),
          ell('Yoke', (0, 1.465, -0.006), (0.195, 0.085, 0.108), shirt),
          ell('Belly', (0, 1.16, 0.008), (0.152, 0.2, 0.116), shirt),
          ell('Waist', (0, 1.0, 0.0), (0.155, 0.08, 0.112), shirt),
          ell('Back', (0, 1.33, -0.035), (0.165, 0.17, 0.1), shirt),
          ycyl('Collar', 0.072, 0.064, (0, 1.562, -0.01), shirt, sz=1.04)]
    for s in (-1, 1):
        tp += [ell('Pec', (s * 0.075, 1.38, 0.045), (0.08, 0.075, 0.07), shirt),
               ell('Delt', (s * 0.2, 1.478, 0.0), (0.072, 0.068, 0.074), shirt),
               ell('Lat', (s * 0.1, 1.3, -0.02), (0.07, 0.13, 0.085), shirt)]
    torso = tag(fuse('Shirt', tp, 0.003, 7000, smooth=0.5, reps=6), 'spine')
    # the collar points and the tie
    for s in (-1, 1):
        cp = rbox('CollarPoint', (0.05, 0.048, 0.007), (0, 0, 0), shirt, bevel=0.003)
        cp.data.transform(Matrix.Rotation(s * 0.55, 4, 'Z')); cp.data.transform(Matrix.Rotation(-0.35, 4, 'X'))
        p, n = on(torso, s * 0.032, 1.533, 0.004)
        cp.data.transform(Matrix.Translation(p + V((0, 0, 0.004))))
        tag(cp, 'spine')
        tag(ell('CollarPin', (s * 0.05, 1.523, hit(torso, s * 0.05, 1.523)[0].z + 0.006), (0.009, 0.0035, 0.003), gold, segs=10, rings=5), 'spine')
    kp, _ = on(torso, 0, 1.535, 0.006)
    tag(ell('TieKnot', kp, (0.016, 0.017, 0.011), tie, segs=16, rings=8), 'spine')
    tpts = []
    for y in (1.52, 1.44, 1.36, 1.28, 1.2, 1.135):
        q, _ = hit(torso, 0, y)
        tpts.append((0, y, q.z + 0.006))
    q, _ = hit(torso, 0, 1.105)
    tpts.append((0, 1.105, q.z + 0.006))
    tag(strip('TieBlade', tpts, [0.011, 0.014, 0.017, 0.02, 0.022, 0.024, 0.002], 0.006, tie), 'spine')
    tag(flat('TieBar', torso, 0, 1.4, (0.05, 0.007, 0.004), gold, lift=0.012), 'spine')
    # the placket, its buttons, the pockets and their flaps, the badge and the name bar
    pl = []
    for y in (1.13, 1.08, 1.03, 0.99):
        q, _ = hit(torso, 0, y)
        pl.append((0, y, q.z + 0.0015))
    tag(strip('Placket', pl, [0.012] * 4, 0.004, shirt), 'spine')
    for y in (1.08,):
        q, n = on(torso, 0, y, 0.004)
        tag(ell('Button', q, (0.0065, 0.0065, 0.003), gold, segs=12, rings=6), 'spine')
    for s in (-1, 1):
        x = s * 0.088
        tag(flat('Pocket', torso, x, 1.355, (0.082, 0.09, 0.008), shirt, lift=0.003, bevel=0.004), 'spine')
        tag(flat('PocketFlap', torso, x, 1.405, (0.088, 0.03, 0.01), shirt, lift=0.008, bevel=0.004), 'spine')
        q, n = on(torso, x, 1.4, 0.016)
        tag(ell('PocketButton', q, (0.0062, 0.0062, 0.003), gold, segs=12, rings=6), 'spine')
        # epaulettes on the shoulders, with a gold button and gold bars
        y1, y2 = top(torso, s * 0.105, -0.004).y, top(torso, s * 0.2, -0.004).y
        sl = math.atan2(y1 - y2, 0.095)
        ep = rbox('Epaulette', (0.115, 0.011, 0.05), (s * 0.152, (y1 + y2) / 2 + 0.006, -0.004), shirt, bevel=0.004, rot=(0, 0, -s * sl))
        tag(ep, 'spine')
        tag(ell('EpButton', (s * 0.108, y1 + 0.014, -0.004), (0.0075, 0.006, 0.0075), gold, segs=12, rings=6), 'spine')
        for i in range(2):
            x = s * (0.165 + i * 0.016)
            tag(rbox('EpBar', (0.006, 0.006, 0.042), (x, y1 - (abs(x) - 0.105) * math.tan(sl) + 0.013, -0.004), gold, bevel=0.002, rot=(0, 0, -s * sl)), 'spine')
    badge = star_mesh('Badge', 0.03, 0.013, 0.006, gold)
    tag(stick(badge, torso, 0.092, 1.445, 0.003), 'spine')
    tag(flat('NameBar', torso, -0.092, 1.44, (0.07, 0.016, 0.006), gold, lift=0.004, bevel=0.002), 'spine')
    tag(flat('ServiceBar', torso, -0.092, 1.418, (0.04, 0.01, 0.006), mat('Ribbon', '#2f7bd6', 0.5), lift=0.004, bevel=0.002), 'spine')

    # ---------------- the trousers (the hips and both legs, one smooth piece) and the duty belt
    lp = [ell('Pelvis', (0, 0.94, 0.0), (0.162, 0.11, 0.116), trous),
          ell('Seat', (0, 0.9, -0.04), (0.15, 0.1, 0.09), trous)]
    for s in (-1, 1):
        x = s * 0.1
        lp.append(tube('Leg', [(x, 0.95, 0.0), (x * 1.02, 0.72, 0.004), (x, 0.48, 0.006), (x, 0.26, 0.0), (x, 0.075, -0.002)],
                       [(0.096, 0.096), (0.09, 0.09), (0.083, 0.083), (0.08, 0.08), (0.083, 0.083)], trous, subdiv=2, target=0))
    legs = tag(fuse('Trousers', lp, 0.003, 6000, smooth=0.45, reps=5), 'legs')
    for s in (-1, 1):
        x = s * 0.1
        cp = []
        for y in (0.88, 0.7, 0.5, 0.3, 0.1):
            q, _ = hit(legs, x, y)
            cp.append((x, y, q.z - 0.0012))
        tag(tube('Crease', cp, [(0.0022, 0.0022)] * 5, seam), 'legs')
    belt = tag(lathe('Belt', [(-0.026, 0.0), (-0.026, 1.0), (0.026, 1.0), (0.026, 0.0)], black, (0, 1.0, 0.0), sx=0.168, sz=0.122), 'spine')
    bq, _ = on(belt, 0, 1.0, 0.004)
    tag(rbox('Buckle', (0.05, 0.04, 0.008), bq, gold, bevel=0.003), 'spine')
    tag(rbox('BuckleIn', (0.032, 0.022, 0.006), bq + V((0, 0, 0.004)), black, bevel=0.002), 'spine')
    # holster on his right hip (-X): a leather body down the thigh, the gun's grip sticking out of it
    tag(rbox('Holster', (0.05, 0.2, 0.1), (-0.205, 0.9, 0.035), black, bevel=0.014, rot=(0.12, 0, 0.06)), 'spine')
    tag(rbox('HolsterTop', (0.058, 0.05, 0.11), (-0.205, 0.99, 0.04), black, bevel=0.01), 'spine')
    tag(rbox('Grip', (0.032, 0.085, 0.045), (-0.205, 1.05, 0.03), gun, bevel=0.008, rot=(0.4, 0, 0)), 'spine')
    tag(rbox('Strap', (0.06, 0.02, 0.07), (-0.205, 1.03, 0.065), black, bevel=0.005), 'spine')
    tag(ell('Snap', (-0.205, 1.03, 0.1), (0.006, 0.006, 0.004), gold, segs=10, rings=5), 'spine')
    # pouches on his left (+X) with gold snaps, a radio with an aerial behind them
    for x, a in ((0.085, 0.4), (0.132, 0.75)):
        q, n = on(belt, x, 1.0, 0.0)
        pz = q.z + 0.015
        tag(rbox('Pouch', (0.04, 0.07, 0.034), (x, 0.99, pz), black, bevel=0.009, rot=(0, a * 0.5, 0)), 'spine')
        tag(rbox('PouchFlap', (0.042, 0.022, 0.036), (x, 1.02, pz + 0.002), black, bevel=0.006, rot=(0, a * 0.5, 0)), 'spine')
        tag(ell('PouchSnap', (x + 0.004, 1.018, pz + 0.02), (0.006, 0.006, 0.003), gold, segs=10, rings=5), 'spine')
    tag(rbox('Radio', (0.04, 0.11, 0.035), (0.185, 1.0, 0.0), black, bevel=0.008, rot=(0, 1.2, 0)), 'spine')
    tag(ycyl('Aerial', 0.006, 0.12, (0.19, 1.115, 0.002), black, verts=10), 'spine')
    tag(ell('AerialTip', (0.19, 1.178, 0.002), (0.009, 0.009, 0.009), black, segs=10, rings=5), 'spine')
    tag(rbox('CuffCase', (0.07, 0.06, 0.035), (0.08, 0.99, -0.12), black, bevel=0.009, rot=(0, -0.5, 0)), 'spine')
    for a in (0.95, 2.3, -2.3, -0.95):
        tag(rbox('Keeper', (0.02, 0.058, 0.01), (math.sin(a) * 0.17, 1.0, math.cos(a) * 0.116), black, bevel=0.003, rot=(0, a, 0)), 'spine')
    # shoes: glossy black, a rounded toe, a heel and a sole, laces
    for s in (-1, 1):
        x = s * 0.1
        side = 'L' if s < 0 else 'R'
        sp = [ell('ShoeBody', (x, 0.055, 0.035), (0.054, 0.048, 0.12), shoe),
              ell('Toe', (x, 0.045, 0.115), (0.05, 0.04, 0.055), shoe),
              ell('Heel', (x, 0.06, -0.045), (0.048, 0.05, 0.05), shoe)]
        sb = tag(fuse('Shoe' + side, sp, 0.0025, 1400, smooth=0.5, reps=4), 'knee' + side)
        tag(rbox('Sole' + side, (0.11, 0.022, 0.27), (x, 0.011, 0.038), sole, bevel=0.009), 'knee' + side)
        for i in range(3):
            tag(rbox('Lace', (0.05, 0.005, 0.007), (x, 0.093 - i * 0.008, 0.06 + i * 0.022), mat('Lace', '#1d1d20', 0.6), bevel=0.002, rot=(-0.5, 0, 0)), 'knee' + side)

    # ---------------- the arms: sleeves (a patch on each), cuffs with a gold button, and hands
    for s in (-1, 1):
        n = 'L' if s < 0 else 'R'
        S, E, W = V(J['sh' + n]), V(J['el' + n]), V(J['wr' + n])
        d = (W - S).normalized()
        side_v = V((s, 0, 0))
        ap = [tube('Sleeve', [tuple(S - d * 0.035), tuple(S + d * 0.08), tuple(E), tuple(E + d * 0.12), tuple(W - d * 0.03)],
                   [(0.066, 0.066), (0.064, 0.064), (0.057, 0.057), (0.054, 0.054), (0.05, 0.05)], shirt, subdiv=2, target=0),
              ell('ShoulderCap', tuple(S + d * 0.01), (0.07, 0.068, 0.072), shirt)]
        arm = tag(fuse('Sleeve' + n, ap, 0.0028, 3000, smooth=0.45, reps=5), 'arm' + n)
        cuff = ycyl('Cuff', 0.053, 0.045, (0, 0, 0), shirt, verts=28)
        cuff.data.transform(V((0, 1, 0)).rotation_difference(-d).to_matrix().to_4x4())
        cuff.data.transform(Matrix.Translation(W - d * 0.025))
        tag(cuff, 'arm' + n)
        tag(ell('CuffButton', tuple(W - d * 0.025 + V((0, 0, 0.052))), (0.0055, 0.0055, 0.003), gold, segs=10, rings=5), 'arm' + n)
        # the shoulder patch: a gold-edged navy shield with a gold star, on the outside of the upper arm
        pc = S + d * 0.09 + side_v * 0.064
        nrm = V((s, 0, 0.12)).normalized()
        for nm, w, h, dep, m, off in (('PatchRim', 0.066, 0.078, 0.004, gold, 0.0), ('Patch', 0.054, 0.066, 0.004, mat('PatchNavy', '#1b2150', 0.6), 0.0025)):
            o = shield_mesh(nm, w, h, dep, m)
            o.data.transform(Matrix.Rotation(s * ARM_A, 4, 'Z') if False else Matrix.Identity(4))
            o.data.transform(align_to(nrm))
            o.data.transform(Matrix.Translation(pc + nrm * off))
            tag(o, 'arm' + n)
        ps = star_mesh('PatchStar', 0.014, 0.006, 0.003, gold)
        ps.data.transform(align_to(nrm)); ps.data.transform(Matrix.Translation(pc + nrm * 0.006))
        tag(ps, 'arm' + n)
        # the hand: palm facing the leg, thumb forward, fingers relaxed and a little curled
        inward = V((-s, 0, 0))
        fwd = V((0, 0, 1))
        def P(a, b, c):                     # a: down the hand, b: forward (thumb side), c: into the palm
            return tuple(W + d * a + fwd * b + inward * c)
        hp = []
        palm = sphere('Palm', 1.0, (0, 0, 0), skin, segs=24, rings=12, scale=(0.017, 0.05, 0.044))   # thick across, long down, wide front-back
        palm.data.transform(V((0, -1, 0)).rotation_difference(d).to_matrix().to_4x4())
        palm.data.transform(Matrix.Translation(V(P(0.052, 0.002, 0.0))))
        hp.append(palm)
        hp.append(tube('Wrist', [P(-0.03, 0, 0), P(0.012, 0.0, 0.0)], [(0.04, 0.04), (0.036, 0.036)], skin, target=0))
        for k, (fb, ln, r) in enumerate(((0.03, 1.0, 0.0105), (0.011, 1.08, 0.011), (-0.008, 1.02, 0.0105), (-0.027, 0.85, 0.0092))):
            L1, L2, L3 = 0.04 * ln, 0.026 * ln, 0.02 * ln
            a0 = 0.098
            pts = [P(a0 - 0.01, fb, 0.0), P(a0 + L1 * 0.5, fb * 1.04, 0.003), P(a0 + L1, fb * 1.06, 0.009),
                   P(a0 + L1 + L2 * 0.9, fb * 1.06, 0.022), P(a0 + L1 + L2 + L3 * 0.75, fb * 1.04, 0.038)]
            hp.append(tube('Finger', pts, [(r, r), (r * 0.95, r * 0.95), (r * 0.9, r * 0.9), (r * 0.8, r * 0.8), (r * 0.66, r * 0.66)], skin, target=0))
        hp.append(tube('Thumb', [P(0.03, 0.03, 0.006), P(0.055, 0.046, 0.012), P(0.078, 0.054, 0.02), P(0.096, 0.056, 0.028)],
                       [(0.016, 0.016), (0.0145, 0.0145), (0.0125, 0.0125), (0.0098, 0.0098)], skin, target=0))
        hand = tag(fuse('Hand' + n, hp, 0.0019, 3200, smooth=0.5, reps=4), 'hand' + n)

    # ---------------- weights, the skeleton, the export
    weigh_and_export('cop.glb')


# ---------------------------------------------------------------- weights
def smooth01(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def weights_for(role, p):
    """{joint: weight} for a vertex at p (game space) of an object with this role."""
    x, y, z = p
    if role == 'head':
        h = smooth01(1.56, 1.63, y)
        return {'head': h, 'spine': 1 - h}
    if role == 'spine':
        return {'spine': 1.0}
    if role.startswith('knee'):
        return {role: 1.0}
    if role == 'legs':
        side = 'L' if x < 0 else 'R'
        w = {}
        top = smooth01(0.84, 0.97, y)                         # the hips going into the body
        knee = smooth01(0.44, 0.53, y)                        # 1 above the knee
        leg = {'hip' + side: knee, 'knee' + side: 1 - knee}
        for j, v in leg.items():
            w[j] = w.get(j, 0) + v * (1 - top)
        w['spine'] = w.get('spine', 0) + top
        return w
    if role.startswith('arm') or role.startswith('hand'):
        n = role[-1]
        if role.startswith('hand'):
            return {'wr' + n: 1.0}
        S, E, W = V(J['sh' + n]), V(J['el' + n]), V(J['wr' + n])
        d = (W - S).normalized()
        t = (V(p) - S).dot(d)
        e = smooth01(0.25, 0.33, t)
        wr = smooth01(0.52, 0.55, t)
        return {'sh' + n: 1 - e, 'el' + n: e * (1 - wr), 'wr' + n: wr}
    raise ValueError(role)


def weigh_and_export(fname):
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in meshes:
        apply_mods(o)
        o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4)
        role = ROLE.get(o.name)
        if role is None:
            raise RuntimeError('no role for ' + o.name)
        groups = {}
        for v in o.data.vertices:
            for jn, w in weights_for(role, tuple(v.co)).items():
                if w <= 1e-4:
                    continue
                g = groups.get(jn) or o.vertex_groups.get(jn) or o.vertex_groups.new(name=jn)
                groups[jn] = g
                g.add([v.index], w, 'REPLACE')
    import collections
    cnt = collections.Counter()
    for o in meshes:
        cnt[o.name.split('.')[0]] += sum(len(p.vertices) - 2 for p in o.data.polygons)
    print('PARTS', sorted(cnt.items(), key=lambda kv: -kv[1])[:25])
    # one mesh per material is plenty: join everything into a single object
    body = join('Officer', meshes)
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print('triangles', tris)
    # game space (Y up, facing +Z) -> Blender (Z up, facing -Y)
    R = Matrix.Rotation(math.pi / 2, 4, 'X')
    body.data.transform(R)
    # the skeleton
    arm = bpy.data.armatures.new('Rig'); rig = bpy.data.objects.new('Rig', arm); bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig; rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bones = {}
    for jn, pos in J.items():
        b = arm.edit_bones.new(jn)
        b.head = R @ V(pos); b.tail = R @ (V(pos) + V((0, 0.08, 0)))
        bones[jn] = b
    for c, pnt in PARENT.items():
        bones[c].parent = bones[pnt]
    bpy.ops.object.mode_set(mode='OBJECT')
    body.parent = rig
    mod = body.modifiers.new('rig', 'ARMATURE'); mod.object = rig
    for o in bpy.context.scene.objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, fname), export_format='GLB', use_selection=False, export_apply=False,
                              export_yup=True, export_materials='EXPORT', export_cameras=False, export_lights=False,
                              export_skins=True, export_animations=False, export_texcoords=False)
    print('exported', fname)


build_cop()
print('done')
