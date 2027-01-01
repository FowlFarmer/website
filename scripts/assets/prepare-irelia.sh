#!/bin/bash
# Irelia's photos and videos, ready for her collage on the quests page (IreliaCollage.jsx).
#   scripts/assets/prepare-irelia.sh [SOURCE_DIR]     (macOS: needs ffmpeg, magick, webpmux)
# Photos become WebPs 1000px on the long side; videos become silent looping gifs, each with its
# first frame as a WebP for people who ask for less motion. Nothing keeps its metadata, since the
# originals say where they were taken.
set -euo pipefail

src=${1:-$HOME/downloads/irelia}
out=$(cd "$(dirname "$0")/../.." && pwd)/public/irelia
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$out"

# Not 4409 or 6624: her two stickers are cut from those.
for n in 4405 4406 4408 6620 6621 6622 6623; do
  # sips turns the wide phone colours into sRGB; magick then turns the picture upright.
  sips -s format png -m "/System/Library/ColorSync/Profiles/sRGB Profile.icc" "$src/IMG_$n.HEIC" --out "$tmp/$n.png" >/dev/null
  magick "$tmp/$n.png" -auto-orient -resize 1000x1000 -strip -quality 80 -define webp:method=6 "$out/photo-$n.webp"
done

# gif NUMBER WIDTH FPS COLOURS
gif() {
  # The videos are HDR: Apple's own converter brings them down to ordinary colours, as Photos would.
  avconvert --preset Preset1280x720 --source "$src/IMG_$1.MOV" --output "$tmp/$1.mov" --replace >/dev/null
  # A light denoise and an ordered dither keep still areas identical between frames, so they cost nothing.
  ffmpeg -v error -y -i "$tmp/$1.mov" -an -map_metadata -1 -filter_complex \
    "fps=$3,scale=$2:-2:flags=lanczos,hqdn3d=3:3:6:6,split[a][b];[a]palettegen=max_colors=$4:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
    -loop 0 "$out/video-$1.gif"
  magick "$out/video-$1.gif[0]" -strip -quality 80 "$out/video-$1-still.webp"
}
# 25/3 frames a second is one every 12 hundredths, which a gif can hold exactly.
gif 4339 320 10 128
gif 6691 288 25/3 64
gif 6748 288 25/3 80
