"""把截图（PNG）转成网站用的 WebP（宽 1800 像素）。用法：python3 to-webp.py <截图目录> <输出目录>"""
import os
import sys

from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
os.makedirs(dst, exist_ok=True)
for name in os.listdir(dst):
    if name.endswith('.webp'):
        os.remove(os.path.join(dst, name))
total = 0
for name in sorted(os.listdir(src)):
    if not name.endswith('.png'):
        continue
    im = Image.open(os.path.join(src, name)).convert('RGB')
    im = im.resize((1800, round(im.height * 1800 / im.width)), Image.LANCZOS)
    out = os.path.join(dst, name[:-4] + '.webp')
    im.save(out, 'WEBP', quality=80, method=6)
    total += os.path.getsize(out)
print(f'  WebP 共 {total // 1024} KB')
