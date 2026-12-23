#!/usr/bin/env python3
"""The security tint: the scramble of digits printed inside pay slip envelopes so nobody can read through them.

    python3 scripts/make-tint.py FONT.woff2 web/src/assets/tint.svg

One tile that repeats in both directions. Digits only, two layers over each other, fixed seed. It carries no
information: every hidden amount on the page gets the same tile at the same size.
"""
import random
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

W, H, SIZE = 132, 33, 11.5
font = instantiateVariableFont(TTFont(sys.argv[1]), {"wght": 480, "wdth": 92})
glyphs, cmap, upem = font.getGlyphSet(), font.getBestCmap(), font["head"].unitsPerEm
k = SIZE / upem
defs = []
for d in "0123456789":
    pen = SVGPathPen(glyphs, ntos=lambda v: format(round(v, 1), "g"))
    glyphs[cmap[ord(d)]].draw(TransformPen(pen, (k, 0, 0, -k, 0, 0)))
    defs.append(f'<path id="d{d}" d="{pen.getCommands()}"/>')
rng = random.Random(7984)
uses = []
for dx, dy, step, row in ((0, 0, 6.6, 8.25), (2.9, 3.4, 6.6, 8.25)):
    for r in range(round(H / row)):
        for c in range(round(W / step)):
            x, y, d = (c * step + dx) % W, (r * row + dy) % H, rng.choice("0123456789")
            # Drawn again on the far side when it crosses an edge, so the tile repeats without a seam.
            for ox in (0, -W) if x + SIZE > W else (0,):
                for oy in (0, H) if y - SIZE < 0 else (0,):
                    uses.append(f'<use href="#d{d}" x="{round(x + ox, 1):g}" y="{round(y + oy, 1):g}"/>')
with open(sys.argv[2], "w") as f:
    f.write(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><defs>{"".join(defs)}</defs><g fill="#1a3e9c">{"".join(uses)}</g></svg>\n')
