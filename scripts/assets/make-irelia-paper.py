"""The sketchbook paper behind Irelia's photos (public/irelia/paper.webp): cream, with tooth and fibres. It tiles.
Run from the repo's root. Needs numpy and opencv-python-headless."""
import cv2
import numpy as np

N = 640
rng = np.random.default_rng(7)
def cloud(size):  # soft noise that meets itself at the edges
    far = np.hypot(np.fft.fftfreq(N)[:, None], np.fft.fftfreq(N)[None])
    out = np.fft.ifft2(np.fft.fft2(rng.normal(size=(N, N))) * np.exp(-((far * size) ** 2) * 2)).real
    return out / out.std()
height = cloud(1.6) * 0.55 + cloud(5) * 0.6
tooth = height - np.roll(height, (1, 1), (0, 1))  # lit from the top left
fibres = np.zeros((N * 3, N * 3), np.float32)
for _ in range(170):
    x, y, turn = *(rng.uniform(N, 2 * N, 2)), rng.uniform(0, 2 * np.pi)
    line = [(x, y)]
    for _ in range(int(rng.uniform(5, 16))):
        turn += rng.normal() * 0.35
        line.append((line[-1][0] + np.cos(turn) * 3, line[-1][1] + np.sin(turn) * 3))
    one = np.zeros_like(fibres)
    cv2.polylines(one, [np.int32(np.array(line) * 8)], False, float(rng.uniform(0.3, 1)), 1, cv2.LINE_AA, 3)
    fibres += one * rng.choice([1, -0.7])
fibres = sum(fibres[a * N:(a + 1) * N, b * N:(b + 1) * N] for a in range(3) for b in range(3))
shade = tooth * 6.5 + cloud(60) * 2.2 - fibres * 20
paper = np.array([219, 236, 243], np.float32) + shade[..., None] * np.array([1.1, 1, 0.95], np.float32)
cv2.imwrite('public/irelia/paper.webp', paper.clip(0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 86])
