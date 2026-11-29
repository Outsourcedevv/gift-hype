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
def hand_parts(side, pose, skinm, nail, sleeve):
    """One arm, palm down, fingers forward along +Y, the elbow at the origin. side 1 = right hand
    (thumb on -X), -1 = left (mirrored). pose 'fist' (running) or 'open' (touching a wall / sliding)."""
    m = -side                                         # which way the thumb is (x sign)
    X = lambda x: x * side                            # mirror for the left hand
    parts = []
    # forearm: round at the elbow, flatter and narrower at the wrist
    parts.append(tube('Forearm', [(0, -0.1, -0.012), (0, 0.04, 0.0), (X(0.002), 0.16, 0.004), (X(0.004), 0.268, 0.0)],
                      [(0.05, 0.046), (0.049, 0.043), (0.039, 0.031), (0.03, 0.02)], skinm, subdiv=3))
    # the wrist bone bump on the little-finger side
    parts.append(sphere('WristBone', 0.011, (X(0.027), 0.262, 0.006), skinm, segs=12, rings=8))
    # sleeve: a dark hoodie sleeve pushed up to mid forearm, with a ribbed cuff
    parts.append(tube('Sleeve', [(0, -0.16, -0.014), (0, -0.04, -0.006), (0, 0.075, 0.0)], [(0.062, 0.058), (0.06, 0.055), (0.056, 0.05)], sleeve, subdiv=2))
    for k in range(3):
        parts.append(torus('Cuff', 0.056 - k * 0.001, 0.007, (0, 0.06 + k * 0.012, 0.0), sleeve, rot=(math.pi / 2, 0, 0), maj=28, mi=8))
    # palm: a soft rounded block, a touch thicker on the thumb side
    palm = box('Palm', (0.08, 0.092, 0.03), (X(0.0), 0.316, -0.004), skinm, bevel=0.013, segs=3)
    sub = palm.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 1
    parts.append(palm)
    parts.append(sphere('ThumbPad', 0.022, (X(-0.026), 0.296, -0.012), skinm, segs=16, rings=10, scale=(1.0, 1.4, 0.75)))
    fingers = [(-0.028, 0.0098, 1.0), (-0.0093, 0.0102, 1.08), (0.0095, 0.0096, 1.02), (0.027, 0.0085, 0.82)]   # index..little: x, radius, length
    for k, (fx, r, ln) in enumerate(fingers):
        x = X(fx)
        if pose == 'fist':
            # knuckle, bent straight down, then back under the palm, the tip tucked into it
            pts = [(x, 0.356, 0.004), (x, 0.371, -0.012), (X(fx * 1.02), 0.374 + 0.004 * ln, -0.036 * ln), (X(fx * 1.02), 0.352, -0.047), (X(fx * 1.0), 0.334, -0.036)]
            rr = [(r * 1.06, r), (r, r * 0.95), (r * 0.95, r * 0.9), (r * 0.9, r * 0.85), (r * 0.8, r * 0.75)]
            parts.append(sphere('Knuckle', r * 1.02, (x, 0.358, 0.012), skinm, segs=14, rings=8, scale=(1, 1, 0.8)))
        else:
            sp = 1 + 0.18 * (k - 1.5) / 1.5 * 0.0
            L1, L2, L3 = 0.044 * ln, 0.027 * ln, 0.022 * ln
            dx = X(fx * 0.22)
            pts = [(x, 0.356, 0.004), (x + dx * 0.5, 0.356 + L1, 0.004), (x + dx * 0.8, 0.356 + L1 + L2, -0.001), (x + dx, 0.356 + L1 + L2 + L3, -0.008)]
            rr = [(r * 1.05, r * 0.95), (r, r * 0.9), (r * 0.92, r * 0.82), (r * 0.78, r * 0.68)]
            parts.append(sphere('Nail', r * 0.68, (pts[-1][0], pts[-1][1] - 0.006, pts[-1][2] + r * 0.62), nail, segs=10, rings=6, scale=(1, 1.4, 0.3)))
        parts.append(tube('Finger', pts, rr, skinm, subdiv=2))
    # thumb
    if pose == 'fist':
        tp = [(X(-0.034), 0.284, -0.014), (X(-0.05), 0.31, -0.026), (X(-0.042), 0.344, -0.044), (X(-0.02), 0.37, -0.05), (X(-0.004), 0.38, -0.046)]
    else:
        tp = [(X(-0.034), 0.284, -0.01), (X(-0.055), 0.31, -0.013), (X(-0.07), 0.336, -0.012), (X(-0.08), 0.357, -0.009), (X(-0.086), 0.372, -0.006)]
    parts.append(tube('Thumb', tp, [(0.016, 0.014), (0.015, 0.013), (0.0135, 0.012), (0.012, 0.0105), (0.0095, 0.0085)], skinm, subdiv=2))
    tip = tp[-1]
    parts.append(sphere('ThumbNail', 0.0075, (tip[0], tip[1] - 0.004, tip[2] + 0.007), nail, segs=10, rings=6, scale=(1, 1.4, 0.35)))
    o = join(f"Arm{'R' if side > 0 else 'L'}_{'Fist' if pose == 'fist' else 'Open'}", parts)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def build_arms():
    reset()
    skinm = mat('Skin', '#d99e7c', 0.52)
    nail = mat('Nail', '#dfae9c', 0.3)
    sleeve = mat('Sleeve', '#2b2d33', 0.85)
    for side in (1, -1):
        for pose in ('fist', 'open'):
            o = hand_parts(side, pose, skinm, nail, sleeve)
            o.location = (0, 0, 0)
    export('arms.glb')


# ---------------------------------------------------------------- the props: obstacles, ceiling lights, the exit door frame
def build_props():
    reset()
    metal = mat('Metal', '#b9b6ad', 0.4, 0.7)
    lightm = mat('LightPanel', '#fffbe8', 0.3, emit='#fff6d2', strength=7)
    wood = mat('DeskWood', '#7a5a3a', 0.65)
    woodDark = mat('DeskWoodDark', '#4d3824', 0.7)
    tileM = mat('CeilTile', '#d9d3c0', 0.9)
    wire = mat('Wire', '#1a1a1a', 0.5)
    trim = mat('Trim', '#d8cfae', 0.55)
    card = mat('Cardboard', '#b58a55', 0.85)
    tape = mat('Tape', '#c9b78a', 0.5)

    # a recessed ceiling light: a metal frame, a glowing diffuser and a louvre grid (1.2 x 0.6 m)
    parts = [box('LFrame', (1.24, 0.64, 0.05), (0, 0, 0), metal, bevel=0.01)]
    parts.append(box('LGlow', (1.16, 0.56, 0.02), (0, 0, -0.03), lightm, bevel=0.0))
    for k in range(-5, 6):
        parts.append(box('LLouvre', (0.012, 0.56, 0.03), (k * 0.1, 0, -0.045), metal, bevel=0.0))
    parts.append(box('LBar', (1.16, 0.012, 0.03), (0, 0, -0.045), metal, bevel=0.0))
    join('Light', parts)

    # an old office desk knocked on its side: jump over it (1 m high)
    d = [box('DeskTop', (1.6, 0.06, 0.9), (0, 0.0, 0.45), wood, bevel=0.01),
         box('DeskSideL', (0.06, 0.7, 0.88), (-0.77, -0.35, 0.44), woodDark, bevel=0.01),
         box('DeskSideR', (0.06, 0.7, 0.88), (0.77, -0.35, 0.44), woodDark, bevel=0.01),
         box('DeskBack', (1.5, 0.02, 0.6), (0, -0.68, 0.5), woodDark, bevel=0.0),
         box('DeskDrawer', (0.5, 0.66, 0.24), (0.48, -0.36, 0.2), wood, bevel=0.01)]
    for z in (0.12, 0.4, 0.68):
        d.append(box('Knob', (0.08, 0.03, 0.02), (0.48, -0.7, z * 0.3 + 0.08), metal, bevel=0.005))
    join('Desk', d)

    # a pile of soggy boxes (another thing to jump)
    b = []
    for (x, y, z, s, a) in ((-0.5, 0, 0.3, 0.6, 0.1), (0.15, 0.05, 0.27, 0.54, -0.2), (0.7, -0.05, 0.25, 0.5, 0.3), (-0.2, 0.02, 0.83, 0.46, 0.4), (0.4, 0, 0.75, 0.42, -0.1)):
        b.append(box('Box', (s, s, s), (x, y, z), card, bevel=0.015, rot=(0, 0, a)))
        b.append(box('BoxTape', (s + 0.004, 0.08, s + 0.004), (x, y, z), tape, bevel=0.0, rot=(0, 0, a)))
    join('Boxes', b)

    # a sagging bit of fallen ceiling: tiles and the grid hanging down to 1.05 m, wires dangling (slide under)
    c = []
    for k in range(-2, 2):
        x = k * 0.62 + 0.31
        c.append(box('SagTile', (0.6, 1.0, 0.025), (x, 0, 1.25 + abs(x) * 0.25), tileM, bevel=0.004, rot=(0, math.atan(0.25) * (1 if x > 0 else -1), 0)))
    c.append(box('SagBeam', (2.8, 0.12, 0.12), (0, 0, 1.14), metal, bevel=0.015))
    # a big broken sheet of ceiling board hanging down in front: obviously something to get under
    drywall = mat('Drywall', '#cfc6ae', 0.9)
    c.append(box('SagBoard', (1.5, 0.05, 0.75), (-0.62, 0.08, 1.52), drywall, bevel=0.01, rot=(0.25, 0.06, 0.03)))
    c.append(box('SagBoard2', (1.25, 0.05, 0.62), (0.75, 0.1, 1.46), drywall, bevel=0.01, rot=(0.32, -0.05, -0.05)))
    for (x, z) in ((-1.2, 1.2), (-0.3, 1.18), (0.4, 1.2), (1.25, 1.17)):
        c.append(box('Shard', (0.1, 0.03, 0.08), (x, 0.0, z), drywall, bevel=0.0, rot=(0.4, 0.3, x)))
    for x in (-1.2, -0.4, 0.5, 1.1):
        c.append(cyl('SagWire', 0.008, 1.6, (x, 0.2, 1.95), wire, verts=6))
    c.append(box('SagLight', (1.1, 0.5, 0.05), (0.3, -0.1, 1.17), metal, bevel=0.01, rot=(0.0, 0.18, 0)))
    c.append(box('SagGlow', (1.0, 0.42, 0.02), (0.3, -0.1, 1.14), mat('LightDead', '#cfcab8', 0.5), bevel=0.0, rot=(0, 0.18, 0)))
    join('Sag', c)

    # the exit door frame: chunky wooden trim round a 1.4 x 2.3 m opening
    f = [box('FrameL', (0.14, 0.2, 2.4), (-0.77, 0, 1.2), trim, bevel=0.015),
         box('FrameR', (0.14, 0.2, 2.4), (0.77, 0, 1.2), trim, bevel=0.015),
         box('FrameT', (1.68, 0.2, 0.16), (0, 0, 2.38), trim, bevel=0.015)]
    join('DoorFrame', f)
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
