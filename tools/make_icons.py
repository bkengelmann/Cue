"""Draws Cue's icon: a ghost light (one bare bulb on a stand) glowing on black velvet."""
import sys, os
from PIL import Image, ImageDraw, ImageFilter

out = sys.argv[1] if len(sys.argv) > 1 else 'icons'
S = 1024
img = Image.new('RGB', (S, S), (8, 7, 10))
glow = Image.new('L', (S, S), 0)
g = ImageDraw.Draw(glow)
cx, cy = S // 2, int(S * 0.36)
for r, a in [(430, 40), (300, 80), (200, 140), (130, 220)]:
    g.ellipse([cx - r, cy - r, cx + r, cy + r], fill=a)
glow = glow.filter(ImageFilter.GaussianBlur(70))
amber = Image.new('RGB', (S, S), (241, 166, 74))
img = Image.composite(amber, img, glow.point(lambda v: int(v * 0.55)))

d = ImageDraw.Draw(img)
line = (241, 166, 74)
w = 26
# stand: pole, cage collar, tripod base
d.line([cx, cy + 120, cx, int(S * 0.80)], fill=line, width=w)
d.rounded_rectangle([cx - 60, cy + 96, cx + 60, cy + 150], radius=14, fill=(60, 40, 22), outline=line, width=14)
base_y = int(S * 0.80)
d.line([cx - 190, base_y + 70, cx, base_y], fill=line, width=w)
d.line([cx + 190, base_y + 70, cx, base_y], fill=line, width=w)
d.line([cx, base_y, cx, base_y + 80], fill=line, width=w)
# bulb
r = 118
d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 214, 150), outline=(255, 236, 200), width=10)
core = Image.new('L', (S, S), 0)
ImageDraw.Draw(core).ellipse([cx - 60, cy - 60, cx + 60, cy + 60], fill=255)
core = core.filter(ImageFilter.GaussianBlur(30))
img = Image.composite(Image.new('RGB', (S, S), (255, 248, 230)), img, core)
d = ImageDraw.Draw(img)
# filament
d.line([cx - 26, cy + 96, cx - 18, cy + 8], fill=(150, 90, 40), width=7)
d.line([cx + 26, cy + 96, cx + 18, cy + 8], fill=(150, 90, 40), width=7)
d.arc([cx - 30, cy - 34, cx + 30, cy + 26], start=180, end=360, fill=(200, 110, 30), width=9)
d.line([cx - 30, cy - 4, cx - 18, cy + 8], fill=(200, 110, 30), width=8)
d.line([cx + 30, cy - 4, cx + 18, cy + 8], fill=(200, 110, 30), width=8)

os.makedirs(out, exist_ok=True)
for name, size in [('icon-512.png', 512), ('icon-192.png', 192), ('apple-touch-icon.png', 180)]:
    img.resize((size, size), Image.LANCZOS).save(os.path.join(out, name), optimize=True)
print('icons written to', out)
