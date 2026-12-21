"""uv run --with fonttools --with skia-pathops python scripts/font-outlines.py DIR
DIR contains Google Fonts ofl/<family> TTF and OFL.txt named <family>.ttf and <family>.txt.
"""
import pathops
import json, sys, zlib, shutil
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen

class Outline(BasePen):
    def command(self, op, *points):
        self.commands.append(op)
        for pt in points:
            self.commands.extend(str(round(x * scale)) for x in pt)
    def _moveTo(self, p): self.command('m', p)
    def _lineTo(self, p): self.command('l', p)
    def _curveToOne(self, a,b,p): self.command('b',p,a,b)
    def _qCurveToOne(self, a,p): self.command('q',p,a)

src = Path(sys.argv[1])
out = Path('../share-site/worker/public/fonts/v1')
out.mkdir(parents=True, exist_ok=True)
for family in sys.argv[2:] or ['greatvibes','notosansjp','notoserifjp','zenmarugothic']:
    shutil.copyfile(src/(family+'.txt'), out/(family+'.txt'))
    font = TTFont(src/(family+'.ttf'))
    scale = 1013 / .718 / font['head'].unitsPerEm
    for weight in ([400,700] if 'fvar' in font else [400]):
        glyphs = font.getGlyphSet(location={'wght':weight} if 'fvar' in font else None)
        packs = {}
        for code,name in font.getBestCmap().items():
            if code < 32 or code > 65535: continue
            pen = Outline(glyphs)
            pen.commands = []
            # Variable fonts can use overlapping contours for adjacent strokes.
            # Resolve nonzero winding before the renderer groups holes by parity.
            path = pathops.Path()
            glyphs[name].draw(path.getPen(glyphs))
            pathops.simplify(path).draw(pen)
            packs.setdefault(code//512, {})[chr(code)] = dict(ha=round(glyphs[name].width*scale),o=' '.join(pen.commands))
        for n, pack in packs.items():
            data = json.dumps(pack,ensure_ascii=False,separators=(',',':')).encode()
            (out/f'{family}-{weight}-{n}.bin').write_bytes(zlib.compress(data,9))
        print(family,weight,sorted(packs),flush=True)
