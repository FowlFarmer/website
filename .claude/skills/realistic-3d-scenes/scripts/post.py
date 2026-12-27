#!/usr/bin/env python3
"""FFmpeg finishing: contact sheets, lens distortion + grain, before/after.

    post.py sheet  out/sparse out/sheet                    # sheet_01.png, ...
    post.py finish out/final film.mp4 --fps 24 [--lens .04 --grain 5 --audio mix.wav]
    post.py ab     out/sparse/00025.png ab.png --lens .04  # left before, right after
"""
import argparse
import glob
import os
import re
import subprocess
import sys


def look(w, h, lens, grain):
    """Barrel distortion cropped so no black corner shows, then moving grain."""
    f = []
    if lens:
        x = 1.0
        for _ in range(50):            # solve x * (1 + lens * x^2) = 1
            x = 1 / (1 + lens * x * x)
        f += [f"lenscorrection=k1={lens}:k2=0:i=bilinear",
              f"crop=iw*{x:.5f}:ih*{x:.5f}", f"scale={w}:{h}:flags=lanczos"]
    if grain:
        f.append(f"noise=alls={grain}:allf=t")
    return ",".join(f) or "null"


def size(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0",
                                   "-show_entries", "stream=width,height", "-of", "csv=p=0", path], text=True)
    return map(int, out.strip().strip(",").split(",")[:2])


def frames(folder):
    fs = sorted(f for f in glob.glob(os.path.join(folder, "*.png"))
                if re.fullmatch(r"\d+\.png", os.path.basename(f)))
    if not fs:
        sys.exit(f"no frames in {folder}")
    return fs


def run(*args, **kw):
    subprocess.run(["ffmpeg", "-y", "-v", "error", *map(str, args)], check=True, **kw)


p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
p.add_argument("cmd", choices=["sheet", "finish", "ab"])
p.add_argument("src")
p.add_argument("dst")
p.add_argument("--fps", type=float, default=24)
p.add_argument("--lens", type=float, default=0.04, help="0 off, .02 subtle, .04 phone, .10+ action cam")
p.add_argument("--grain", type=int, default=5, help="0 off, 3 clean, 5-8 phone at night")
p.add_argument("--audio")
p.add_argument("--cols", type=int, default=3)
p.add_argument("--rows", type=int, default=3)
a = p.parse_args()

if a.cmd == "ab":
    w, h = size(a.src)
    run("-i", a.src, "-filter_complex",
        f"[0]split[x][y];[y]{look(w, h, a.lens, a.grain)}[z];[x][z]hstack", "-frames:v", 1, a.dst)
else:
    fs = frames(a.src)
    data = b"".join(open(f, "rb").read() for f in fs) if a.cmd == "sheet" else None
    if a.cmd == "sheet":
        run("-f", "image2pipe", "-c:v", "png", "-i", "-", "-vf",
            f"scale=640:-2,tile={a.cols}x{a.rows}:padding=4", "-fps_mode", "passthrough",
            f"{a.dst}_%02d.png", input=data)
    else:
        nums = [int(os.path.basename(f)[:-4]) for f in fs]
        missing = sorted(set(range(nums[0], nums[-1] + 1)) - set(nums))
        if missing:
            sys.exit(f"{len(missing)} frames missing, first: {missing[:10]}. Rerun the final pass.")
        w, h = size(fs[0])
        cmd = ["-framerate", a.fps, "-start_number", nums[0], "-i", os.path.join(a.src, "%05d.png")]
        if a.audio:
            cmd += ["-i", a.audio, "-c:a", "aac", "-b:a", "256k", "-shortest"]
        run(*cmd, "-vf", look(w, h, a.lens, a.grain) + ",format=yuv420p",
            "-c:v", "libx264", "-crf", 16, "-preset", "slow", "-movflags", "+faststart", a.dst)
print("wrote", a.dst)
