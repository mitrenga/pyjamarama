#!/usr/bin/env python3
"""Obraz C64 z paměti a registrů VIC → PNG (hires bitmapa + sprajty).

    from c64screen import render, save
    save('build/c64/x.png', render(mem, vic))     # mem 64 KB, vic 64 registrů

Kreslí to, co program používá: hires bitmapu `$E000` s barvami z matice
`$CC00` a osm hires sprajtů (ukazatele `$CFF8`, banka 3) se zdvojením
a prioritou. Je to pomůcka na dívání, ne měřidlo – měří se bajty paměti.
Barvy: paleta Pepto (PAL), stejná jako ve snímcích z VICE.
"""
import struct, zlib

PEPTO = [(0, 0, 0), (255, 255, 255), (104, 55, 43), (112, 164, 178), (111, 61, 134),
         (88, 141, 67), (53, 40, 121), (184, 199, 111), (111, 79, 37), (67, 57, 0),
         (154, 103, 89), (68, 68, 68), (108, 108, 108), (154, 210, 132), (108, 94, 181),
         (149, 149, 149)]
W, H = 384, 272
X0, Y0 = 32, 36                 # okno 320 x 200 v rámečku snímku VICE


def render(mem, vic, bank=0xC000, sprites=True):
    bitmap = bank + (0x2000 if vic[0x18] & 8 else 0)
    matrix = bank + (vic[0x18] >> 4) * 0x400
    px = [[vic[0x20] & 15] * W for _ in range(H)]
    den = vic[0x11] & 0x10
    back = set()
    if den:
        for row in range(25):
            for col in range(40):
                c = mem[matrix + row * 40 + col]
                for line in range(8):
                    b = mem[bitmap + (row * 40 + col) * 8 + line]
                    y = Y0 + row * 8 + line
                    for bit in range(8):
                        x = X0 + col * 8 + bit
                        if b & (0x80 >> bit):
                            px[y][x] = c >> 4
                        else:
                            px[y][x] = c & 15
                            back.add((x, y))
    if sprites and den:
        for n in range(7, -1, -1):
            if not vic[0x15] & (1 << n):
                continue
            sx = vic[n * 2] | (0x100 if vic[0x10] & (1 << n) else 0)
            sy = vic[n * 2 + 1]
            data = bank + mem[matrix + 0x3F8 + n] * 64
            ex, ey = 2 if vic[0x1D] & (1 << n) else 1, 2 if vic[0x17] & (1 << n) else 1
            behind = vic[0x1B] & (1 << n)
            for line in range(21):
                for bit in range(24):
                    if not mem[data + line * 3 + bit // 8] & (0x80 >> (bit % 8)):
                        continue
                    for dy in range(ey):
                        for dx in range(ex):
                            x = X0 + sx - 24 + bit * ex + dx
                            y = Y0 + sy - 50 + line * ey + dy
                            if X0 <= x < X0 + 320 and Y0 <= y < Y0 + 200:
                                if behind and (x, y) not in back:
                                    continue
                                px[y][x] = vic[0x27 + n] & 15
    return px


def save(path, px, scale=1):
    rows = b''
    for r in px:
        line = b''.join(bytes(PEPTO[c]) * scale for c in r)
        rows += (b'\0' + line) * scale
    w, h = len(px[0]) * scale, len(px) * scale

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xFFFFFFFF)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
                           + chunk(b'IDAT', zlib.compress(rows, 6)) + chunk(b'IEND', b''))
