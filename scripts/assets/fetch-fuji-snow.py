"""Fetches Mount Fuji's real snow and rock, from space, for bake-fuji-terrain.py.

    python scripts/assets/fetch-fuji-snow.py <out.npy>        # needs rasterio, pyproj, scipy

ESA's Copernicus Sentinel-2, 12 April 2022 (10 m a pixel; AWS Open Data, sentinel-2-l2a-cogs), whose
only cloud is behind the mountain from Kawaguchiko. Free to use with the credit in
public/models/lawson/README.md. Writes red, green and blue reflectance on the elevation tiles' own
grid (web mercator z13, x 7250-7256, y 3230-3236, two samples a pixel).
"""
import os, sys
import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.windows import from_bounds
from scipy.ndimage import map_coordinates

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', AWS_NO_SIGN_REQUEST='YES')
SCENE = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/54/S/TE/2022/4/S2A_54STE_20220412_0_L2A/'
SIDE, WORLD = 1792 * 2, 2 * np.pi * 6378137
at = (np.arange(SIDE) + 0.5) / 512
x = (7250 + at) / 8192 * WORLD - WORLD / 2
y = WORLD / 2 - (3230 + at) / 8192 * WORLD
X, Y = np.meshgrid(x, y)
E, N = Transformer.from_crs(3857, 32654, always_xy=True).transform(X, Y)
bands = []
for band in ('B04', 'B03', 'B02'):
    with rasterio.open(SCENE + band + '.tif') as source:
        window = from_bounds(E.min(), N.min(), E.max(), N.max(), source.transform).round_offsets().round_lengths()
        picture = source.read(1, window=window, boundless=True).astype(np.float32) / 10000
        left, top = source.window_transform(window) * (0, 0)
    bands.append(map_coordinates(picture, [(top - N) / 10 - 0.5, (E - left) / 10 - 0.5], order=1, mode='nearest').astype(np.float16))
np.save(sys.argv[1], np.dstack(bands))
