# Placeholder profile photo (Max, 2026-12-15): a grey woman figure, ordered dither, two greys, so it is
# clearly not a real photo. Pure Python, no image library.
# Run: python3 scripts/placeholder-face.py src/redesign/assets/profile
# It writes placeholderFace.png (124 pt at 3x) and placeholderFaceSmall.png (40 pt at 3x).
import math, struct, sys, zlib

def ell(x, y, cx, cy, rx, ry):
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2

def smooth(d, w=0.04):  # inside -> 1, soft edge
    return max(0.0, min(1.0, (1.0 - d) / w))

def lum(x, y):
    # background: soft light from the upper left
    v = 0.42 - 0.22 * math.hypot(x - 0.25, y - 0.2)
    # long hair behind the head, down to the shoulders
    hair = max(smooth(ell(x, y, 0.5, 0.42, 0.27, 0.29)),
               smooth(ell(x, y, 0.5, 0.64, 0.27, 0.22)))
    v = v * (1 - hair) + 0.06 * hair
    # body and shoulders
    body = smooth(ell(x, y, 0.5, 1.10, 0.47, 0.34))
    v = v * (1 - body) + (0.70 - 0.45 * max(0.0, x - 0.35)) * body
    # neck
    neck = smooth(ell(x, y, 0.5, 0.68, 0.075, 0.14))
    v = v * (1 - neck) + (0.62 - 0.9 * max(0.0, x - 0.47)) * neck
    # face
    f = smooth(ell(x, y, 0.5, 0.46, 0.15, 0.195), 0.08)
    shade = 0.95 - 0.9 * max(0.0, x - 0.47) - 0.5 * max(0.0, y - 0.5)
    v = v * (1 - f) + shade * f
    fr = 1.0 if (y < 0.36 + 0.02 * math.cos((x - 0.5) * 9)) else 0.0  # straight-cut fringe
    fr *= hair
    v = v * (1 - fr) + 0.06 * fr
    return max(0.0, min(1.0, v))

BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]

def render(size, cell, out, dark=(0x26, 0x26, 0x26), light=(0xAD, 0xAD, 0xAD)):
    n = size // cell
    rows = []
    for py in range(size):
        cy = py // cell
        row = bytearray([0])
        for px in range(size):
            cx = px // cell
            v = lum((cx + 0.5) / n, (cy + 0.5) / n)
            t = (BAYER[cy % 4][cx % 4] + 0.5) / 16
            row += bytes(light if v > t else dark)
        rows.append(bytes(row))
    raw = b''.join(rows)
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) \
        + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(out, 'wb').write(png)

if __name__ == '__main__':
    d = sys.argv[1]
    render(372, 4, f'{d}/placeholderFace.png')     # 124 pt, 62 dither cells across
    render(120, 2, f'{d}/placeholderFaceSmall.png')  # 40 pt, 40 cells across
