# Packs Minecraft block textures into one atlas for the Elytra Rings preview (16x16 tiles, the first
# frame of animated ones; grey ones that the game colours by biome get a colour here).
#   python3 atlas.py <textures/block dir> <list.json> <out.png>
import json, sys, os
from PIL import Image

src, lst, out = sys.argv[1], sys.argv[2], sys.argv[3]
names = json.load(open(lst))
TINT = {'grass_block_top': (121, 192, 90), 'oak_leaves': (89, 174, 48), 'jungle_leaves': (48, 187, 11), 'acacia_leaves': (174, 164, 42), 'dark_oak_leaves': (89, 174, 48),
        'mangrove_leaves': (141, 177, 39), 'spruce_leaves': (97, 153, 97), 'birch_leaves': (128, 167, 85), 'water_still': (63, 118, 228), 'vine': (89, 174, 48), 'short_grass': (121, 192, 90)}
cols = 32
rows = (len(names) + cols - 1) // cols
atlas = Image.new('RGBA', (cols * 16, max(1, rows) * 16), (255, 0, 255, 255))
for i, n in enumerate(names):
    p = os.path.join(src, n + '.png')
    try:
        im = Image.open(p).convert('RGBA')
    except Exception:
        im = Image.new('RGBA', (16, 16), (200, 0, 200, 255))
    im = im.crop((0, 0, im.width, im.width)).resize((16, 16), Image.NEAREST)
    if n in TINT:
        t = TINT[n]
        px = im.load()
        for y in range(16):
            for x in range(16):
                r, g, b, a = px[x, y]
                px[x, y] = (r * t[0] // 255, g * t[1] // 255, b * t[2] // 255, a)
    atlas.paste(im, ((i % cols) * 16, (i // cols) * 16))
atlas.save(out)
