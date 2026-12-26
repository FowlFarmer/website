"""Bakes the real Mount Fuji for the home scene (src/components/scene/fujiTerrain.js).

    python3 scripts/assets/bake-fuji-terrain.py <dir of terrarium tiles> <snow.npy> [preview.png]

Input: AWS Open Data "Terrain Tiles" (terrarium PNGs, z13, x 7250-7256, y 3230-3236, saved as
<x>_<y>.png; in Japan their source is GSI's 10 m elevation model), and
fetch-fuji-snow.py's satellite picture. Output, in public/models/fuji/:

  terrain.bin   a grid of heights seen from a viewpoint north of the mountain (the Kawaguchiko
                side): columns fan out by azimuth, rows go away by distance, both packed where the
                mountain fills the screen. Header: Uint32 columns, rows; Float32 azimuths (radians,
                0 at the summit, left negative) and distances (km); then Int16 heights (m above the eye).
  relief.webp   three greyscale panels stacked, on the same grid: low western sun with the
  relief-mobile.webp   mountain's own shadows, open-sky light, and how pale the ground
                really is: snow, scoria and forest, from the satellite.
"""
import json, os, subprocess, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, zoom

SRC, SNOW = sys.argv[1:3]
OUT = os.path.join(os.path.dirname(__file__), '../../public/models/fuji')
os.makedirs(OUT, exist_ok=True)
CELL = 15.58                      # metres a pixel at z13, 35.4 N
SUMMIT = np.array([720.0, 1225.0])  # pixel x (east), y (south)
STATION = np.array([911.6, 230.7])  # the real store by Kawaguchiko station
VIEW_KM = 13.0                    # stood a little nearer than the station's 15.8 km
UP = 2                            # working resolution over the tiles'

dem = np.zeros((1792, 1792), np.float32)
for x in range(7):
    for y in range(7):
        t = np.asarray(Image.open(f'{SRC}/{7250 + x}_{3230 + y}.png').convert('RGB')).astype(np.float32)
        dem[y * 256:(y + 1) * 256, x * 256:(x + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768

# The tiles carry a few metres of speckle: smooth it, then grow the resolution.
dem = gaussian_filter(dem, 1.5)
H = zoom(dem, UP, order=3).astype(np.float32)
cell = CELL / UP

# How pale each spot is, with the light the satellite saw it by divided out (a high spring sun, SE).
seen = np.load(SNOW).astype(np.float32)
sy, sx = np.gradient(gaussian_filter(H, 3), cell)
high, toward = np.radians(59), np.radians(146)
facing = (-sx * np.sin(toward) * np.cos(high) + sy * np.cos(toward) * np.cos(high) + np.sin(high)) / np.sqrt(1 + sx * sx + sy * sy) / np.sin(high)
pale = np.clip(seen.mean(2) / np.clip(facing * 0.85 + 0.15, 0.3, 1.3), 0.012, 1)
# The gullies are finer than the elevation model, but the snow shows them: it lies in them, and the
# ribs between stand bare.
fine = pale - gaussian_filter(pale, 5)
slopes = np.clip((np.hypot(sx, sy) - 0.18) / 0.3, 0, 1)
H += slopes * np.clip(-fine * 9, -3.5, 3.5) * np.clip((H - 1500) / 700, 0, 1)

gy, gx = np.gradient(H, cell)
inv = 1 / np.sqrt(1 + gx * gx + gy * gy)
nx, ny, nz = -gx * inv, -gy * inv, inv      # x east, y south, z up

# The sun just above the western horizon, a little on our side of the mountain.
az, el = np.radians(292), np.radians(7.5)
L = np.array([np.sin(az) * np.cos(el), -np.cos(az) * np.cos(el), np.sin(el)])
ndl = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1)
# Its shadows, marched toward it; soft by how narrowly each point clears the ridge in the way.
clear = np.full(H.shape, 9.0, np.float32)
step = 1.0
while step * cell < 9000:
    sy, sx = L[1] / np.cos(el) * step, L[0] / np.cos(el) * step
    iy, ix = int(round(sy)), int(round(sx))
    blocker = np.full(H.shape, -1e4, np.float32)
    a0, a1 = max(0, -iy), min(H.shape[0], H.shape[0] - iy)
    b0, b1 = max(0, -ix), min(H.shape[1], H.shape[1] - ix)
    blocker[a0:a1, b0:b1] = H[a0 + iy:a1 + iy, b0 + ix:b1 + ix]
    run = np.hypot(iy, ix) * cell
    if run > 0:
        clear = np.minimum(clear, (H + run * np.tan(el) - blocker) / run)
    step = step * 1.09 + 0.6
shadow = np.clip(clear / 0.022 * 0.5 + 0.5, 0, 1)
sun = ndl * shadow

# Open sky: how sunken each point is, at a few scales.
occ = np.zeros_like(H)
for s, k in ((2, 0.12), (6, 0.35), (20, 0.9), (60, 0.7)):
    occ += k * np.clip((gaussian_filter(H, s) - H) / (s * cell), -0.35, 0.35)
sky = np.clip((0.55 + 0.45 * nz) * (1 - 1.9 * occ), 0, 1.3) / 1.3

# In shade there's only the ground's own tone to tell its ribs and gullies by: drawn out of the snow.
near, wide = gaussian_filter(pale, 1.2), gaussian_filter(pale, 9)
crisp = np.clip(pale + 1.1 * (pale - near) + (near - wide) * 1.5 * np.clip((pale - 0.2) / 0.3, 0, 1), 0.012, 1)

# The view: from north of the summit, looking at it.
back = (STATION - SUMMIT) / np.linalg.norm(STATION - SUMMIT)
eye = SUMMIT + back * VIEW_KM * 1000 / CELL
eye_h = float(map_coordinates(dem, [[eye[1]], [eye[0]]], order=1)[0]) + 3
ahead = -back
right = np.array([-ahead[1], ahead[0]])     # pixel y runs south, so this is the viewer's right

def table(n, lo, hi, density):
    a = np.linspace(lo, hi, 20000); c = np.cumsum(density(a)); c = (c - c[0]) / (c[-1] - c[0])
    return np.interp(np.linspace(0, 1, n), c, a)
AZ = (np.radians(-62), np.radians(30))
az_density = lambda a: 1 + 1.6 * np.exp(-(a / np.radians(15)) ** 2)
KM = (1.6, VIEW_KM + 0.9)
profile_km = np.linspace(*KM, 20000)
pp = eye[None] + ahead[None] * profile_km[:, None] * 1000 / CELL
ph = gaussian_filter(map_coordinates(dem, [pp[:, 1], pp[:, 0]], order=1), 60)
climb = np.abs(np.gradient(ph / 1000, profile_km))
km_density = lambda k: 0.16 + np.interp(k, profile_km, climb)

def fan(field, cols, rows, order=1, scale=UP):
    a = table(cols, *AZ, az_density); d = table(rows, *KM, km_density)
    A, D = np.meshgrid(a, d)
    px = eye[0] + (ahead[0] * np.cos(A) + right[0] * np.sin(A)) * D * 1000 / CELL
    py = eye[1] + (ahead[1] * np.cos(A) + right[1] * np.sin(A)) * D * 1000 / CELL
    edge = np.clip(np.minimum.reduce([px, 1791 - px, py, 1791 - py]) / 90, 0, 1)
    return a, d, map_coordinates(field, [py * scale, px * scale], order=order, mode='nearest'), edge

cols, rows = 704, 208
a, d, heights, edge = fan(H, cols, rows)
heights = np.clip((heights - eye_h) * edge + (1 - edge) * -20, -2000, 4000)
with open(f'{OUT}/terrain.bin', 'wb') as f:
    f.write(np.array([cols, rows], '<u4').tobytes()); f.write(a.astype('<f4').tobytes())
    f.write(d.astype('<f4').tobytes()); f.write(np.round(heights).astype('<i2').tobytes())

panels = [np.clip(fan(c.astype(np.float32), 3072, 768)[2], 0, 1) ** 0.5 for c in (sun, sky, crisp)]
stack = Image.fromarray((np.vstack(panels) * 255).astype(np.uint8))
for name, size, q in (('relief', None, 76), ('relief-mobile', (1536, 1152), 72)):
    (stack.resize(size, Image.LANCZOS) if size else stack).save(f'{OUT}/{name}.webp', quality=q, method=6)
top = np.unravel_index(heights.argmax(), heights.shape)
print(json.dumps({'eye_h': eye_h, 'summit': [float(np.degrees(a[top[1]])), float(d[top[0]]), float(heights.max())],
                  **{n: os.path.getsize(f'{OUT}/{n}') for n in os.listdir(OUT)}}))
if len(sys.argv) > 3:
    stack.resize((1536, 1152)).save(sys.argv[3])
