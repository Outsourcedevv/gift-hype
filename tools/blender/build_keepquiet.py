# Builds Keep Quiet's 3D models in Blender and exports them as .glb into public/kq/models.
#   blender -b --python tools/blender/build_keepquiet.py -- public/kq/models
# Blender is Z-up with things facing +Y; the glTF export turns that into the game's Y-up, facing -Z.
# Sizes are in metres. It uses the helpers from build_bubblewrap.py (boxes, spheres, skin, export...).
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, 'build_bubblewrap.py'), encoding='utf-8').read()
helpers = src.split('# ---------------------------------------------------------------- materials (shared names)')[0]
skin = src.split('# ---------------------------------------------------------------- skin: smooth limbs from a stick skeleton')[1].split('# ----------------------------------------------------------------')[0]
exec(helpers.replace("OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'public/models'", "OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'public/kq/models'"))
exec(skin)
random.seed(11)


def tube(name, pts, radii, m, subdiv=2):
    """A smooth tapering limb through pts (a chain)."""
    return skinned(name, pts, [(i, i + 1) for i in range(len(pts) - 1)], radii, m, subdiv=subdiv)


def parent_keep(child, parent):
    """Parents child to parent without moving it."""
    bpy.context.view_layer.update()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
    return child


def set_origin(o, p):
    """Moves an object's origin to p (in its own space), so it turns round that point."""
    o.data.transform(Matrix.Translation(-Vector(p)))
    o.location = o.location + Vector(p)


def spikes(name, count, place, m, length=(0.04, 0.09), radius=0.006):
    """Little bristles: place() gives (point, normal) on a surface."""
    bm = bmesh.new()
    for _ in range(count):
        p, n = place()
        n = Vector(n).normalized()
        L = random.uniform(*length)
        t = n.orthogonal().normalized()
        b = n.cross(t)
        base = [p + (t * math.cos(a) + b * math.sin(a)) * radius for a in (0, 2.1, 4.2)]
        tip = p + n * L + Vector((0, 0, -L * 0.25))
        vs = [bm.verts.new(v) for v in base] + [bm.verts.new(tip)]
        for i in range(3):
            bm.faces.new((vs[i], vs[(i + 1) % 3], vs[3]))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    o.data.materials.append(m)
    return o


# ---------------------------------------------------------------- the spider (it chases you)
def build_spider():
    reset()
    pale = mat('SpiderSkin', '#d9d2c4', 0.55)
    pale2 = mat('SpiderSkinDark', '#a89f90', 0.6)
    band = mat('SpiderBand', '#3a302c', 0.5)
    claw = mat('SpiderClaw', '#171211', 0.35)
    eye = mat('SpiderEye', '#040303', 0.02)
    eyeBig = eye
    gum = mat('SpiderMouth', '#3a0608', 0.4)
    fangm = mat('SpiderFang', '#e8e0cf', 0.25)
    fangTip = mat('SpiderFangTip', '#7a0a0a', 0.3)
    hair = mat('SpiderHair', '#2a2320', 0.8)
    H = 0.78                                   # how high the body is off the floor

    # body: the front part (head and chest) and the big swollen back
    head = sphere('Head', 0.34, (0, 0.18, H), pale, segs=40, rings=24, scale=(1.05, 1.25, 0.72))
    abd = sphere('Abdomen', 0.55, (0, -0.72, H + 0.2), pale, segs=48, rings=28, scale=(1.0, 1.32, 0.92))
    # dark bands across the back (painted on its faces), and a pattern down the middle
    abd.data.materials.append(band)
    for f in abd.data.polygons:
        y = f.center.y
        if any(abs(y - by) < 0.045 for by in (-0.55, -0.32, -0.08, 0.16, 0.38)) and f.center.z > -0.35:
            f.material_index = 1
    for k in range(6):
        sphere('Mark', 0.07 - k * 0.006, (0, -0.42 - k * 0.15, H + 0.2 + 0.5 - k * 0.012), band, segs=16, rings=8, scale=(1.4, 0.7, 0.25))
    pedicel = cyl('Waist', 0.12, 0.3, (0, -0.15, H + 0.05), pale2, rot=(math.pi / 2, 0, 0), verts=16)
    body = join('Body', [head, abd, pedicel] + [o for o in bpy.context.scene.objects if o.name.startswith('Mark')])

    # the face: eight glossy black eyes (two huge ones, a dull red glow deep inside), a gaping wet mouth
    # ringed with needle teeth, two long curved fangs with red tips, feelers, and bristles all round
    face = []
    fy = 0.18 + 0.34 * 1.25 - 0.05
    pupil = mat('SpiderPupil', '#200000', 0.3, emit='#ff1200', strength=3.0)
    for sx in (-1, 1):
        face.append(sphere('EyeBig', 0.078, (sx * 0.088, fy - 0.012, H + 0.14), eye, segs=32, rings=16))
        face.append(sphere('PupilBig', 0.022, (sx * 0.092, fy + 0.058, H + 0.14), pupil, segs=12, rings=6))
        face.append(sphere('EyeMid', 0.046, (sx * 0.195, fy - 0.075, H + 0.165), eye, segs=20, rings=10))
        face.append(sphere('PupilMid', 0.011, (sx * 0.2, fy - 0.032, H + 0.165), pupil, segs=8, rings=4))
        face.append(sphere('EyeSm', 0.032, (sx * 0.05, fy - 0.06, H + 0.245), eye, segs=14, rings=7))
        face.append(sphere('EyeSm2', 0.028, (sx * 0.245, fy - 0.155, H + 0.205), eye, segs=14, rings=7))
        # a fang: thick and hairy at the base, curving down and in to a sharp red point
        face.append(tube('Fang', [(sx * 0.075, fy - 0.01, H - 0.03), (sx * 0.085, fy + 0.08, H - 0.13), (sx * 0.07, fy + 0.09, H - 0.27), (sx * 0.035, fy + 0.05, H - 0.38)],
                         [(0.052, 0.052), (0.04, 0.04), (0.024, 0.024), (0.004, 0.004)], fangm))
        face.append(sphere('FangTip', 0.013, (sx * 0.035, fy + 0.05, H - 0.38), fangTip, segs=8, rings=4))
        face.append(tube('Palp', [(sx * 0.16, fy - 0.05, H - 0.06), (sx * 0.25, fy + 0.13, H - 0.03), (sx * 0.27, fy + 0.24, H - 0.17), (sx * 0.22, fy + 0.29, H - 0.31)],
                         [(0.035, 0.035), (0.028, 0.028), (0.022, 0.022), (0.016, 0.016)], pale2))
    # the mouth: a dark wet hole, a lip round it, and two rows of needle teeth
    face.append(sphere('Mouth', 0.12, (0, fy + 0.025, H - 0.075), gum, segs=28, rings=14, scale=(1.25, 0.45, 0.85)))
    face.append(torus('Lip', 0.118, 0.022, (0, fy + 0.05, H - 0.075), pale2, rot=(math.pi / 2, 0, 0), maj=36, mi=10))
    bpy.context.active_object.scale = (1.22, 1.0, 0.82)
    for row, (rr, z0, sgn) in enumerate(((0.105, H - 0.02, -1), (0.1, H - 0.135, 1))):
        for k in range(13):
            a = -1.35 + k * (2.7 / 12)
            x = math.sin(a) * rr * 1.2
            L = 0.055 + 0.02 * math.cos(a)
            face.append(cyl('Tooth', 0.009, L, (x, fy + 0.06, z0 + sgn * L * 0.3 - sgn * abs(math.sin(a)) * 0.03), fangm, rot=(0 if sgn > 0 else math.pi, 0, 0), verts=6, r2=0.0008))
    # drool strands hanging from the fangs
    drool = mat('Drool', '#c8d0c0', 0.05)
    for sx in (-1, 1):
        face.append(cyl('Drool', 0.004, 0.16, (sx * 0.04, fy + 0.055, H - 0.46), drool, verts=6, r2=0.0015))
    # bristles round the face
    def on_face():
        u = random.uniform(-1.6, 1.6); v = random.uniform(-0.2, 0.9)
        n = Vector((math.sin(u), math.cos(u) * 0.8 + 0.3, v)).normalized()
        return Vector((0, 0.18, H)) + Vector((n.x * 0.36, n.y * 0.42, n.z * 0.25)), n
    face.append(spikes('FaceHairs', 160, on_face, hair, (0.04, 0.08), 0.006))
    parent_keep(join('Face', face), body)

    # bristles all over the back and the head
    def on_abdomen():
        u, v = random.uniform(0, math.tau), random.uniform(-0.2, 1.0)
        n = Vector((math.cos(u) * math.cos(v * 1.3), math.sin(u) * 0.2 - 0.3, math.sin(v * 1.3) + 0.2)).normalized()
        p = Vector((0, -0.72, H + 0.2)) + Vector((n.x * 0.55, n.y * 0.72, n.z * 0.5))
        return p, n
    parent_keep(spikes('Hairs', 420, on_abdomen, hair, (0.05, 0.11), 0.008), body)

    # eight legs, each in three parts that the game bends to make it run: the upper leg goes up and out
    # from the body, the knee bends down, the foot comes down to the floor. Origins sit on the joints.
    attach = [(0.24, 0.42, 58), (0.27, 0.26, 24), (0.27, 0.10, -12), (0.24, -0.04, -46)]
    for side in (1, -1):
        for i, (ax, ay, yaw) in enumerate(attach):
            nm = f"Leg{'R' if side > 0 else 'L'}{i + 1}"
            yawr = math.radians(yaw if side > 0 else 180 - yaw)
            L1, L2, L3 = 0.72 + 0.06 * (i % 2), 0.86 + 0.05 * (1 - i % 2), 0.55
            # upper leg: along +X, rising 48 degrees
            a1 = math.radians(48); e1 = (L1 * math.cos(a1), 0, L1 * math.sin(a1))
            up = tube(nm, [(0, 0, 0), (e1[0] * 0.25, 0, e1[2] * 0.25 + 0.02), (e1[0] * 0.6, 0, e1[2] * 0.6 + 0.025), e1], [(0.05, 0.05), (0.042, 0.042), (0.034, 0.034), (0.03, 0.03)], pale)
            up.location = (side * ax, ay, H); up.rotation_euler = (0, 0, yawr)
            # knee to ankle: down and out
            a2 = math.radians(-62); e2 = (L2 * math.cos(a2), 0, L2 * math.sin(a2))
            mid = tube(nm + '_K', [(0, 0, 0), (e2[0] * 0.4, 0, e2[2] * 0.4), e2], [(0.032, 0.032), (0.026, 0.026), (0.019, 0.019)], pale2)
            kb = sphere(nm + '_KB', 0.04, (0, 0, 0), band, segs=16, rings=8)
            mid = join(nm + '_K', [mid, kb])
            mid.parent = up; mid.location = e1
            # foot: steeply down to a black claw
            a3 = math.radians(-78); e3 = (L3 * math.cos(a3), 0, L3 * math.sin(a3))
            foot = tube(nm + '_F', [(0, 0, 0), (e3[0] * 0.6, 0, e3[2] * 0.6), e3], [(0.02, 0.02), (0.014, 0.014), (0.004, 0.004)], band)
            foot.parent = mid; foot.location = e2
            # bristles down the legs
            def on_leg(L=L1, a=a1):
                t = random.uniform(0.1, 0.95)
                return Vector((L * math.cos(a) * t, 0, L * math.sin(a) * t)), Vector((random.uniform(-.3, .3), random.choice((-1, 1)), 0.6))
            hs = spikes(nm + '_H', 26, on_leg, hair, (0.03, 0.06), 0.006); hs.parent = up
    export('spider.glb')


# ---------------------------------------------------------------- first-person arms (a fist and an open hand, each side)
def smooth_fuse(o, voxel, smooth=0.6, reps=6, ratio=None):
    """Melts the parts into one smooth skin: a voxel remesh, a soft smoothing pass, then fewer faces."""
    rm = o.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel; rm.adaptivity = 0.0
    sm = o.modifiers.new('smooth', 'SMOOTH'); sm.factor = smooth; sm.iterations = reps
    if ratio:
        dc = o.modifiers.new('dec', 'DECIMATE'); dc.ratio = ratio
    apply_mods(o)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def hand_parts(side, pose, skinm):
    """A bare arm, palm down, fingers forward along +Y, the elbow at the origin, melted into one smooth
    shape. side 1 = right hand (thumb on -X), -1 = left (mirrored). pose 'fist' or 'open'."""
    X = lambda x: x * side
    parts = []
    # forearm: long enough to reach off the bottom of the screen; round at the elbow, flatter at the wrist
    parts.append(tube('Forearm', [(0, -0.3, -0.02), (0, -0.12, -0.008), (0, 0.04, 0.0), (X(0.002), 0.17, 0.004), (X(0.003), 0.26, 0.0), (X(0.003), 0.3, -0.003)],
                      [(0.054, 0.05), (0.052, 0.047), (0.049, 0.043), (0.039, 0.031), (0.031, 0.022), (0.034, 0.018)], skinm, subdiv=2))
    palm = box('Palm', (0.08, 0.092, 0.034), (0, 0.318, -0.004), skinm, bevel=0.016, segs=4)
    parts.append(sphere('PalmSoft', 0.046, (0, 0.322, -0.004), skinm, segs=24, rings=12, scale=(0.9, 1.0, 0.38)))
    parts.append(palm)
    parts.append(sphere('ThumbPad', 0.023, (X(-0.027), 0.297, -0.012), skinm, segs=16, rings=10, scale=(1.0, 1.4, 0.8)))
    fingers = [(-0.0285, 0.0108, 1.0), (-0.0095, 0.0112, 1.08), (0.0097, 0.0106, 1.02), (0.0275, 0.0094, 0.84)]
    for k, (fx, r, ln) in enumerate(fingers):
        x = X(fx)
        if pose == 'fist':
            pts = [(x, 0.354, 0.006), (x, 0.371, -0.01), (x, 0.376 + 0.004 * ln, -0.035 * ln), (x, 0.354, -0.048), (x, 0.336, -0.038)]
            rr = [(r, r * 0.95), (r, r * 0.95), (r * 0.96, r * 0.92), (r * 0.92, r * 0.86), (r * 0.82, r * 0.78)]
        else:
            # relaxed, not a cartoon star: each joint bends down a little more, the fingers fan out slightly
            L1, L2, L3 = 0.043 * ln, 0.027 * ln, 0.021 * ln
            dx = X(fx * 0.28)
            pts = [(x, 0.352, 0.004), (x + dx * 0.25, 0.352 + L1 * 0.5, 0.003), (x + dx * 0.45, 0.352 + L1, -0.002),
                   (x + dx * 0.7, 0.352 + L1 + L2 * 0.95, -0.012), (x + dx * 0.9, 0.352 + L1 + L2 + L3 * 0.85, -0.027)]
            rr = [(r * 0.98, r * 0.86), (r * 0.94, r * 0.82), (r * 0.88, r * 0.78), (r * 0.8, r * 0.7), (r * 0.66, r * 0.58)]
        parts.append(tube('Finger', pts, rr, skinm, subdiv=2))
    if pose == 'fist':
        tp = [(X(-0.035), 0.284, -0.014), (X(-0.05), 0.31, -0.024), (X(-0.043), 0.343, -0.043), (X(-0.021), 0.37, -0.052), (X(-0.006), 0.379, -0.049)]
    else:
        # the thumb sits lower than the palm and points forward-out, as a real relaxed hand's does
        tp = [(X(-0.032), 0.286, -0.012), (X(-0.05), 0.306, -0.02), (X(-0.061), 0.329, -0.027), (X(-0.066), 0.349, -0.03), (X(-0.066), 0.364, -0.031)]
    parts.append(tube('Thumb', tp, [(0.017, 0.015), (0.016, 0.014), (0.0145, 0.013), (0.013, 0.0115), (0.0105, 0.0095)], skinm, subdiv=2))
    if pose != 'fist':
        for (fx, r, ln) in fingers:
            parts.append(sphere('Knuckle', r * 1.05, (X(fx), 0.352, 0.008), skinm, segs=14, rings=8, scale=(1.0, 1.1, 0.75)))
        parts.append(sphere('PalmHeel', 0.03, (X(0.012), 0.29, -0.014), skinm, segs=16, rings=10, scale=(1.3, 1.0, 0.6)))
    o = join(f"Arm{'R' if side > 0 else 'L'}_{'Fist' if pose == 'fist' else 'Open'}", parts)
    # melt it into one smooth skin (the open hand finer, so its fingers stay apart)
    smooth_fuse(o, 0.0026 if pose == 'fist' else 0.002, smooth=0.6, reps=6, ratio=0.16 if pose == 'fist' else 0.12)
    # knuckle creases and nails would be lost in the melt: the fist gets soft knuckle bumps on top
    return o


def build_arms():
    reset()
    skinm = mat('Skin', '#eda57c', 0.58)
    for side in (1, -1):
        for pose in ('fist', 'open'):
            o = hand_parts(side, pose, skinm)
            o.location = (0, 0, 0)
    export('arms.glb')


# ---------------------------------------------------------------- the props: obstacles, lights, doors, the exit frame
def build_props():
    reset()
    metal = mat('Metal', '#a9aab0', 0.35, 0.8)
    dark = mat('DarkMetal', '#3b3d42', 0.45, 0.6)
    lightm = mat('LightPanel', '#fff7e6', 0.3, emit='#fff1d6', strength=4)
    wood = mat('DeskWood', '#7a4f30', 0.6)
    woodDark = mat('DeskWoodDark', '#4a2f1c', 0.65)
    trim = mat('Trim', '#efe2c4', 0.5)
    card = mat('Cardboard', '#b58a55', 0.85)
    tape = mat('Tape', '#c9b78a', 0.5)
    brass = mat('Brass', '#d4a64a', 0.3, 0.9)
    cloth = mat('Cloth', '#f4f1ea', 0.85)
    hazard = mat('Hazard', '#f2c21b', 0.5)
    hazard2 = mat('HazardDark', '#1c1c1c', 0.5)
    W = 4.6

    # a recessed ceiling light: a frame and a softly glowing panel (1.2 x 0.6 m)
    join('Light', [box('LFrame', (1.26, 0.66, 0.04), (0, 0, 0), trim, bevel=0.01),
                   box('LGlow', (1.16, 0.56, 0.02), (0, 0, -0.025), lightm, bevel=0.0)])

    # an office desk knocked on its side (jump it)
    d = [box('DeskTop', (1.6, 0.06, 0.88), (0, 0.0, 0.44), wood, bevel=0.01),
         box('DeskSideL', (0.06, 0.7, 0.86), (-0.77, -0.35, 0.43), woodDark, bevel=0.01),
         box('DeskSideR', (0.06, 0.7, 0.86), (0.77, -0.35, 0.43), woodDark, bevel=0.01),
         box('DeskBack', (1.5, 0.02, 0.6), (0, -0.68, 0.5), woodDark, bevel=0.0),
         box('DeskDrawer', (0.5, 0.66, 0.24), (0.48, -0.36, 0.2), wood, bevel=0.01)]
    join('Desk', d)
    # a pile of boxes (jump it)
    b = []
    for (x, y, z, sz, a) in ((-0.5, 0, 0.3, 0.6, 0.1), (0.15, 0.05, 0.27, 0.54, -0.2), (0.7, -0.05, 0.25, 0.5, 0.3), (-0.2, 0.02, 0.78, 0.38, 0.4), (0.45, 0, 0.7, 0.36, -0.1)):
        b.append(box('Box', (sz, sz, sz), (x, y, z), card, bevel=0.015, rot=(0, 0, a)))
        b.append(box('BoxTape', (sz + 0.004, 0.08, sz + 0.004), (x, y, z), tape, bevel=0.0, rot=(0, 0, a)))
    join('Boxes', b)
    # a room-service trolley with a white cloth (jump it): 0.85 m high, 1.4 m long, across the corridor
    t = [box('CartTop', (1.4, 0.7, 0.05), (0, 0, 0.82), cloth, bevel=0.01),
         box('CartCloth', (1.42, 0.72, 0.45), (0, 0, 0.6), cloth, bevel=0.02),
         box('CartShelf', (1.3, 0.6, 0.03), (0, 0, 0.18), metal, bevel=0.005)]
    for (x, y) in ((-0.65, -0.3), (0.65, -0.3), (-0.65, 0.3), (0.65, 0.3)):
        t.append(cyl('CartLeg', 0.015, 0.8, (x, y, 0.45), metal, verts=8))
        t.append(cyl('CartWheel', 0.045, 0.03, (x, y, 0.045), dark, rot=(0, math.pi / 2, 0), verts=14))
    t.append(sphere('Cloche', 0.16, (0.3, 0, 0.86), metal, segs=20, rings=10, scale=(1, 1, 0.7)))
    t.append(cyl('Plate', 0.18, 0.012, (-0.35, 0.05, 0.85), cloth, verts=20))
    join('Cart', t)

    # a roller shutter pulled half down (slide under): side rails, the roll box at the top, slats down to
    # 1.15 m, and a hazard-striped bottom bar. As wide as the corridor, 4.2 m high.
    HT = 4.2
    sh = [box('ShRailL', (0.12, 0.16, HT), (-W / 2 + 0.06, 0, HT / 2), dark, bevel=0.01),
          box('ShRailR', (0.12, 0.16, HT), (W / 2 - 0.06, 0, HT / 2), dark, bevel=0.01),
          box('ShBox', (W, 0.36, 0.42), (0, 0.06, HT - 0.21), dark, bevel=0.02)]
    z = HT - 0.42
    k = 0
    while z > 1.32:
        sh.append(box('ShSlat', (W - 0.2, 0.05, 0.11), (0, 0, z - 0.055), metal, bevel=0.02, segs=2))
        z -= 0.115; k += 1
    for i in range(12):                                   # the striped bottom bar
        sh.append(box('ShBar', ((W - 0.2) / 12, 0.07, 0.16), (-(W - 0.2) / 2 + (i + 0.5) * (W - 0.2) / 12, 0, 1.23), hazard if i % 2 else hazard2, bevel=0.0))
    join('Shutter', sh)
    # a long light bar hanging low on two chains (slide under): bottom at 1.15 m
    lb = [box('LBHousing', (3.6, 0.22, 0.1), (0, 0, 1.25), metal, bevel=0.02),
          box('LBGlow', (3.5, 0.16, 0.02), (0, 0, 1.195), lightm, bevel=0.0)]
    for x in (-1.5, 1.5):
        for zc in range(14):
            lb.append(torus('Chain', 0.025, 0.006, (x, 0, 1.33 + zc * 0.2), dark, rot=(0, (zc % 2) * math.pi / 2, 0), maj=10, mi=5))
    join('LampBar', lb)
    # a metal pole (rows of them to weave through)
    join('Pole', [cyl('PoleBody', 0.07, HT, (0, 0, HT / 2), metal, verts=20),
                  cyl('PoleFoot', 0.16, 0.05, (0, 0, 0.025), dark, verts=20),
                  cyl('PoleTop', 0.16, 0.05, (0, 0, HT - 0.025), dark, verts=20),
                  cyl('PoleBand', 0.075, 0.25, (0, 0, 1.0), hazard, verts=20)])
    # a hotel room door (on the walls, for looks): panelled wood, a cream frame, a brass handle and number plate
    rd = [box('RDDoor', (1.0, 0.06, 2.3), (0, 0, 1.15), wood, bevel=0.01)]
    for (x, z, w, h) in ((-0.22, 1.7, 0.36, 0.8), (0.22, 1.7, 0.36, 0.8), (-0.22, 0.6, 0.36, 0.8), (0.22, 0.6, 0.36, 0.8)):
        rd.append(box('RDPanel', (w, 0.02, h), (x, -0.035, z), woodDark, bevel=0.01))
    rd += [box('RDFrameL', (0.1, 0.1, 2.42), (-0.55, 0, 1.21), trim, bevel=0.01), box('RDFrameR', (0.1, 0.1, 2.42), (0.55, 0, 1.21), trim, bevel=0.01),
           box('RDFrameT', (1.2, 0.1, 0.12), (0, 0, 2.42), trim, bevel=0.01),
           sphere('RDKnob', 0.035, (0.38, -0.07, 1.05), brass, segs=14, rings=8), box('RDPlate', (0.16, 0.02, 0.07), (0, -0.04, 1.95), brass, bevel=0.005)]
    join('RoomDoor', rd)
    # the exit door frame: chunky cream trim round a 1.7 x 2.8 m opening
    join('DoorFrame', [box('FrameL', (0.18, 0.26, 2.95), (-0.94, 0, 1.475), trim, bevel=0.02),
                       box('FrameR', (0.18, 0.26, 2.95), (0.94, 0, 1.475), trim, bevel=0.02),
                       box('FrameT', (2.06, 0.26, 0.2), (0, 0, 2.9), trim, bevel=0.02)])
    # a hand mirror (to look behind you): an oval wooden frame with a brass rim, a turned handle, and the
    # glass (its own object, "MirrorGlass": the game shows the view behind you on it). It faces -Y, the
    # handle's middle is at the origin. 26 cm tall overall.
    frameW = mat('MirrorWood', '#5a3420', 0.45)
    rim = torus('MRim', 0.072, 0.011, (0, 0, 0.16), brass, rot=(math.pi / 2, 0, 0), maj=48, mi=10); rim.scale = (1.0, 1.0, 1.25)
    back = cyl('MBack', 0.08, 0.016, (0, 0.012, 0.16), frameW, rot=(math.pi / 2, 0, 0), verts=40); back.scale = (1.0, 1.25, 1.0)
    neck = sphere('MNeck', 0.016, (0, 0.006, 0.055), brass, segs=14, rings=8)
    handle = tube('MHandle', [(0, 0.006, 0.05), (0, 0.006, -0.02), (0, 0.006, -0.08), (0, 0.006, -0.1)], [(0.011, 0.011), (0.014, 0.014), (0.012, 0.012), (0.016, 0.016)], frameW)
    m = join('HandMirror', [rim, back, neck, handle])
    bpy.ops.mesh.primitive_circle_add(vertices=48, radius=0.07, fill_type='NGON', location=(0, -0.002, 0.16), rotation=(math.pi / 2, 0, 0))
    g = bpy.context.active_object; g.name = 'MirrorGlass'; g.scale = (1.0, 1.25, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    g.data.materials.append(mat('MirrorGlass', '#c8d0d8', 0.05, 0.6))
    join('HandMirror', [m, g])          # (one object; the glass is its own material, "MirrorGlass")
    # ---------------- the office: a rolling office chair, a filing cabinet
    fabric = mat('ChairFabric', '#22262e', 0.85)
    chrome = mat('Chrome', '#d8dde2', 0.12, 1.0)
    oc = [cyl('ChGas', 0.025, 0.32, (0, 0, 0.3), chrome, verts=14),
          box('ChSeat', (0.5, 0.48, 0.09), (0, 0, 0.5), fabric, bevel=0.035, segs=3),
          box('ChBack', (0.46, 0.08, 0.55), (0, 0.24, 0.86), fabric, bevel=0.035, segs=3),
          box('ChBackBar', (0.05, 0.05, 0.3), (0, 0.25, 0.5), dark, bevel=0.01)]
    for sx in (-1, 1):
        oc.append(box('ChArm', (0.05, 0.3, 0.04), (sx * 0.27, 0.02, 0.68), dark, bevel=0.012))
        oc.append(box('ChArmPost', (0.035, 0.035, 0.16), (sx * 0.27, 0.08, 0.6), dark, bevel=0.008))
    for k in range(5):                                   # the five-star base on casters
        a = k / 5 * math.tau
        oc.append(box('ChLeg', (0.05, 0.3, 0.04), (math.sin(a) * 0.15, math.cos(a) * 0.15, 0.1), dark, bevel=0.01, rot=(0, 0, -a)))
        oc.append(sphere('ChCaster', 0.035, (math.sin(a) * 0.29, math.cos(a) * 0.29, 0.04), dark, segs=12, rings=6))
    join('OfficeChair', oc)
    fc = [box('FCBody', (0.48, 0.6, 1.3), (0, 0, 0.65), mat('FileGrey', '#9aa0a6', 0.45, 0.5), bevel=0.01)]
    for k in range(4):
        fc.append(box('FCDrawer', (0.44, 0.02, 0.29), (0, -0.305, 0.17 + k * 0.315), mat('FileGrey2', '#b1b6bb', 0.4, 0.5), bevel=0.005))
        fc.append(box('FCHandle', (0.12, 0.03, 0.02), (0, -0.325, 0.25 + k * 0.315), chrome, bevel=0.004))
    join('FilingCabinet', fc)

    # ---------------- the warehouse: a wooden crate, a storage rack
    plank = mat('CratePlank', '#a67c4a', 0.8)
    plank2 = mat('CratePlankDark', '#7e5a32', 0.85)
    cr = [box('CrBody', (0.98, 0.98, 0.98), (0, 0, 0.49), plank, bevel=0.01)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            cr.append(box('CrEdge', (0.1, 0.1, 1.0), (sx * 0.46, sy * 0.46, 0.5), plank2, bevel=0.008))
    for face in (-1, 1):
        cr.append(box('CrBrace', (0.12, 0.03, 1.2), (0, face * 0.5, 0.5), plank2, bevel=0.006, rot=(0, math.radians(45), 0)))
        cr.append(box('CrBrace2', (0.03, 0.12, 1.2), (face * 0.5, 0, 0.5), plank2, bevel=0.006, rot=(math.radians(45), 0, 0)))
    join('Crate', cr)
    orange = mat('RackOrange', '#e06a1b', 0.5, 0.3)
    rk = []
    for x in (-1.2, 0, 1.2):
        rk.append(box('RkUp', (0.08, 0.5, 2.8), (x, 0, 1.4), mat('RackBlue', '#2b5aa8', 0.5, 0.3), bevel=0.005))
    for z in (0.15, 1.15, 2.15):
        for y in (-0.22, 0.22):
            rk.append(box('RkBeam', (2.5, 0.06, 0.1), (0, y, z), orange, bevel=0.005))
        for x in (-0.65, 0.6):
            sz = random.uniform(0.5, 0.75)
            rk.append(box('RkBox', (sz * 1.3, 0.42, sz), (x, 0, z + 0.06 + sz / 2), card, bevel=0.01))
    join('Rack', rk)

    # ---------------- the library: a bookshelf (on the walls), a wide one that topples, piles of books, a beam with a chandelier
    shelfWood = mat('ShelfWood', '#5b3a22', 0.6)
    bookCols = [mat(f'Book{k}', c, 0.7) for k, c in enumerate(('#7a1f1f', '#1f3f7a', '#2f6a2f', '#8a6a1f', '#4a2a5a', '#b8a888', '#2a2a2a'))]
    def shelf(name, w, h, d):
        parts = [box(name + 'Back', (w, 0.03, h), (0, d / 2 - 0.015, h / 2), shelfWood, bevel=0.0)]
        for sx in (-1, 1):
            parts.append(box(name + 'Side', (0.05, d, h), (sx * (w / 2 - 0.025), 0, h / 2), shelfWood, bevel=0.008))
        n = int(h / 0.42)
        for k in range(n + 1):
            z = 0.04 + k * (h - 0.08) / n
            parts.append(box(name + 'Board', (w, d, 0.04), (0, 0, z), shelfWood, bevel=0.005))
            if k < n:
                x = -w / 2 + 0.07
                while x < w / 2 - 0.12:
                    bw = random.uniform(0.03, 0.07); bh = random.uniform(0.24, 0.34)
                    parts.append(box(name + 'Book', (bw, d * 0.8, bh), (x + bw / 2, -0.02, z + 0.02 + bh / 2), random.choice(bookCols), bevel=0.0))
                    x += bw + 0.004
        return join(name, parts)
    shelf('Bookshelf', 1.2, 2.3, 0.36)
    shelf('BigShelf', 4.3, 2.2, 0.42)
    bp = []
    for (x, n) in ((-1.5, 9), (-0.5, 11), (0.5, 10), (1.5, 9)):
        z = 0
        for k in range(n):
            bw, bd, bh = random.uniform(0.32, 0.45), random.uniform(0.24, 0.32), random.uniform(0.05, 0.1)
            bp.append(box('PileBook', (bw, bd, bh), (x + random.uniform(-0.08, 0.08), random.uniform(-0.05, 0.05), z + bh / 2), random.choice(bookCols), bevel=0.004, rot=(0, 0, random.uniform(-0.3, 0.3))))
            z += bh
    join('BookPiles', bp)
    ch = [box('BeamWood', (4.6, 0.24, 0.24), (0, 0, 1.3), shelfWood, bevel=0.02),
          cyl('ChandRod', 0.015, 0.25, (0, 0, 1.06), brass, verts=8),
          torus('ChandRing', 0.36, 0.025, (0, 0, 0.92), brass, maj=32, mi=8),
          sphere('ChandHub', 0.07, (0, 0, 0.92), brass, segs=14, rings=8)]
    for k in range(8):
        a = k / 8 * math.tau
        ch.append(cyl('Candle', 0.018, 0.12, (math.cos(a) * 0.36, math.sin(a) * 0.36, 1.0), cloth, verts=8))
        ch.append(sphere('Flame', 0.016, (math.cos(a) * 0.36, math.sin(a) * 0.36, 1.08), mat('Flame', '#ffb84a', 0.3, emit='#ffaa33', strength=6), segs=8, rings=4))
    for x in (-1.6, 1.6):
        ch.append(sphere('BeamLamp', 0.09, (x, 0, 1.1), mat('Flame2', '#fff1c8', 0.3, emit='#ffe2a0', strength=4), segs=12, rings=6))
    join('ChandBeam', ch)

    # ---------------- the pool rooms: a ladder and a life ring (on the walls)
    pl = []
    for sx in (-0.22, 0.22):
        pl.append(tube('LadRail', [(sx, -0.25, -0.6), (sx, 0, -0.2), (sx, 0.02, 0.6), (sx, -0.18, 0.95), (sx, -0.3, 0.8)], [(0.022, 0.022)] * 5, chrome))
    for z in (-0.4, -0.1, 0.2):
        pl.append(box('LadStep', (0.44, 0.12, 0.03), (0, 0.0, z), chrome, bevel=0.01))
    join('PoolLadder', pl)
    rr = mat('RingRed', '#e8302a', 0.5); rw = mat('RingWhite', '#f4f4f4', 0.5)
    ring = torus('LifeRing', 0.25, 0.07, (0, 0, 1.6), rr, rot=(math.pi / 2, 0, 0), maj=32, mi=12)
    ring.data.materials.append(rw)
    for f in ring.data.polygons:
        a = math.atan2(f.center.z - 1.6, f.center.x)
        f.material_index = int((a + math.pi) / (math.pi / 2)) % 2
    join('LifeRing', [ring])

    # every prop turns round (and is placed by) the floor point under it: move each origin to (0, 0, 0)
    bpy.context.view_layer.update()
    for o in bpy.context.scene.objects:
        if o.type == 'MESH' and o.parent is None:
            o.data.transform(o.matrix_world)
            o.matrix_world = Matrix.Identity(4)
    export('props.glb')


for fn in (build_spider, build_arms, build_props):
    fn()
print('done')
