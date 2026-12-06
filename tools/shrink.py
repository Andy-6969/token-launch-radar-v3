# tools/shrink.py: rewrite the screenshots as palette PNGs, about a third of their size, with no visible change.
#   python tools/shrink.py screenshots/*.png            (run after tools/shoot.mjs, before main.ts)
# The page is flat UI: a handful of theme colours plus their anti-aliased edges. Every theme colour of view.css and
# view.js goes into the palette as it is, so no chip, tag or ledger segment shifts hue; the other slots are filled
# from the image by median cut. No dithering, so text edges stay clean. Needs Pillow.
import sys
from PIL import Image

THEME = ('0d7d77 10773f 151821 2a46c9 3fd0b6 4a5060 7146b8 7a8090 7d93f0 8d93a1 a35f00 a9aebb b42330 b8bfd6 b9c3ee '
         'c3c7d0 c9cfdf cdb98d cdd5f6 d08a1e dadde3 dcd9cf def3f1 e3f2e8 e6eafb ecebe4 efe7fa f2f4fd f4f3ee f7f8fd '
         'f9e3e4 fafaf7 fbf0dc ffffff 000000').split()
COLOURS = 80


def shrink(path):
    im = Image.open(path).convert('RGB')
    fill = COLOURS - len(THEME)
    found = im.quantize(colors=fill, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).getpalette()[:fill * 3]
    palette = [int(h[i:i + 2], 16) for h in THEME for i in (0, 2, 4)] + found
    holder = Image.new('P', (1, 1))
    holder.putpalette(palette + [0] * (768 - len(palette)))
    before = len(open(path, 'rb').read())
    im.quantize(palette=holder, dither=Image.Dither.NONE).save(path, optimize=True)
    print(f'{path}: {before} -> {len(open(path, "rb").read())} bytes')


if __name__ == '__main__':
    for p in sys.argv[1:]:
        shrink(p)
