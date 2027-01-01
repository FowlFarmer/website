"""The 'popup coffee chats' sticker on /contact -> public/contact/coffee-sticker.svg

uv run --with fonttools python scripts/assets/make-coffee-sticker.py   (macOS: uses Arial Rounded)
The lettering is drawn as shapes, so the page needs no extra font."""
import math
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

font = TTFont('/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf')
glyphs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm

def arc(text, size, cx, cy, r, up=True, gap=1.5):
    """Letters along a circle: over its top (up), or under its bottom, reading left to right."""
    s = size / upm
    widths = [glyphs[cmap[ord(c)]].width * s + gap for c in text]
    at, out = -sum(widths) / 2, []
    for c, w in zip(text, widths):
        a = (at + w / 2) / r
        x, y, turn = (cx + r * math.sin(a), cy - r * math.cos(a), a) if up else (cx + r * math.sin(a), cy + r * math.cos(a), -a)
        co, si = math.cos(turn) * s, math.sin(turn) * s
        pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:.1f}')
        half = glyphs[cmap[ord(c)]].width / 2
        # font units (y up), centred on the letter -> the sheet (y down), turned with the arc
        glyphs[cmap[ord(c)]].draw(TransformPen(pen, (co, si, si, -co, x - co * half, y - si * half)))
        out.append(pen.getCommands())
        at += w
    return ''.join(out)

INK, PINK, SHADE = '#59324f', '#f7a8b8', '#ec8ea3'
top = arc('popup', 46, 130, 150, 98)
bottom = arc('coffee chats', 32, 130, 40, 166, up=False)
cup = 'M78 92H176V126C176 158 158 174 127 174S78 158 78 126Z'
handle = 'M174 106C202 98 204 142 169 144'
steam = 'M112 78C106 72 118 68 112 61M140 78C134 72 146 68 140 61'

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 236" role="img" aria-label="popup coffee chats">
<g fill="#fff" stroke="#fff" stroke-width="22" stroke-linejoin="round" stroke-linecap="round">
<path d="{top}{bottom}{cup}"/><path d="{handle}{steam}" stroke-width="30"/><path d="M66 84L108 62L152 62L194 84L196 186L64 186Z"/></g>
<path d="{top}" fill="#e8718c"/><path d="{bottom}" fill="{INK}"/>
<g fill="none" stroke-linecap="round" stroke-linejoin="round">
<path d="{steam}" stroke="#d9b9c6" stroke-width="5"/>
<path d="{handle}" stroke="{INK}" stroke-width="15"/><path d="{handle}" stroke="{PINK}" stroke-width="7"/>
<path d="{cup}" fill="{PINK}"/><path d="M164 92H176V126C176 158 158 174 127 174C152 168 164 152 164 126Z" fill="{SHADE}"/>
<path d="M80 94H174V103C166 111 158 100 150 104S136 115 127 106S110 99 103 106S86 111 80 102Z" fill="#8a5a44"/>
<path d="{cup}" stroke="{INK}" stroke-width="4.5"/>
<path d="M120 138C121 143 126 143 127 138C128 143 133 143 134 138" stroke="{INK}" stroke-width="3"/></g>
<g fill="{INK}"><circle cx="108" cy="131" r="5"/><circle cx="146" cy="131" r="5"/></g>
<g fill="#fff"><circle cx="109.600" cy="129.200" r="1.700"/><circle cx="147.600" cy="129.200" r="1.700"/></g>
<g fill="#ef6f8c" opacity=".55"><ellipse cx="98" cy="142" rx="7" ry="4.500"/><ellipse cx="156" cy="142" rx="7" ry="4.500"/></g>
</svg>
'''
open('public/contact/coffee-sticker.svg', 'w').write(svg)
