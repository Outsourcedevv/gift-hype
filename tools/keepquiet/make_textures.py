# Makes Keep Quiet's tileable textures (painted walls, red carpet, plaster ceiling, and their normal maps)
# into public/kq/tex. Run: python3 tools/keepquiet/make_textures.py
# Everything is drawn here from noise, so there are no outside images (nothing to license).
import os, sys
import numpy as np
from PIL import Image, ImageFilter

OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/kq/tex'
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)


def noise(n, scale, seed=None):
    """Tileable fractal noise in 0..1 (white noise filtered in the frequency domain wraps round by itself)."""
    r = np.random.default_rng(seed) if seed is not None else rng
    w = r.standard_normal((n, n))
    f = np.fft.fftfreq(n)
    fx, fy = np.meshgrid(f, f)
    d = np.sqrt(fx * fx + fy * fy) + 1e-6
    spec = np.fft.fft2(w) * np.exp(-(d * n / scale) ** 2) * (d ** -0.6)
    out = np.real(np.fft.ifft2(spec))
    out -= out.min(); out /= out.max() + 1e-9
    return out


def save(name, arr, q=90):
    a = np.clip(arr, 0, 1)
    img = Image.fromarray((a * 255).astype(np.uint8))
    img.save(os.path.join(OUT, name), quality=q)
    print('wrote', name, img.size)


def normal_from_height(h, strength):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nz = np.ones_like(h)
    l = np.sqrt(gx * gx + gy * gy + nz * nz)
    return np.dstack([(-gx / l) * .5 + .5, (gy / l) * .5 + .5, nz / l * .5 + .5])


N = 1024
yy, xx = np.mgrid[0:N, 0:N] / N

# ---- walls: warm orange paint over plaster, a soft roller texture, a little grime low down.
# One tile is 2 m wide and the full height of the wall (the bottom of the tile is the floor).
base = np.array([0.93, 0.47, 0.20])
roll = noise(N, 120, 1) * 0.05 + noise(N, 30, 2) * 0.05                      # paint roller texture
streak = (noise(N, 200, 3) - 0.5) * 0.03                                    # faint vertical streaks
streak = np.repeat(streak.mean(axis=0, keepdims=True), N, axis=0) * 3
low = np.clip((yy - 0.86) / 0.14, 0, 1) ** 2 * 0.12                         # scuffs above the skirting
top = np.clip((0.05 - yy) / 0.05, 0, 1) * 0.08
shade = 1 - roll - low - top + streak
wall = base[None, None, :] * shade[..., None]
save('wall.jpg', wall)
save('wall_n.jpg', normal_from_height(roll * 1.5, 3))

# ---- carpet: deep red hotel carpet, a small woven diamond pattern, soft wear down the middle
C = 512
cy, cx = np.mgrid[0:C, 0:C] / C
fib = np.random.default_rng(5).random((C, C))
fib = np.asarray(Image.fromarray((fib * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))) / 255.0
dx = (cx * 16) % 1 - .5; dy = (cy * 16) % 1 - .5
weave = (np.abs(np.abs(dx) + np.abs(dy) - 0.32) < 0.05).astype(float)
weave = np.asarray(Image.fromarray((weave * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))) / 255.0
mott = noise(C, 8, 6)
carp_base = np.array([0.66, 0.11, 0.09])
v = 0.86 + (fib - 0.5) * 0.22 + (mott - 0.5) * 0.10 - weave * 0.12
carpet = carp_base[None, None, :] * v[..., None]
save('carpet.jpg', carpet)
save('carpet_n.jpg', normal_from_height(fib * 0.6 + weave * 0.5, 3))

# ---- ceiling: smooth cream plaster with faint board joints (every 1.2 m)
T = 512
ty, tx = np.mgrid[0:T, 0:T] / T
gx = np.minimum((tx * 2) % 1, 1 - (tx * 2) % 1); gy = np.minimum((ty * 2) % 1, 1 - (ty * 2) % 1)
joint = ((gx < 0.004) | (gy < 0.004)).astype(float)
joint = np.asarray(Image.fromarray((joint * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0))) / 255.0
pl = 0.9 + (noise(T, 40, 10) - .5) * 0.04 - joint * 0.06
ceil = np.dstack([pl * 0.97, pl * 0.9, pl * 0.76])
save('ceiling.jpg', ceil)
save('ceiling_n.jpg', normal_from_height(noise(T, 80, 11) * 0.4 - joint, 2))


# =============== the other sections ===============
def blur(a, r):
    return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))) / 255.0


# ---- OFFICE: pale blue-grey paint; grey-blue carpet tiles (50 cm); white acoustic ceiling tiles
S = 512
oy, ox = np.mgrid[0:S, 0:S] / S
paint = 0.9 + (noise(S, 60, 21) - .5) * 0.05 - np.clip((oy - 0.88) / 0.12, 0, 1) ** 2 * 0.08
save('office_wall.jpg', np.dstack([paint * 0.70, paint * 0.76, paint * 0.80]))
save('office_wall_n.jpg', normal_from_height(noise(S, 90, 22) * 0.6, 2))
tiles = ((ox * 4) % 1 < 0.5) ^ ((oy * 4) % 1 < 0.5)          # 4 x 4 tiles per texture, turned every other one
fib = blur(np.random.default_rng(23).random((S, S)), 0.7)
stripes = np.where(tiles, 0.5 + 0.5 * np.sin(ox * np.pi * 2 * 40), 0.5 + 0.5 * np.sin(oy * np.pi * 2 * 40)) * 0.05
seam = (np.minimum((ox * 4) % 1, 1 - (ox * 4) % 1) < 0.006) | (np.minimum((oy * 4) % 1, 1 - (oy * 4) % 1) < 0.006)
v = 0.62 + (fib - .5) * 0.18 + stripes - seam * 0.08 + (noise(S, 10, 24) - .5) * 0.06
save('office_floor.jpg', np.dstack([v * 0.50, v * 0.55, v * 0.62]))
save('office_floor_n.jpg', normal_from_height(fib * 0.6 + stripes * 3, 2))
spk = blur((np.random.default_rng(25).random((S, S)) > 0.94).astype(float), 0.6)
g2 = (np.minimum((ox * 2) % 1, 1 - (ox * 2) % 1) < 0.01) | (np.minimum((oy * 2) % 1, 1 - (oy * 2) % 1) < 0.01)
t = 0.9 - spk * 0.18
ceil = np.dstack([t * 0.96, t * 0.96, t * 0.94]) * (1 - g2[..., None]) + np.array([0.72, 0.72, 0.7]) * g2[..., None]
save('office_ceil.jpg', ceil)
save('office_ceil_n.jpg', normal_from_height(spk * 0.6 - g2 * 2, 3))

# ---- POOL ROOMS: small white tiles with grey grout (walls, floor and ceiling)
tx = (ox * 12) % 1; ty = (oy * 12) % 1
grout = ((np.minimum(tx, 1 - tx) < 0.05) | (np.minimum(ty, 1 - ty) < 0.05)).astype(float)
grout = blur(grout, 0.6)
tint = (noise(S, 12, 26) - .5) * 0.05
tile = 0.93 + tint - grout * 0.25
save('pool_tile.jpg', np.dstack([tile * 0.95, tile * 0.98, tile * 1.0]))
save('pool_tile_n.jpg', normal_from_height(1 - grout, 6))

# ---- WAREHOUSE: grey concrete walls (block joints), a polished concrete floor, a dark ceiling
by = (oy * 4) % 1; bx = (ox * 2 + np.floor(oy * 4) * 0.5) % 1
joint = blur(((np.minimum(by, 1 - by) < 0.012) | (np.minimum(bx, 1 - bx) < 0.006)).astype(float), 0.8)
cw = 0.62 + (noise(S, 30, 27) - .5) * 0.12 + (noise(S, 200, 28) - .5) * 0.05 - joint * 0.15 - np.clip((noise(S, 5, 29) - 0.6) * 2, 0, 1) * 0.1
save('ware_wall.jpg', np.dstack([cw * 0.98, cw, cw * 1.02]))
save('ware_wall_n.jpg', normal_from_height(noise(S, 120, 30) * 0.5 - joint, 3))
crack = blur((np.abs(noise(S, 25, 31) - 0.5) < 0.006).astype(float), 0.5)
cf = 0.55 + (noise(S, 20, 32) - .5) * 0.12 - crack * 0.2 + (noise(S, 150, 33) - .5) * 0.04
save('ware_floor.jpg', np.dstack([cf, cf * 0.99, cf * 0.97]))
save('ware_floor_n.jpg', normal_from_height(noise(S, 150, 34) * 0.3 - crack, 2))
rib = 0.5 + 0.5 * np.cos(ox * np.pi * 2 * 8)
cc = 0.22 + rib * 0.08 + (noise(S, 40, 35) - .5) * 0.04
save('ware_ceil.jpg', np.dstack([cc, cc * 1.02, cc * 1.06]))
save('ware_ceil_n.jpg', normal_from_height(rib, 4))

# ---- LIBRARY: dark wooden boards on the walls; a green patterned carpet
grain = noise(S, 300, 36)
boards = (ox * 6) % 1
bseam = blur((np.minimum(boards, 1 - boards) < 0.012).astype(float), 0.6)
wv = 0.42 + (np.sin((oy * 40 + grain * 6) * 2.0) * 0.5 + 0.5) * 0.06 + (noise(S, 6, 37) - .5) * 0.06 + (np.floor(ox * 6) % 3) * 0.02 - bseam * 0.2
save('lib_wall.jpg', np.dstack([wv * 0.92, wv * 0.6, wv * 0.38]))
save('lib_wall_n.jpg', normal_from_height(grain * 0.4 - bseam, 3))
lx = (ox * 8) % 1 - .5; ly = (oy * 8) % 1 - .5
motif = blur(((np.abs(lx) + np.abs(ly) < 0.3) & (np.abs(lx) + np.abs(ly) > 0.22)).astype(float), 0.8)
lf = 0.7 + (blur(np.random.default_rng(38).random((S, S)), 0.7) - .5) * 0.2 + motif * 0.18 + (noise(S, 8, 39) - .5) * 0.06
save('lib_floor.jpg', np.dstack([lf * 0.16, lf * 0.38, lf * 0.22]))
save('lib_floor_n.jpg', normal_from_height(motif * 0.6, 2))
