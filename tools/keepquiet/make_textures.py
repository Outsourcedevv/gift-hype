# Makes Keep Quiet's tileable textures (wallpaper, carpet, ceiling tiles, and their bump/normal maps)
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

# ---- wallpaper: old, yellowed, a faint vertical stripe and a small diamond motif, grime and stains.
# One tile is 1.6 m wide and the full 3 m of wall, so the bottom of the tile is the bottom of the wall.
base = np.array([0.80, 0.72, 0.42])
stripe = 0.5 + 0.5 * np.cos(xx * np.pi * 2 * 8)                       # 8 stripes per tile
stripe = np.where(stripe > 0.82, 1.0, 0.0) * 0.06
dx = (xx * 8) % 1 - .5; dy = (yy * 16) % 1 - .5
diamond = (np.abs(dx) + np.abs(dy) * 1.0 < 0.13).astype(float) * 0.05     # little diamonds between the stripes
grain = noise(N, 300, 1) * 0.08 + noise(N, 40, 2) * 0.1
blotch = noise(N, 6, 3)
stain = np.clip((blotch - 0.64) * 3, 0, 1) * 0.14                         # big damp patches
bottom = np.clip((yy - 0.78) / 0.22, 0, 1) ** 1.5                         # dirt creeping up from the floor
drips = np.clip((noise(N, 60, 4) - 0.55) * 4, 0, 1) * np.clip((yy - 0.5) / .5, 0, 1) * 0.12
top = np.clip((0.07 - yy) / 0.07, 0, 1) * 0.15                            # darker by the ceiling
shade = 1 - grain * 0.6 - stain - bottom * 0.28 - drips - top + stripe - diamond
wall = base[None, None, :] * shade[..., None]
wall[..., 2] *= 1 - stain * 0.6                                           # stains are brown, not grey
save('wallpaper.jpg', wall)
save('wallpaper_n.jpg', normal_from_height(grain * 0.6 + stain * 0.5 + stripe * 2, 6))

# ---- carpet: worn, damp, mottled yellow-brown fibres
C = 512
fib = np.random.default_rng(5).random((C, C))
fib = np.asarray(Image.fromarray((fib * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))) / 255.0
mott = noise(C, 10, 6)
damp = np.clip((noise(C, 4, 7) - 0.55) * 3, 0, 1)
carp_base = np.array([0.62, 0.53, 0.30])
v = 0.8 + (fib - 0.5) * 0.35 + (mott - 0.5) * 0.14 - damp * 0.14
carpet = carp_base[None, None, :] * v[..., None]
save('carpet.jpg', carpet)
save('carpet_n.jpg', normal_from_height(fib * 0.7 + mott * 0.3, 3))

# ---- ceiling: 2 x 2 acoustic tiles per texture (each 1.2 m), speckled, with the metal grid between
T = 512
ty, tx = np.mgrid[0:T, 0:T] / T
spk = (np.random.default_rng(8).random((T, T)) > 0.93).astype(float)
spk = np.asarray(Image.fromarray((spk * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))) / 255.0
gx = np.minimum((tx * 2) % 1, 1 - (tx * 2) % 1); gy = np.minimum((ty * 2) % 1, 1 - (ty * 2) % 1)
grid = ((gx < 0.012) | (gy < 0.012)).astype(float)
water = np.clip((noise(T, 5, 9) - 0.66) * 4, 0, 1) * 0.16
tile = 0.86 - spk * 0.22 - water + (noise(T, 60, 10) - .5) * 0.06
ceil = np.dstack([tile * 0.95, tile * 0.92, tile * 0.80])
ceil = ceil * (1 - grid[..., None]) + np.array([0.62, 0.60, 0.54])[None, None, :] * grid[..., None]
save('ceiling.jpg', ceil)
save('ceiling_n.jpg', normal_from_height(spk * 0.6 - grid * 2, 4))
