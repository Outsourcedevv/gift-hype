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
