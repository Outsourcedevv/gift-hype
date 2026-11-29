# Builds Bubble Wrap's 3D models in Blender and exports them as .glb into public/models.
#   blender -b --python tools/blender/build_bubblewrap.py -- public/models
# Blender is Z-up with the models facing +Y; the glTF export turns that into the game's Y-up, facing -Z.
# Sizes are in metres (a bubble is 0.5 m apart on the sheet; the sheet is 500 m across).
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'public/models'
os.makedirs(OUT, exist_ok=True)
random.seed(7)


# ---------------------------------------------------------------- helpers
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def lin(c):
    c = c / 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def mat(name, hexc, rough=0.5, metal=0.0, emit=None, strength=3.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    h = hexc.lstrip('#')
    rgb = [lin(int(h[i:i + 2], 16)) for i in (0, 2, 4)]
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        e = emit.lstrip('#')
        b.inputs['Emission Color'].default_value = (*[lin(int(e[i:i + 2], 16)) for i in (0, 2, 4)], 1)
        b.inputs['Emission Strength'].default_value = strength
    return m


def finish(o, m=None, bevel=0.0, segs=2, smooth=True, angle=40):
    if m:
        o.data.materials.clear()
        o.data.materials.append(m)
    if bevel:
        mod = o.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = segs
        mod.limit_method = 'ANGLE'
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
        if hasattr(o.data, 'use_auto_smooth'):
            o.data.use_auto_smooth = True
            o.data.auto_smooth_angle = math.radians(angle)
    return o


def apply_mods(o):
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        for mod in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)
    return o


def box(name, size, loc, m=None, bevel=0.02, segs=2, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, m, bevel, segs)


def cyl(name, r, depth, loc, m=None, rot=(0, 0, 0), verts=24, bevel=0.0, r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=loc, rotation=rot, vertices=verts)
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot, vertices=verts)
    o = bpy.context.active_object
    o.name = name
    return finish(o, m, bevel, angle=35)


def sphere(name, r, loc, m=None, segs=16, rings=8, scale=(1, 1, 1), ico=0):
    if ico:
        bpy.ops.mesh.primitive_ico_sphere_add(radius=r, location=loc, subdivisions=ico)
    else:
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=segs, ring_count=rings)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, m)


def torus(name, R, r, loc, m=None, rot=(0, 0, 0), maj=32, mi=10):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot, major_segments=maj, minor_segments=mi)
    o = bpy.context.active_object
    o.name = name
    return finish(o, m)


def text(name, s, loc, size, m, depth=0.05, rot=(math.pi / 2, 0, 0), align='CENTER'):
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = s
    cu.size = size
    cu.extrude = depth
    cu.align_x = align
    cu.align_y = 'CENTER'
    o = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = rot
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        bpy.ops.object.convert(target='MESH')
    o = bpy.context.active_object
    o.data.materials.clear()
    o.data.materials.append(m)
    return o


def revolve(name, profile, m, axis='X', loc=(0, 0, 0), steps=40):
    """A lathe: profile = [(along, radius), ...] turned round the axis."""
    bm = bmesh.new()
    rings = []
    for k in range(steps):
        a = k / steps * math.pi * 2
        ring = []
        for (u, r) in profile:
            if axis == 'X':
                ring.append(bm.verts.new((u, math.cos(a) * r, math.sin(a) * r)))
            else:
                ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, u)))
        rings.append(ring)
    for k in range(steps):
        r0, r1 = rings[k], rings[(k + 1) % steps]
        for i in range(len(profile) - 1):
            bm.faces.new((r0[i], r0[i + 1], r1[i + 1], r1[i]))
    # caps
    for idx in (0, len(profile) - 1):
        if profile[idx][1] > 0.0001:
            f = [rings[k][idx] for k in range(steps)]
            bm.faces.new(f if idx == len(profile) - 1 else list(reversed(f)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.location = loc
    return finish(o, m, angle=50)


def join(name, objs):
    objs = [o for o in objs if o]
    for o in objs:
        apply_mods(o)
    with bpy.context.temp_override(active_object=objs[0], selected_objects=objs, selected_editable_objects=objs, object=objs[0]):
        bpy.ops.object.join()
    o = objs[0]
    o.name = name
    return o


def origin_at(o, point):
    """Moves an object's origin to point (world), keeping the mesh where it is."""
    off = Vector(point) - o.location
    o.data.transform(Matrix.Translation(-off))
    o.location = Vector(point)


def smart_uv(o):
    if o.type != 'MESH' or not o.data.polygons:
        return
    apply_mods(o)
    bpy.context.view_layer.objects.active = o
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')


def meta(name, elems, res=0.006, m=None):
    """A smooth organic shape from metaballs: elems = [(type, (x,y,z), radius, (sx,sy,sz), (rx,ry,rz))]."""
    mb = bpy.data.metaballs.new(name)
    mb.resolution = res
    mb.render_resolution = res
    mb.threshold = 0.6
    for typ, co, rad, size, rot in elems:
        e = mb.elements.new(type=typ)
        e.co = co
        e.radius = rad
        e.stiffness = 2.0
        if size:
            e.size_x, e.size_y, e.size_z = size
        if rot:
            from mathutils import Euler
            e.rotation = Euler(rot).to_quaternion()
    o = bpy.data.objects.new(name, mb)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.update()
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        bpy.ops.object.convert(target='MESH')
    o = bpy.context.active_object
    o.name = name
    return finish(o, m, angle=80)


def export(fname):
    for o in list(bpy.context.scene.objects):
        smart_uv(o)
    for o in bpy.context.scene.objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, fname), export_format='GLB', use_selection=False,
                              export_apply=True, export_yup=True, export_materials='EXPORT', export_cameras=False, export_lights=False)
    print('exported', fname)


# ---------------------------------------------------------------- materials (shared names)
def M():
    return dict(
        yellow=mat('Yellow', '#ffc21a', 0.35), dark=mat('Dark', '#262a31', 0.6), steel=mat('Steel', '#9aa3ad', 0.25, 0.85),
        darksteel=mat('DarkSteel', '#5a626b', 0.35, 0.8), rubber=mat('Rubber', '#141518', 0.9), black=mat('Black', '#0e0f12', 0.5),
        glass=mat('Glass', '#a9e4ff', 0.05, 0.1), light=mat('Lamp', '#fff6d8', 0.2, emit='#fff1c4', strength=6),
        orange=mat('Beacon', '#ff8a1a', 0.3, emit='#ff7a00', strength=8), red=mat('RedLight', '#ff2a2a', 0.3, emit='#ff1a1a', strength=5),
        seat=mat('Seat', '#1f2328', 0.8), chrome=mat('Chrome', '#e6ebf0', 0.08, 1.0),
    )


# ---------------------------------------------------------------- the bubbles
def build_bubbles():
    reset()
    m = mat('Bubble', '#a8d4f7', 0.05)
    # a full bubble: a dome with a soft shoulder, sitting on a little flat collar
    prof = []
    for k in range(9):
        a = k / 8 * math.pi / 2
        prof.append((math.sin(a) * 0.205 * (0.62 + 0.38 * (1 - k / 8) ** 4 * 0), math.cos(a) * 0.205))
    bm = bmesh.new()
    seg, rings = 12, 4
    top = bm.verts.new((0, 0, 0.128))
    ringsv = []
    for i in range(1, rings + 1):
        t = i / rings
        a = t * math.pi / 2
        r = math.sin(a) * 0.2
        z = math.cos(a) * 0.128 + 0.004
        ringsv.append([bm.verts.new((math.cos(s / seg * math.tau) * r, math.sin(s / seg * math.tau) * r, z)) for s in range(seg)])
    collar = [bm.verts.new((math.cos(s / seg * math.tau) * 0.228, math.sin(s / seg * math.tau) * 0.228, 0.0)) for s in range(seg)]
    ringsv.append(collar)
    for s in range(seg):
        bm.faces.new((top, ringsv[0][s], ringsv[0][(s + 1) % seg]))
    for i in range(len(ringsv) - 1):
        for s in range(seg):
            bm.faces.new((ringsv[i][s], ringsv[i + 1][s], ringsv[i + 1][(s + 1) % seg], ringsv[i][(s + 1) % seg]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('Bubble'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('Bubble', me); bpy.context.collection.objects.link(o); finish(o, m, angle=80)
    # a popped one: flattened and torn open, with little flaps of plastic and a dark crease line
    bm = bmesh.new()
    seg = 16
    centre = bm.verts.new((0, 0, 0.004))
    inner, outer = [], []
    for k in range(seg):
        a = k / seg * math.tau
        ri = 0.06 + random.random() * 0.03
        inner.append(bm.verts.new((math.cos(a) * ri, math.sin(a) * ri, 0.002)))
        ro = 0.15 + random.random() * 0.06 + (0.03 if k % 3 == 0 else 0)      # jagged torn edge
        outer.append(bm.verts.new((math.cos(a) * ro, math.sin(a) * ro, 0.006 + random.random() * 0.02)))
    for k in range(seg):
        bm.faces.new((centre, inner[k], inner[(k + 1) % seg]))
        bm.faces.new((inner[k], outer[k], outer[(k + 1) % seg], inner[(k + 1) % seg]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('Popped'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('Popped', me); bpy.context.collection.objects.link(o); finish(o, mat('Popped', '#8d99a4', 0.9), smooth=False)
    export('bubbles.glb')


# ---------------------------------------------------------------- skin: smooth limbs from a stick skeleton
def skinned(name, points, edges, radii, m, subdiv=2, root=0):
    """points: [(x,y,z)], edges: [(a,b)], radii: [(rx, rz)] per point. Blender wraps the sticks in skin and smooths it."""
    me = bpy.data.meshes.new(name)
    me.from_pydata(points, edges, [])
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    sk = o.modifiers.new('skin', 'SKIN')
    sk.use_smooth_shade = True
    sk.branch_smoothing = 0.6
    for i, r in enumerate(radii):
        v = me.skin_vertices[0].data[i]
        v.radius = r
        v.use_root = (i == root)
    sub = o.modifiers.new('sub', 'SUBSURF')
    sub.levels = subdiv
    sub.render_levels = subdiv
    apply_mods(o)
    return finish(o, m, angle=80)


# ---------------------------------------------------------------- the needle (first person: it pops one bubble at a time)
def build_needle():
    """A big shiny sewing needle pointing forward (+Y), with an eye (a real hole) and red thread through it."""
    reset()
    steel, thread = mat('NeedleSteel', '#dfe5ec', 0.12, 1.0), mat('Thread', '#e8283c', 0.7)
    # the shaft: a long thin body tapering to a sharp point
    prof = [(-0.2, 0.0), (-0.2, 0.0085), (-0.19, 0.0105), (0.12, 0.0105), (0.17, 0.0075), (0.205, 0.0025), (0.215, 0.0)]
    shaft = revolve('Shaft', prof, steel, 'X', (0, 0, 0), steps=24)
    shaft.rotation_euler = (0, 0, math.pi / 2)            # along +Y, point forward
    apply_mods(shaft)
    with bpy.context.temp_override(object=shaft, active_object=shaft, selected_objects=[shaft], selected_editable_objects=[shaft]):
        bpy.ops.object.transform_apply(rotation=True)
    # the eye: a flattened end with a long slot through it
    eye = cyl('Eye', 0.016, 0.006, (0, -0.205, 0), steel, rot=(0, math.pi / 2, 0), verts=32)
    eye.scale = (1, 0.42, 2.2); eye.location = (0, -0.215, 0)
    with bpy.context.temp_override(object=eye, active_object=eye, selected_objects=[eye], selected_editable_objects=[eye]):
        bpy.ops.object.transform_apply(scale=True)
    slot = cyl('Slot', 0.0055, 0.05, (0, -0.215, 0), None, rot=(0, math.pi / 2, 0), verts=16)
    slot.scale = (1, 1, 3.4)
    with bpy.context.temp_override(object=slot, active_object=slot, selected_objects=[slot], selected_editable_objects=[slot]):
        bpy.ops.object.transform_apply(scale=True)
    bo = eye.modifiers.new('hole', 'BOOLEAN'); bo.operation = 'DIFFERENCE'; bo.object = slot; bo.solver = 'EXACT'
    apply_mods(eye)
    bpy.data.objects.remove(slot)
    needle = join('Needle', [shaft, eye])
    for pg in needle.data.polygons:
        pg.use_smooth = True
    # red thread: through the eye, looping round and trailing back
    cu = bpy.data.curves.new('Thread', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.0028; cu.bevel_resolution = 3
    sp = cu.splines.new('BEZIER')
    pts = [(0.02, -0.2, 0.012), (0, -0.215, 0), (-0.03, -0.225, -0.02), (-0.06, -0.27, -0.07), (-0.02, -0.33, -0.12), (0.03, -0.37, -0.16)]
    sp.bezier_points.add(len(pts) - 1)
    for bp, co in zip(sp.bezier_points, pts):
        bp.co = co; bp.handle_left_type = bp.handle_right_type = 'AUTO'
    th = bpy.data.objects.new('Thread', cu); bpy.context.collection.objects.link(th)
    bpy.context.view_layer.objects.active = th; th.select_set(True)
    with bpy.context.temp_override(object=th, active_object=th, selected_objects=[th], selected_editable_objects=[th]):
        bpy.ops.object.convert(target='MESH')
    th = bpy.context.active_object; th.data.materials.clear(); th.data.materials.append(thread)
    export('needle.glb')


# ---------------------------------------------------------------- boots
def build_boots():
    """Chunky high-top sneakers: a smooth skinned upper (foot and ankle in one piece), a thick sole with tread,
    a toe cap, laces across the top and a collar."""
    reset()
    pink, white, lace, dark, pinkD = mat('BootPink', '#ff4f8b', 0.5), mat('BootWhite', '#f4f4f6', 0.55), mat('Lace', '#ffffff', 0.7), mat('BootDark', '#3a1222', 0.7), mat('BootPinkDark', '#c92a62', 0.6)
    for side, nm in ((-1, 'BootL'), (1, 'BootR')):
        x = side * 0.13
        pts = [(x, 0.17, 0.06), (x, 0.09, 0.07), (x, 0.0, 0.08), (x, -0.06, 0.09), (x, -0.06, 0.16), (x, -0.055, 0.22)]
        rad = [(0.058, 0.04), (0.062, 0.052), (0.062, 0.062), (0.058, 0.058), (0.056, 0.056), (0.058, 0.058)]
        up = skinned(nm + 'Upper', pts, [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5)], rad, pink, subdiv=2, root=3)
        parts = [up]
        parts.append(box('Sole', (0.135, 0.34, 0.04), (x, 0.055, 0.02), white, bevel=0.018, segs=4))
        for k in range(9):
            parts.append(box(f'Tread{k}', (0.12, 0.012, 0.008), (x, -0.09 + k * 0.035, 0.002), dark, bevel=0.002, segs=1))
        parts.append(sphere('ToeCap', 0.062, (x, 0.18, 0.05), white, segs=24, rings=12, scale=(1.0, 0.75, 0.62)))
        parts.append(torus('Collar', 0.05, 0.011, (x, -0.055, 0.228), white, maj=28, mi=10))
        parts.append(box('Tongue', (0.05, 0.03, 0.1), (x, 0.0, 0.2), pinkD, bevel=0.012, segs=3, rot=(-0.25, 0, 0)))
        for k in range(5):
            y = 0.11 - k * 0.032
            zt = 0.114 + (0.11 - y) * 0.2
            parts.append(cyl(f'Lace{k}', 0.0045, 0.062, (x, y, zt), lace, rot=(0, math.pi / 2, 0), verts=10))
        parts.append(box('Heel', (0.11, 0.03, 0.08), (x, -0.118, 0.08), white, bevel=0.012, segs=3))
        parts.append(sphere('Badge', 0.022, (x + side * 0.056, -0.06, 0.17), white, segs=16, rings=8, scale=(0.3, 1, 1)))
        b = join(nm, parts)
        origin_at(b, (x, 0, 0))
    export('boots.glb')


# ---------------------------------------------------------------- rolling pin
def build_pin():
    reset()
    wood, dark = mat('Wood', '#e2ad72', 0.45), mat('WoodDark', '#9a5a2a', 0.5)
    prof = [(-0.7, 0.0), (-0.7, 0.085), (-0.69, 0.097), (-0.66, 0.1), (0.66, 0.1), (0.69, 0.097), (0.7, 0.085), (0.7, 0.0)]
    body = revolve('Drum', prof, wood, 'X', (0, 0.9, 0.1))
    rings = []
    for u in (-0.5, 0.5):
        rings.append(revolve(f'Band{u}', [(u - 0.02, 0.1005), (u + 0.02, 0.1005)], dark, 'X', (0, 0.9, 0.1)))
    body = join('Drum', [body] + rings)
    for s in (-1, 1):
        h = revolve(f'Handle{s}', [(0, 0.0), (0, 0.03), (0.04, 0.034), (0.2, 0.034), (0.26, 0.042), (0.29, 0.03), (0.3, 0.0)], dark, 'X', (s * 0.7, 0.9, 0.1))
        if s < 0:
            h.scale = (-1, 1, 1)
            bpy.context.view_layer.objects.active = h
            with bpy.context.temp_override(object=h, active_object=h, selected_objects=[h], selected_editable_objects=[h]):
                bpy.ops.object.transform_apply(scale=True)
    export('pin.glb')


# ---------------------------------------------------------------- lawn roller
def build_roller():
    reset()
    m = M()
    green, greenD = mat('RollerGreen', '#3cc46a', 0.35), mat('RollerGreenDark', '#1f7a3e', 0.45)
    cy, cz = 1.7, 0.33
    prof = [(-1.26, 0.0), (-1.26, 0.25), (-1.25, 0.31), (-1.22, 0.33), (1.22, 0.33), (1.25, 0.31), (1.26, 0.25), (1.26, 0.0)]
    drum = revolve('Drum', prof, green, 'X', (0, cy, cz))
    bands = [revolve(f'B{k}', [(-1.0 + k * 0.5 - 0.03, 0.332), (-1.0 + k * 0.5 + 0.03, 0.332)], greenD, 'X', (0, cy, cz)) for k in range(5)]
    caps = [cyl(f'Cap{s}', 0.12, 0.04, (s * 1.28, cy, cz), m['darksteel'], rot=(0, math.pi / 2, 0), verts=20) for s in (-1, 1)]
    drum = join('Drum', [drum] + bands + caps)
    # the frame: side plates, arms back to a crossbar, the handle up to your hands
    parts = []
    for s in (-1, 1):
        parts.append(box(f'Plate{s}', (0.03, 0.22, 0.22), (s * 1.33, cy, cz), m['darksteel'], bevel=0.01))
        a = Vector((s * 1.33, cy - 0.08, cz + 0.05)); b = Vector((s * 0.25, cy - 0.6, cz + 0.12))
        d = b - a
        parts.append(cyl(f'Arm{s}', 0.022, d.length, (a + b) / 2, m['darksteel'], rot=Vector((0, 0, 1)).rotation_difference(d).to_euler(), verts=10))
    parts.append(cyl('Cross', 0.025, 0.55, (0, cy - 0.6, cz + 0.12), m['darksteel'], rot=(0, math.pi / 2, 0), verts=10))
    a = Vector((0, cy - 0.6, cz + 0.12)); b = Vector((0, 0.42, 1.0))
    d = b - a
    parts.append(cyl('Handle', 0.022, d.length, (a + b) / 2, m['darksteel'], rot=Vector((0, 0, 1)).rotation_difference(d).to_euler(), verts=10))
    parts.append(cyl('Grip', 0.03, 0.55, (0, 0.42, 1.0), m['rubber'], rot=(0, math.pi / 2, 0), verts=14, bevel=0.01))
    parts.append(box('Scraper', (2.5, 0.03, 0.05), (0, cy + 0.36, cz - 0.15), m['darksteel'], bevel=0.008))
    join('Frame', parts)
    export('roller.glb')


# ---------------------------------------------------------------- the steamroller
def build_steamroller():
    reset()
    m = M()
    Y, D, S = m['yellow'], m['dark'], m['steel']
    stripeY, stripeB = mat('StripeY', '#ffd21a', 0.4), mat('StripeB', '#111111', 0.5)
    body = []
    # chassis and articulation joint
    body.append(box('Chassis', (1.5, 4.8, 0.45), (0, -0.4, 0.85), D, bevel=0.04))
    body.append(cyl('Joint', 0.28, 0.7, (0, 0.55, 1.05), m['darksteel'], verts=20, bevel=0.02))
    # front: hood with grille, headlights and vents
    # (low, so from the cab you see the drum and the bubbles right in front of it)
    body.append(box('Hood', (2.2, 1.9, 0.7), (0, 1.3, 1.2), Y, bevel=0.09, segs=3))
    body.append(box('HoodTop', (1.9, 1.6, 0.06), (0, 1.25, 1.57), Y, bevel=0.03))
    body.append(box('Grille', (1.7, 0.06, 0.36), (0, 2.27, 1.16), D, bevel=0.02))
    for k in range(6):
        body.append(box(f'Slat{k}', (1.6, 0.04, 0.025), (0, 2.31, 1.02 + k * 0.055), m['darksteel'], bevel=0.005))
    for s in (-1, 1):
        body.append(cyl(f'Headlight{s}', 0.1, 0.08, (s * 0.85, 2.27, 1.42), D, rot=(math.pi / 2, 0, 0), verts=20))
        body.append(cyl(f'Lens{s}', 0.08, 0.02, (s * 0.85, 2.32, 1.42), m['light'], rot=(math.pi / 2, 0, 0), verts=20))
        for k in range(4):
            body.append(box(f'Vent{s}{k}', (0.02, 0.5, 0.04), (s * 1.11, 1.2, 1.05 + k * 0.1), D, bevel=0.005))
    # the frame over the drum, with hazard stripes
    for s in (-1, 1):
        body.append(box(f'YokeArm{s}', (0.28, 2.0, 0.34), (s * 2.95, 2.75, 1.05), Y, bevel=0.05))
        body.append(box(f'YokeDrop{s}', (0.28, 0.4, 0.9), (s * 2.95, 3.6, 1.0), Y, bevel=0.05))
        body.append(box(f'Bearing{s}', (0.32, 0.32, 0.32), (s * 2.95, 3.6, 0.95), m['darksteel'], bevel=0.03))
    # hazard stripes down the frame's arms, and a low bar in front of the drum
    for s in (-1, 1):
        for k in range(5):
            body.append(box(f'Haz{s}{k}', (0.02, 0.36, 0.3), (s * 3.1, 2.0 + k * 0.38, 1.05), stripeB if k % 2 else stripeY, bevel=0.0))
    body.append(box('FrontBar', (6.0, 0.18, 0.18), (0, 4.75, 0.7), Y, bevel=0.03))
    for s in (-1, 1):
        body.append(box(f'FrontBarArm{s}', (0.18, 1.0, 0.18), (s * 2.95, 4.3, 0.8), Y, bevel=0.03))
    body.append(box('Scraper', (5.5, 0.06, 0.12), (0, 4.62, 0.35), m['darksteel'], bevel=0.01))
    # cab: floor, roll cage posts, roof with a beacon, seat, steering, dashboard, mirrors
    body.append(box('CabFloor', (2.6, 2.4, 0.2), (0, -0.6, 1.95), D, bevel=0.03))
    body.append(box('CabStep', (0.5, 0.3, 0.06), (-1.45, -0.3, 1.2), m['darksteel'], bevel=0.01))
    body.append(box('CabStep2', (0.5, 0.3, 0.06), (-1.45, -0.3, 0.75), m['darksteel'], bevel=0.01))
    for (x, y) in ((-1.2, 0.5), (1.2, 0.5), (-1.2, -1.75), (1.2, -1.75)):
        body.append(box(f'Post{x}{y}', (0.11, 0.11, 1.75), (x, y, 2.92), D, bevel=0.02))
    body.append(box('Roof', (2.85, 2.65, 0.14), (0, -0.62, 3.83), Y, bevel=0.06, segs=3))
    body.append(box('RoofLip', (2.6, 2.4, 0.08), (0, -0.62, 3.73), D, bevel=0.02))
    body.append(cyl('BeaconBase', 0.12, 0.06, (0.9, -1.4, 3.93), D, verts=16))
    body.append(cyl('Beacon', 0.1, 0.16, (0.9, -1.4, 4.04), m['orange'], verts=16, bevel=0.02))
    body.append(box('SeatBase', (0.62, 0.55, 0.18), (0, -0.85, 2.2), m['seat'], bevel=0.05, segs=3))
    body.append(box('SeatBack', (0.62, 0.14, 0.62), (0, -1.12, 2.55), m['seat'], bevel=0.05, segs=3))
    body.append(box('Console', (0.8, 0.3, 0.32), (0, 0.15, 2.2), D, bevel=0.04))
    body.append(box('Dash', (0.75, 0.06, 0.18), (0, 0.28, 2.4), m['black'], bevel=0.02, rot=(-0.6, 0, 0)))
    for k, c in enumerate(('#5cf08a', '#ffd84a', '#ff5a5a')):
        body.append(cyl(f'Gauge{k}', 0.03, 0.02, (-0.2 + k * 0.2, 0.31, 2.42), mat(f'Gauge{k}', c, 0.3, emit=c, strength=3), rot=(math.pi / 2 - 0.6, 0, 0), verts=16))
    body.append(cyl('Column', 0.03, 0.4, (0, 0.1, 2.45), m['black'], rot=(-0.6, 0, 0), verts=12))
    body.append(torus('Wheel', 0.18, 0.022, (0, 0.0, 2.62), m['black'], rot=(-0.6, 0, 0), maj=28, mi=8))
    body.append(cyl('Lever', 0.015, 0.25, (0.45, -0.55, 2.42), m['chrome'], verts=8))
    body.append(sphere('Knob', 0.035, (0.45, -0.55, 2.56), mat('KnobRed', '#ee3333', 0.4), segs=10, rings=6))
    for s in (-1, 1):
        body.append(cyl(f'MirArm{s}', 0.015, 0.5, (s * 1.45, 0.5, 3.1), m['black'], rot=(0, math.pi / 2, 0), verts=8))
        body.append(box(f'Mirror{s}', (0.04, 0.18, 0.26), (s * 1.7, 0.5, 3.1), m['black'], bevel=0.02))
        body.append(box(f'MirGlass{s}', (0.01, 0.15, 0.22), (s * 1.68 - s * 0.02, 0.5, 3.1), m['chrome'], bevel=0.0))
    # rear: engine with vents and exhaust, lights, the name on the side
    body.append(box('Engine', (2.5, 2.0, 1.5), (0, -2.75, 1.3), Y, bevel=0.1, segs=3))
    body.append(box('EngineTop', (1.9, 1.4, 0.05), (0, -2.75, 2.07), D, bevel=0.01))
    for k in range(8):
        body.append(box(f'TopSlat{k}', (1.8, 0.05, 0.03), (0, -3.35 + k * 0.17, 2.1), m['darksteel'], bevel=0.005))
    for s in (-1, 1):
        body.append(box(f'Tail{s}', (0.3, 0.05, 0.14), (s * 0.95, -3.77, 1.65), m['red'], bevel=0.01))
    body.append(cyl('Exhaust', 0.075, 1.1, (-0.9, -2.3, 2.6), m['darksteel'], verts=14))
    body.append(cyl('ExhaustCap', 0.09, 0.08, (-0.9, -2.3, 3.18), m['black'], verts=14, rot=(0.3, 0, 0)))
    for s in (-1, 1):
        t = text(f'Name{s}', 'UNBOUND', (s * 1.26, -2.75, 1.35), 0.32, m['black'], depth=0.02, rot=(math.pi / 2, 0, s * math.pi / 2))
        body.append(t)
    join('Body', body)
    # the big drum (spins): rim edges, end plates, bolts
    prof = [(-2.8, 0.0), (-2.8, 0.8), (-2.79, 0.93), (-2.76, 0.95), (2.76, 0.95), (2.79, 0.93), (2.8, 0.8), (2.8, 0.0)]
    drum = revolve('Drum', prof, S, 'X', (0, 3.6, 0.95), steps=56)
    plates = []
    for s in (-1, 1):
        plates.append(cyl(f'Plate{s}', 0.62, 0.05, (s * 2.81, 3.6, 0.95), m['darksteel'], rot=(0, math.pi / 2, 0), verts=32))
        plates.append(cyl(f'Hub{s}', 0.22, 0.12, (s * 2.84, 3.6, 0.95), m['dark'], rot=(0, math.pi / 2, 0), verts=20))
        for k in range(8):
            a = k / 8 * math.tau
            plates.append(cyl(f'Bolt{s}{k}', 0.04, 0.05, (s * 2.84, 3.6 + math.cos(a) * 0.45, 0.95 + math.sin(a) * 0.45), m['chrome'], rot=(0, math.pi / 2, 0), verts=8))
    for k in range(10):
        a = k / 10 * math.tau
        plates.append(box(f'Weld{k}', (5.5, 0.04, 0.03), (0, 3.6 + math.cos(a) * 0.952, 0.95 + math.sin(a) * 0.952), m['darksteel'], bevel=0.0, rot=(a, 0, 0)))
    drum = join('Drum', [drum] + plates)
    origin_at(drum, (0, 3.6, 0.95))
    # back wheels (spin): tyres with tread blocks, yellow rims, wheel nuts
    for s, nm in ((-1, 'WheelL'), (1, 'WheelR')):
        x = s * 1.38
        tyre = revolve(nm, [(-0.28, 0.0), (-0.28, 0.5), (-0.26, 0.7), (-0.2, 0.76), (0.2, 0.76), (0.26, 0.7), (0.28, 0.5), (0.28, 0.0)], m['rubber'], 'X', (x, -2.6, 0.76), steps=40)
        parts = [tyre]
        for k in range(22):
            a = k / 22 * math.tau
            parts.append(box(f'Lug{k}', (0.5, 0.12, 0.05), (x, -2.6 + math.cos(a) * 0.775, 0.76 + math.sin(a) * 0.775), m['rubber'], bevel=0.01, rot=(a + math.pi / 2, 0, 0.35 * s * (1 if k % 2 else -1))))
        parts.append(cyl('Rim', 0.42, 0.58, (x, -2.6, 0.76), Y, rot=(0, math.pi / 2, 0), verts=28))
        parts.append(cyl('Cap', 0.16, 0.6, (x, -2.6, 0.76), m['darksteel'], rot=(0, math.pi / 2, 0), verts=16))
        for k in range(6):
            a = k / 6 * math.tau
            parts.append(cyl(f'Nut{k}', 0.03, 0.62, (x, -2.6 + math.cos(a) * 0.25, 0.76 + math.sin(a) * 0.25), m['chrome'], rot=(0, math.pi / 2, 0), verts=6))
        w = join(nm, parts)
        origin_at(w, (x, -2.6, 0.76))
    export('steamroller.glb')


# ---------------------------------------------------------------- the map round the sheet
def build_map():
    reset()
    m = M()
    H = 250  # half the sheet
    white, wood, grey, gravel = mat('FenceWhite', '#ffffff', 0.5), mat('FenceWood', '#d9c7a3', 0.7), mat('Rim', '#2fa8ff', 0.45), mat('Gravel', '#f0cf8e', 1.0)
    # a raised rim round the sheet, a gravel path, then a white fence
    rim = []
    for (x, y, sx, sy) in ((0, H + 0.3, 2 * H + 1.2, 0.6), (0, -H - 0.3, 2 * H + 1.2, 0.6), (H + 0.3, 0, 0.6, 2 * H), (-H - 0.3, 0, 0.6, 2 * H)):
        rim.append(box('RimPart', (sx, sy, 0.25), (x, y, 0.1), grey, bevel=0.06))
    join('Rim', rim)
    path = []
    for (x, y, sx, sy) in ((0, H + 4.5, 2 * H + 18, 7), (0, -H - 4.5, 2 * H + 18, 7), (H + 4.5, 0, 7, 2 * H), (-H - 4.5, 0, 7, 2 * H)):
        path.append(box('PathPart', (sx, sy, 0.04), (x, y, 0.0), gravel, bevel=0.0))
    join('Path', path)
    fence = []
    F = H + 9
    for side in range(4):
        for k in range(-int(F // 5), int(F // 5) + 1):
            t = k * 5
            x, y = [(t, F), (F, t), (t, -F), (-F, t)][side]
            fence.append(box('Post', (0.16, 0.16, 1.3), (x, y, 0.65), white, bevel=0.0))
        for z in (0.55, 1.05):
            (x, y, sx, sy) = [(0, F, 2 * F, 0.08), (F, 0, 0.08, 2 * F), (0, -F, 2 * F, 0.08), (-F, 0, 0.08, 2 * F)][side]
            fence.append(box('Rail', (sx, sy, 0.12), (x, y, z), white, bevel=0.0))
    join('Fence', fence)

    # the Bubble Wrap Co. factory, at the far end
    brick, roofm, win, door = mat('Brick', '#e8563c', 0.8), mat('FactoryRoof', '#20c7b5', 0.45, 0.1), mat('Window', '#ffe6a8', 0.2, emit='#ffd98a', strength=2.5), mat('Door', '#3c444d', 0.6, 0.4)
    fy = F + 70
    fac = []
    fac.append(box('Hall', (150, 46, 20), (0, fy + 23, 10), brick, bevel=0.3))
    for k in range(10):                                   # sawtooth roof
        x0 = -75 + k * 15 + 7.5
        bpy.ops.mesh.primitive_cone_add(vertices=3, radius1=8.6, depth=46, location=(x0, fy + 23, 20 + 4.3), rotation=(math.pi / 2, 0, 0))
        o = bpy.context.active_object; finish(o, roofm if k % 2 else mat('FactoryRoof2', '#ffc928', 0.45), smooth=False); fac.append(o)
    for row in range(2):
        for k in range(18):
            fac.append(box('Win', (5, 0.3, 3), (-68 + k * 8, fy - 0.1, 5 + row * 7), win, bevel=0.05))
    for k in range(4):
        fac.append(box('Dock', (9, 0.4, 7), (-45 + k * 30, fy - 0.15, 3.5), [mat('DockBlue', '#2f7dff', 0.5, 0.3), mat('DockPink', '#ff4f9a', 0.5, 0.3), mat('DockYellow', '#ffc928', 0.5, 0.3), mat('DockGreen', '#33d17a', 0.5, 0.3)][k], bevel=0.1))
        for z in range(7):
            fac.append(box('DockLine', (9, 0.45, 0.06), (-45 + k * 30, fy - 0.2, 0.6 + z * 0.95), m['darksteel'], bevel=0.0))
    for x in (-55, 55):                                    # chimneys with stripes
        fac.append(cyl('Chimney', 2.4, 36, (x, fy + 38, 18), mat('ChimneyGrey', '#d8d8d8', 0.6), verts=24))
        for z in (30, 33):
            fac.append(cyl('ChimneyBand', 2.45, 1.4, (x, fy + 38, z), mat('ChimneyRed', '#d93b3b', 0.5), verts=24))
    sign = box('SignBoard', (70, 1, 9), (0, fy - 1, 24), mat('SignBlue', '#1f4fd1', 0.4), bevel=0.2)
    fac.append(sign)
    fac.append(text('SignText', 'BUBBLE WRAP CO.', (0, fy - 1.6, 24), 6.2, mat('SignWhite', '#ffffff', 0.3, emit='#ffffff', strength=1.5), depth=0.3))
    join('Factory', fac)
    # a box truck at the dock
    truck = []
    truck.append(box('Trailer', (3.2, 12, 4), (-15, fy - 10, 2.6), mat('TruckWhite', '#f5f5f5', 0.5), bevel=0.1))
    truck.append(box('TruckCab', (3.0, 3.2, 3.2), (-15, fy - 18, 2.0), mat('TruckRed', '#e23b3b', 0.35), bevel=0.25, segs=3))
    truck.append(box('Windshield', (2.6, 0.1, 1.2), (-15, fy - 19.62, 2.7), m['glass'], bevel=0.05))
    truck.append(text('TruckText', 'BUBBLE WRAP', (-13.35, fy - 10, 3.0), 1.2, mat('TruckBlue', '#1f4fd1', 0.4), depth=0.05, rot=(math.pi / 2, 0, math.pi / 2)))
    for (y) in (fy - 17.5, fy - 7, fy - 4.5):
        for s in (-1, 1):
            truck.append(cyl('TruckWheel', 0.55, 0.45, (-15 + s * 1.5, y, 0.55), m['rubber'], rot=(0, math.pi / 2, 0), verts=18))
    join('Truck', truck)

    # giant rolls of bubble wrap, and stacks of cardboard boxes
    rollm, rollEnd, card, tape = mat('RollWrap', '#bfe2ff', 0.15), mat('RollCore', '#b48a5a', 0.7), mat('Cardboard', '#c69a63', 0.85), mat('Tape', '#e9d8a6', 0.4)
    rolls = []
    def roll(x, y, z, rot):
        rolls.append(cyl('Roll', 2.6, 7, (x, y, z), rollm, rot=rot, verts=36, bevel=0.15))
        for s in (-1, 1):
            d = Vector((0, 0, 3.52 * s)); d.rotate(Matrix.Rotation(rot[0], 3, 'X') @ Matrix.Rotation(rot[1], 3, 'Y'))
            for rr in (2.2, 1.6, 1.0):
                rolls.append(torus('RollRing', rr, 0.06, (x + d.x, y + d.y, z + d.z), mat('RollRingM', '#93c7f0', 0.2), rot=rot, maj=36, mi=6))
            rolls.append(cyl('RollCore', 0.5, 0.1, (x + d.x, y + d.y, z + d.z), rollEnd, rot=rot, verts=20))
    for (x, y) in ((-95, fy - 22), (-82, fy - 22), (95, fy - 22)):
        roll(x, y, 2.6, (0, math.pi / 2, 0)); roll(x + 6.5 * 0, y, 7.6, (0, math.pi / 2, 0)) if x != 95 else None
    for (x, y, a) in ((F + 22, 80, 0.3), (F + 22, 95, 0.1), (-F - 22, -60, -0.2), (-F - 24, 120, 0.5), (60, -F - 24, 1.2), (-120, -F - 22, 1.5)):
        roll(x, y, 2.6, (math.pi / 2, 0, 0)) if False else roll(x, y, 2.6, (0, math.pi / 2, a))
    join('Rolls', rolls)
    boxes = []
    def stack(x, y, n):
        for k in range(n):
            w, d, h = random.uniform(1.4, 2.2), random.uniform(1.4, 2.2), random.uniform(1.0, 1.6)
            z = 0
            for j in range(random.randint(1, 4)):
                bx, by = x + random.uniform(-0.2, 0.2) + (k % 3) * 2.4, y + random.uniform(-0.2, 0.2) + (k // 3) * 2.4
                rot = (0, 0, random.uniform(-0.15, 0.15))
                boxes.append(box('Box', (w, d, h), (bx, by, z + h / 2), card, bevel=0.03, segs=1, rot=rot))
                boxes.append(box('Tape', (w + 0.01, 0.18, h + 0.01), (bx, by, z + h / 2), tape, bevel=0.0, rot=rot))
                z += h
    for (x, y, n) in ((-60, fy - 25, 6), (40, fy - 25, 6), (F + 16, -40, 5), (-F - 18, 30, 6), (130, -F - 18, 5), (-40, -F - 16, 4), (F + 15, F - 30, 5)):
        stack(x, y, n)
    join('Boxes', boxes)

    # floodlight towers at the corners
    towers = []
    for (x, y) in ((F + 8, F + 8), (-F - 8, F + 8), (F + 8, -F - 8), (-F - 8, -F - 8)):
        for (dx, dy) in ((-0.8, -0.8), (0.8, -0.8), (-0.8, 0.8), (0.8, 0.8)):
            towers.append(cyl('Leg', 0.12, 30, (x + dx, y + dy, 15), mat('Mast', '#c9ced4', 0.4, 0.7), verts=6))
        for z in range(2, 30, 3):
            towers.append(box('Brace', (1.7, 0.08, 0.08), (x, y - 0.8, z), mat('Mast', '#c9ced4', 0.4, 0.7), bevel=0.0, rot=(0, 0.6 if z % 2 else -0.6, 0)))
            towers.append(box('Brace', (0.08, 1.7, 0.08), (x - 0.8, y, z), mat('Mast', '#c9ced4', 0.4, 0.7), bevel=0.0, rot=(0.6 if z % 2 else -0.6, 0, 0)))
        ang = math.atan2(-y, -x)
        panel = box('LampPanel', (5, 0.5, 3), (x, y, 31), m['dark'], bevel=0.1, rot=(0.5, 0, ang - math.pi / 2))
        towers.append(panel)
        for i in range(4):
            for j in range(2):
                ox, oy = math.cos(ang - math.pi / 2) * (-1.8 + i * 1.2), math.sin(ang - math.pi / 2) * (-1.8 + i * 1.2)
                towers.append(cyl('Lamp', 0.45, 0.2, (x + ox + math.cos(ang) * 0.3, y + oy + math.sin(ang) * 0.3, 30.4 + j * 1.2), m['light'], rot=(0.5 + math.pi / 2, 0, ang - math.pi / 2), verts=16))
    join('Towers', towers)

    # a billboard: POP 1,000,000
    bb = []
    by = -F - 40
    for x in (-14, 14):
        bb.append(box('BBLeg', (0.6, 0.6, 12), (x, by, 6), m['darksteel'], bevel=0.05))
    # (the sheet is towards +Y: the board faces it, the frame is behind)
    bb.append(box('BBFrame', (37.2, 0.8, 13), (0, by - 0.35, 16), mat('BBDark', '#1b2a6b', 0.5), bevel=0.2))
    bb.append(box('BBBoard', (36, 0.6, 12), (0, by + 0.1, 16), mat('BBPink', '#ff3d8b', 0.4), bevel=0.25))
    for k, c in enumerate(('#ffd84a', '#5ee6ff', '#7dff9a')):                 # stripes along the bottom
        bb.append(box('BBStripe', (36, 0.62, 0.7), (0, by + 0.12, 10.6 + k * 0.75), mat(f'BBStripe{k}', c, 0.4), bevel=0.0))
    bb.append(text('BBText', 'POP 1,000,000', (0, by + 0.42, 17.6), 5.4, mat('BBWhite', '#ffffff', 0.3, emit='#ffffff', strength=1.4), depth=0.2, rot=(math.pi / 2, 0, math.pi)))
    bb.append(text('BBSub', 'BUBBLES!', (0, by + 0.42, 13.2), 2.8, mat('BBYellow', '#ffd84a', 0.3, emit='#ffc400', strength=0.6), depth=0.15, rot=(math.pi / 2, 0, math.pi)))
    join('Billboard', bb)

    # ---- the land round it: flat by the fence, then rolling hills, then snowy mountains far away
    def hill_h(x, y):
        r = math.hypot(x, y)
        ramp = max(0.0, min(1.0, (r - 400) / 260))
        ramp = ramp * ramp * (3 - 2 * ramp)
        n = (math.sin(x * 0.012) * math.cos(y * 0.010) * 9 + math.sin(x * 0.031 + y * 0.022) * 4 + math.cos(x * 0.006 - y * 0.008) * 14)
        return ramp * (n + 16 * ramp) + 0.15
    def ring_mesh(name, r0, r1, rings, segs, hfun, colfun, m):
        bm = bmesh.new()
        col = bm.loops.layers.color.new('Col')
        vs = []
        for i in range(rings + 1):
            rr = r0 + (r1 - r0) * (i / rings) ** 1.3
            row = []
            for k in range(segs):
                a2 = k / segs * math.tau
                x, y = math.cos(a2) * rr, math.sin(a2) * rr
                row.append(bm.verts.new((x, y, hfun(x, y))))
            vs.append(row)
        for i in range(rings):
            for k in range(segs):
                f = bm.faces.new((vs[i][k], vs[i][(k + 1) % segs], vs[i + 1][(k + 1) % segs], vs[i + 1][k]))
                for lp in f.loops:
                    lp[col] = colfun(lp.vert.co)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
        # the material takes its colour from the land's own colours (so the export includes them)
        if not any(nd.type == 'VERTEX_COLOR' for nd in m.node_tree.nodes):
            vc = m.node_tree.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
            m.node_tree.links.new(vc.outputs['Color'], m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
        if me.color_attributes:
            me.color_attributes.active_color = me.color_attributes[0]
            me.color_attributes.render_color_index = 0          # the one the export writes out
        return finish(o, m, smooth=True, angle=70)
    def grass_col(co):
        t = max(0.0, min(1.0, co.z / 40))
        v = 0.5 + 0.5 * math.sin(co.x * 0.05) * math.cos(co.y * 0.04)
        g = (0.12 + 0.09 * v - 0.03 * t, 0.43 + 0.12 * v + 0.05 * t, 0.06 + 0.04 * v, 1)
        return g
    white = mat('Land', '#ffffff', 1.0)                 # (coloured by the land's own colours)
    ring_mesh('Hills', 395, 1350, 26, 160, hill_h, grass_col, white)
    def mount_h(x, y):
        a2 = math.atan2(y, x); r = math.hypot(x, y)
        peaks = abs(math.sin(a2 * 7)) * 160 + abs(math.sin(a2 * 13 + 1)) * 90 + abs(math.sin(a2 * 3 + 2)) * 70
        edge = math.sin(max(0.0, min(1.0, (r - 1450) / 650)) * math.pi)
        return 40 + peaks * edge
    def mount_col(co):
        if co.z > 235: return (0.92, 0.94, 0.98, 1)       # snow only on the tops
        if co.z > 205: return (0.62, 0.64, 0.80, 1)
        if co.z > 90: return (0.30, 0.32, 0.55, 1)        # blue-purple rock, far away
        return (0.12, 0.42, 0.18, 1)                      # green foothills
    ring_mesh('Mountains', 1400, 2150, 10, 180, mount_h, mount_col, mat('Rock', '#ffffff', 0.95))

    # ---- trees on the hills: round ones, pines, birches and bushes, in a few greens
    trunkm, birchm = mat('Trunk', '#6b4a2e', 0.9), mat('Birch', '#ecebe4', 0.8)
    leaves = [mat('Leaf1', '#3cc43a', 0.7), mat('Leaf2', '#6fdd45', 0.7), mat('Leaf3', '#20a050', 0.7), mat('Leaf4', '#a6e84a', 0.7), mat('Leaf5', '#ff8cc6', 0.65), mat('Leaf6', '#ffa63a', 0.7)]
    trunks, birches, crowns = [], [], {0: [], 1: [], 2: [], 3: [], 4: [], 5: []}
    placed = 0
    while placed < 380:
        a2 = random.uniform(0, math.tau); r = random.uniform(F + 30, 950)
        x, y = math.cos(a2) * r, math.sin(a2) * r
        if abs(x) < F + 30 and abs(y) < F + 30:              # never on the sheet, its path or by the fence
            continue
        if abs(x) < 110 and y > F + 20 and y < fy + 70:      # not in the factory
            continue
        if abs(x) < 25 and y < -F - 20 and y > -F - 60:       # not in front of the billboard
            continue
        if math.hypot(x + F + 55, y + 60) < 34:               # not in the pond
            continue
        z0 = hill_h(x, y) if r > 395 else 0
        s = random.uniform(0.8, 1.7)
        kind = random.random(); c = random.choice((0, 0, 1, 1, 2, 3, 4, 5))
        if kind < 0.4:      # round tree: a cluster of soft blobs
            trunks.append(cyl('Trunk', 0.28 * s, 3.2 * s, (x, y, z0 + 1.6 * s), trunkm, verts=8, r2=0.18 * s))
            for j in range(4):
                crowns[c].append(sphere('Crown', (1.5 - j * 0.12) * s, (x + random.uniform(-1, 1) * s, y + random.uniform(-1, 1) * s, z0 + (3.6 + random.uniform(0, 1.6)) * s), leaves[c], ico=1))
        elif kind < 0.72:   # pine
            trunks.append(cyl('Trunk', 0.22 * s, 2 * s, (x, y, z0 + 1 * s), trunkm, verts=7))
            for j in range(4):
                cp = 2 if c in (0, 1, 4, 5) else c
                crowns[cp].append(cyl('Pine', (2.1 - j * 0.45) * s, 2.2 * s, (x, y, z0 + (2.4 + j * 1.25) * s), leaves[cp], verts=10, r2=0.1 * s))
        elif kind < 0.86:   # birch: white trunk, light leaves
            birches.append(cyl('BirchTrunk', 0.16 * s, 4.6 * s, (x, y, z0 + 2.3 * s), birchm, verts=8))
            for j in range(3):
                crowns[3].append(sphere('BCrown', (1.1 - j * 0.15) * s, (x + random.uniform(-.5, .5) * s, y + random.uniform(-.5, .5) * s, z0 + (4.4 + j * 0.8) * s), leaves[3], ico=1))
        else:               # bush
            for j in range(3):
                crowns[c].append(sphere('Bush', random.uniform(0.6, 1.0) * s, (x + random.uniform(-.8, .8), y + random.uniform(-.8, .8), z0 + 0.5 * s), leaves[c], ico=1))
        placed += 1
    join('Trunks', trunks)
    join('Birches', birches)
    for c, objs in crowns.items():
        if objs:
            o = join(f'Trees{c}', objs)
            for p in o.data.polygons:
                p.use_smooth = True

    # ---- a pond by the fence, with rocks and reeds
    px, py = -F - 55, -60
    bpy.ops.mesh.primitive_circle_add(vertices=48, radius=1, fill_type='NGON', location=(px, py, 0.04))
    pond = bpy.context.active_object; pond.name = 'Pond'; pond.scale = (30, 20, 1)
    bpy.ops.object.transform_apply(scale=True)
    finish(pond, mat('Water', '#1fb6ff', 0.04, 0.2), smooth=False)
    rocks, reeds = [], []
    for k in range(26):
        a2 = k / 26 * math.tau + random.uniform(-.1, .1)
        rocks.append(sphere('Rock', random.uniform(0.6, 1.5), (px + math.cos(a2) * 30.5, py + math.sin(a2) * 20.5, 0.1), mat('Stone', '#8d8f94', 0.9), ico=1, scale=(1, 1, 0.6)))
    for k in range(70):
        a2 = random.uniform(0, math.tau); rr = random.uniform(0.85, 1.0)
        h = random.uniform(1, 2)
        reeds.append(cyl('Reed', 0.04, h, (px + math.cos(a2) * 29 * rr, py + math.sin(a2) * 19 * rr, h / 2), mat('Reed', '#6f8f3a', 0.8), verts=5))
    join('Rocks', rocks); join('Reeds', reeds)

    # ---- a giant rubber duck floating on the pond
    yel, beak, eye, eyew = mat('Duck', '#ffd21f', 0.35), mat('DuckBeak', '#ff7a1a', 0.4), mat('DuckEye', '#101010', 0.2), mat('DuckEyeW', '#ffffff', 0.3)
    duck = [sphere('DuckBody', 3.2, (0, 0, 2.0), yel, segs=32, rings=16, scale=(1.35, 1, 0.75)),
            sphere('DuckTail', 1.2, (-3.6, 0, 3.1), yel, segs=20, rings=10, scale=(1.2, 0.8, 0.7)),
            sphere('DuckHead', 1.9, (2.3, 0, 5.0), yel, segs=28, rings=14),
            sphere('DuckBeak', 0.9, (4.1, 0, 4.7), beak, segs=20, rings=10, scale=(1.3, 1.0, 0.42))]
    for sy in (-1, 1):
        duck.append(sphere('DuckEyeW', 0.42, (3.55, 0.85 * sy, 5.55), eyew, segs=16, rings=8))
        duck.append(sphere('DuckEye', 0.24, (3.88, 0.92 * sy, 5.62), eye, segs=12, rings=6))
        duck.append(sphere('DuckWing', 1.3, (-0.3, 2.75 * sy, 2.7), yel, segs=20, rings=10, scale=(1.5, 0.45, 0.8)))
    d = join('Duck', duck); d.location = (px + 4, py + 2, 0); d.rotation_euler = (0, 0, 2.3)

    # ---- giant presents round the field (TikTok gifts, but huge): a box, a lid, ribbons and a bow
    gcols = (('#ff4f9a', '#ffd84a'), ('#2f8dff', '#ffffff'), ('#ffc928', '#ff3b5c'), ('#9b5cff', '#5cf08a'), ('#33d17a', '#ff4f9a'), ('#ff7a1a', '#2f8dff'))
    def gift(x, y, sz, k, a, z0=0.0):
        body, rib = mat(f'GiftBox{k}', gcols[k][0], 0.45), mat(f'GiftRibbon{k}', gcols[k][1], 0.3)
        h = sz * 0.85
        g = [box('GiftBox', (sz, sz, h), (0, 0, h / 2), body, bevel=sz * 0.03),
             box('GiftLid', (sz * 1.07, sz * 1.07, sz * 0.2), (0, 0, h + sz * 0.06), body, bevel=sz * 0.03),
             box('GiftRib', (sz * 0.17, sz * 1.08, h + sz * 0.17), (0, 0, (h + sz * 0.17) / 2), rib, bevel=0.0),
             box('GiftRib', (sz * 1.08, sz * 0.17, h + sz * 0.17), (0, 0, (h + sz * 0.17) / 2), rib, bevel=0.0)]
        top = h + sz * 0.17
        for sgn in (-1, 1):                                    # the bow: two loops and tails
            g.append(torus('GiftBow', sz * 0.17, sz * 0.055, (sgn * sz * 0.16, 0, top + sz * 0.13), rib, rot=(math.pi / 2, sgn * 0.5, 0), maj=24, mi=8))
            g.append(box('GiftTail', (sz * 0.09, sz * 0.3, sz * 0.03), (sgn * sz * 0.1, sz * 0.18 * sgn, top + 0.02), rib, bevel=0.0, rot=(0, 0, sgn * 0.6)))
        g.append(sphere('GiftKnot', sz * 0.07, (0, 0, top + sz * 0.07), rib, segs=12, rings=8))
        o = join('Gift', g); o.location = (x, y, z0); o.rotation_euler = (0, 0, a)
        return o
    presents = []
    for (x, y, sz, a) in ((F + 30, -120, 9, 0.3), (F + 38, -100, 5, 0.9), (F + 26, 150, 7, -0.4), (-F - 30, 170, 8, 0.2), (-F - 28, 150, 4.5, 1.1),
                          (-F - 34, -170, 7.5, -0.6), (150, -F - 30, 8, 0.5), (170, -F - 26, 4.8, 0.1), (-160, -F - 32, 9, -0.2), (-138, -F - 28, 5.5, 0.8),
                          (F + 40, F + 40, 10, 0.7), (-F - 40, -F - 40, 10, -0.7), (F + 40, -F - 40, 8.5, 0.2), (130, F + 30, 6, 0.4)):
        presents.append(gift(x, y, sz, len(presents) % len(gcols), a))
    presents.append(gift(F + 30 + 0.3, -120.2, 5.2, 4, 0.9, z0=9 * 0.85 + 9 * 0.17))     # one stacked on the big one

    # ---- party tents with striped roofs, a little fair by the field
    tw = mat('TentWhite', '#ffffff', 0.6)
    for (x, y, r, k) in ((-F - 70, 60, 7, 0), (-F - 62, 85, 5, 1), (-F - 82, 82, 5.5, 2)):
        c1 = mat(f'Tent{k}', ('#ff3b5c', '#2f8dff', '#ffc928')[k], 0.5)
        cyl('TentWall', r, 4, (x, y, 2), tw, verts=24)
        bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=r * 1.12, depth=r * 0.75, location=(x, y, 4 + r * 0.375))
        roof = bpy.context.active_object; roof.name = 'TentRoof'
        roof.data.materials.append(c1); roof.data.materials.append(tw)
        for f in roof.data.polygons:
            c = f.center; f.material_index = int(((math.atan2(c.y, c.x) + math.pi) / math.tau * 24)) % 2
        cyl('TentPole', 0.08, 2, (x, y, 4 + r * 0.75 + 1), mat('Mast', '#c9ced4', 0.4, 0.7), verts=6)
        bpy.ops.mesh.primitive_plane_add(size=1, location=(x + 0.55, y, 4 + r * 0.75 + 1.6)); fl = bpy.context.active_object
        fl.name = 'TentFlag'; fl.scale = (1.0, 0.6, 1); fl.rotation_euler = (math.pi / 2, 0, 0); fl.data.materials.append(c1)

    # ---- bunting all round the fence: little flags on a string that dips between the posts
    flagcols = [mat(f'Flag{k}', c, 0.6) for k, c in enumerate(('#ff4f8b', '#ffd84a', '#5ee6ff', '#5cf08a', '#9b7bff', '#ff8a3d'))]
    for fm in flagcols:
        fm.use_backface_culling = False
    bm = bmesh.new(); idx = 0
    faces_by_col = []
    for side in range(4):
        for k in range(-int(F // 5), int(F // 5)):
            for q in range(4):
                t0, t1 = (k * 5 + q * 1.25), (k * 5 + q * 1.25 + 0.95)
                def at(t):
                    u = (t - k * 5) / 5
                    z = 1.5 - 0.22 * math.sin(math.pi * u)
                    return [(t, F, z), (F, t, z), (t, -F, z), (-F, t, z)][side]
                pa, pb = at(t0), at(t1)
                mid = ((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2 - 0.55)
                f = bm.faces.new((bm.verts.new(pa), bm.verts.new(pb), bm.verts.new(mid)))
                f.material_index = idx % 6; idx += 1
    me = bpy.data.meshes.new('Bunting'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('Bunting', me); bpy.context.collection.objects.link(o)
    for fm in flagcols:
        o.data.materials.append(fm)
    export('map.glb')


def build_balloon():
    reset()
    cols = [mat(f'Env{k}', c, 0.55) for k, c in enumerate(('#ff4f8b', '#ffd84a', '#5ee6ff', '#ffffff'))]
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=8, location=(0, 0, 14))
    env = bpy.context.active_object; env.name = 'Envelope'
    bm = bmesh.new(); bm.from_mesh(env.data)
    for v in bm.verts:
        if v.co.z < 0:   # taper the bottom into a point over the basket
            k = min(1.0, -v.co.z / 8)
            v.co.x *= 1 - 0.72 * k; v.co.y *= 1 - 0.72 * k; v.co.z *= 1.25
    for f in bm.faces:
        c = f.calc_center_median()
        f.material_index = int(((math.atan2(c.y, c.x) + math.pi) / math.tau * 24)) % 4
    bm.to_mesh(env.data); bm.free()
    for c in cols:
        env.data.materials.append(c)
    finish(env, None, angle=80)
    basket = box('Basket', (1.6, 1.6, 1.1), (0, 0, 0.55), mat('Wicker', '#a8743c', 0.9), bevel=0.08)
    for (x, y) in ((-0.7, -0.7), (0.7, -0.7), (-0.7, 0.7), (0.7, 0.7)):
        a = Vector((x, y, 1.1)); b = Vector((x * 2.6, y * 2.6, 4.6)); d = b - a
        cyl('Rope', 0.03, d.length, (a + b) / 2, mat('Rope', '#5a4632', 0.9), rot=Vector((0, 0, 1)).rotation_difference(d).to_euler(), verts=5)
    cyl('Burner', 0.25, 0.4, (0, 0, 2.2), mat('Metal', '#9aa3ad', 0.3, 0.8), verts=12)
    export('balloon.glb')


for f in (build_bubbles, build_needle, build_boots, build_pin, build_roller, build_steamroller, build_map, build_balloon):
    f()
print('done')
