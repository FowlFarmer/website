"""The low-poly Irelia's texture (public/irelia/cat.webp) and head (src/components/scene/ireliaHead.json).

Her face is a photo of her wrapped on a faceted mask: POINTS are places on the photo, each with how far
it stands out. usage: build-irelia-cat.py PHOTO (IMG_6621, as a 2400x1800 png), run from the repo's root.
Needs numpy, scipy and opencv-python-headless.
"""
import json
import sys

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt
from scipy.spatial import Delaunay

# x, y on the photo, and how far towards you (all in the photo's pixels). The outline first, clockwise.
OUTLINE = [(1272, 14, -70), (1425, 104, 20), (1545, 108, 45), (1680, 106, 55), (1800, 113, 45), (1888, 98, 20),
           (2030, 14, -70), (1980, 190, -25), (1996, 300, -30), (2014, 420, -20), (1975, 555, 15), (1915, 640, 55),
           (1800, 688, 115), (1630, 688, 115), (1480, 645, 55), (1352, 585, 10), (1320, 470, -20), (1322, 335, -30), (1358, 215, -25)]
EARS = {0, 6}  # their tips
INSIDE = [(1700, 220, 135), (1545, 268, 112), (1885, 272, 105), (1470, 360, 85), (1645, 372, 125), (1555, 440, 122),
          (1828, 372, 125), (1958, 362, 70), (1890, 440, 112), (1738, 390, 185), (1688, 500, 225), (1812, 500, 225),
          (1750, 508, 262), (1752, 585, 232), (1590, 575, 178), (1890, 572, 165), (1745, 640, 190), (1425, 480, 55), (1420, 225, 60)]
EYES = [((1555, 360), 68), ((1893, 361), 60)]
FACE = (1250, 0, 2060, 720)  # the part of the photo used
FUR = (300, 420, 1100, 940)
SIZE = (768, 456)  # the texture: her face on the left, fur on the right
FACE_WIDE = 512

photo = cv2.imread(sys.argv[1])[:, :, :3]
# Bigger eyes, and pupils blown wide.
yy, xx = np.mgrid[0:photo.shape[0], 0:photo.shape[1]].astype(np.float32)
mx, my = xx.copy(), yy.copy()
for (cx, cy), r in EYES:
    far = np.hypot(xx - cx, yy - cy) / (r * 2.0)
    pull = np.where(far < 1, 1 - 0.32 * (1 - far ** 2) ** 2, 1)
    mx, my = cx + (mx - cx) * pull, cy + (my - cy) * pull
big = cv2.remap(photo, mx, my, cv2.INTER_CUBIC).astype(np.float32)
for (cx, cy), r in EYES:
    far = np.hypot((xx - cx) / 1.0, (yy - cy) / 1.06)
    dark = np.clip((r * 0.93 - far) / 7, 0, 1)[..., None]
    big = big * (1 - dark) + np.array([22, 16, 20], np.float32) * dark
    for dx, dy, size, most in ((-0.26, -0.34, 0.24, 1.0), (0.3, 0.32, 0.12, 0.55)):  # the shine on them
        shine = np.clip((r * size - np.hypot(xx - cx - dx * r, yy - cy - dy * r)) / 4, 0, 1)[..., None] * most
        big = big * (1 - shine) + 250 * shine
# Outside her outline, her own fur carries on, so nothing of the floor shows at an edge.
inside = np.zeros(photo.shape[:2], np.uint8)
cv2.fillPoly(inside, [np.int32([p[:2] for p in OUTLINE])], 1)
core = cv2.erode(inside, np.ones((9, 9), np.uint8))
near = distance_transform_edt(core == 0, return_distances=False, return_indices=True)
big = np.where(core[..., None] > 0, big, cv2.GaussianBlur(big[near[0], near[1]], (0, 0), 3))
x0, y0, x1, y1 = FACE
sheet = np.zeros((SIZE[1], SIZE[0], 3), np.float32)
sheet[:, :FACE_WIDE] = cv2.resize(big[y0:y1, x0:x1], (FACE_WIDE, SIZE[1]), interpolation=cv2.INTER_AREA)
fur = photo[FUR[1]:FUR[3], FUR[0]:FUR[2]]
fur = cv2.resize(cv2.rotate(fur, cv2.ROTATE_90_CLOCKWISE), (SIZE[0] - FACE_WIDE, SIZE[1]), interpolation=cv2.INTER_AREA).astype(np.float32)
# From where she stands only strong fur shows: its strands and patches brought out, her tabby bands
# across it, and a pale front (the right of it; loft() in ireliaCat.js puts that forward).
flat = cv2.GaussianBlur(fur, (0, 0), 40)
fur = flat + (fur - flat) * 1.9 + (fur - cv2.GaussianBlur(fur, (0, 0), 2.5)) * 1.6
rows, columns = np.mgrid[0:fur.shape[0], 0:fur.shape[1]].astype(np.float32)
rough = cv2.GaussianBlur(np.random.default_rng(4).normal(size=fur.shape[:2]).astype(np.float32), (0, 0), 7) * 14
band = np.clip(np.sin(rows / 11.5 + np.sin(columns / 37) * 0.9 + rough * 0.8) * 1.6 - 0.35, 0, 1)
front = np.clip((columns / fur.shape[1] - 0.72) / 0.14 + rough * 0.25, 0, 1)
fur *= 1 - (band * (1 - front) * 0.62)[..., None] * np.array([0.78, 0.56, 0.36], np.float32)
fur = fur * (1 - front[..., None] * 0.55) + (fur * 0.35 + np.array([150, 168, 180], np.float32)) * front[..., None] * 0.55
sheet[:, FACE_WIDE:] = fur
cv2.imwrite('public/irelia/cat.webp', sheet.clip(0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 88])

points = np.array(OUTLINE + INSIDE, float)
count = len(OUTLINE)
ring = np.float32([p[:2] for p in OUTLINE])
faces = []
for a, b, c in Delaunay(points[:, :2]).simplices:
    x, y = points[[a, b, c], :2].mean(0)
    if cv2.pointPolygonTest(ring, (float(x), float(y)), False) <= 0:
        continue
    (ax, ay), (bx, by), (cx, cy) = points[[a, b, c], :2]
    faces.append([a, b, c] if (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0 else [a, c, b])
middle, wide = np.array([1665, 400]), 700  # her head is one unit wide, about its middle
place = lambda x, y, z: [round((x - middle[0]) / wide, 4), round((middle[1] - y) / wide, 4), round(z / wide, 4)]
look = lambda x, y: [round((x - x0) / (x1 - x0) * FACE_WIDE / SIZE[0], 4), round(1 - (y - y0) / (y1 - y0), 4)]
triangles = [[(place(*points[i]), look(*points[i][:2])) for i in face] for face in faces]
# The back of her head: the outline, less her ears' tips, drawn in to a point behind, in the fur just inside its edge.
rim = [i for i in range(count) if i not in EARS]
steps = [(1.0, 0), (0.94, -150), (0.62, -300)]
def back(i, step, furry):
    x, y, z = points[i]
    share, deep = steps[step]
    at = middle + (points[i][:2] - middle) * share
    seen = middle + (points[i][:2] - middle) * (0.96 - 0.1 * step)
    fur_at = [round(0.83 + (at[0] - middle[0]) / 2600, 4), round(0.5 - (at[1] - middle[1]) / 900, 4)]
    return place(at[0], at[1], z if step == 0 else deep), fur_at if furry else look(*seen)
for k, i in enumerate(rim):
    j = rim[(k + 1) % len(rim)]
    for step in range(len(steps) - 1):
        triangles += [[back(*at, step > 0) for at in ((i, step), (j, step), (j, step + 1))], [back(*at, step > 0) for at in ((i, step), (j, step + 1), (i, step + 1))]]
    triangles.append([back(i, 2, True), back(j, 2, True), (place(middle[0], middle[1], -345), [0.83, 0.5])])
for tip in EARS:  # and her ears' backs
    a, b = (tip - 1) % count, (tip + 1) % count
    root = (points[a] + points[b]) / 2 - [0, 0, 95]
    for one, two in ((a, tip), (tip, b)):
        triangles.append([(place(*points[p]), look(*(middle + (points[p][:2] - middle) * 0.9))) for p in (one, two)] + [(place(*root), look(1420, 200))])
json.dump({
    'position': [n for t in triangles for p, _ in t for n in p],
    'uv': [n for t in triangles for _, u in t for n in u],
}, open('src/components/scene/ireliaHead.json', 'w'), separators=(',', ':'))
print(len(triangles), 'facets')
