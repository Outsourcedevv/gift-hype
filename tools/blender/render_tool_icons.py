# Renders Bubble Wrap's tool icons from the 3D models (transparent PNGs) into public/img/tool-*.png.
#   blender -b --python tools/blender/render_tool_icons.py
import bpy, math, os
from mathutils import Vector

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
MODELS = os.path.join(ROOT, 'public', 'models')
OUT = os.path.join(ROOT, 'public', 'img')
TOOLS = {'needle': 'needle', 'boots': 'boots', 'pin': 'pin', 'roller': 'roller', 'steamroller': 'steam'}
# which way to look at each one (from the front-right, a little above), and how tight to frame it
VIEW = {'needle': (1.0, 0.5, 0.75), 'boots': (1.0, 1.1, 0.8), 'pin': (0.6, 1.0, 0.8), 'roller': (1.0, 1.2, 0.9), 'steamroller': (1.1, 1.3, 0.8)}

for name, out in TOOLS.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, name + '.glb'))
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 96; sc.cycles.use_denoising = False; sc.cycles.device = 'CPU'
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'          # rich colours (no film fade)
    sc.view_settings.look = 'None'
    # a bright soft studio so chrome and paint shine
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.85, 0.9, 1.0, 1); bg.inputs[1].default_value = 0.55
    meshes = [o for o in sc.objects if o.type == 'MESH']
    lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
    for o in meshes:
        for c in o.bound_box:
            p = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
    centre, size = (lo + hi) / 2, (hi - lo).length
    d = Vector(VIEW[name]).normalized()
    bpy.ops.object.camera_add(location=centre + d * size * 3)
    cam = bpy.context.active_object; sc.camera = cam
    cam.rotation_euler = (centre - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = size * 0.92
    bpy.ops.object.light_add(type='AREA', location=centre + Vector((-1.5, -2.0, 2.5)) * size)
    key = bpy.context.active_object; key.data.energy = 400 * size * size; key.data.size = size * 1.5
    key.rotation_euler = (centre - key.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.object.light_add(type='AREA', location=centre + Vector((2.5, 1.5, 1.0)) * size)
    rim = bpy.context.active_object; rim.data.energy = 250 * size * size; rim.data.size = size
    rim.rotation_euler = (centre - rim.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(OUT, f'tool-{out}.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', out)
# afterwards (outside Blender): each is trimmed to its edges and centred on a square, e.g. with ImageMagick:
#   convert tool-x.png -trim +repage -resize 236x236 -gravity center -background none -extent 256x256 tool-x.png
