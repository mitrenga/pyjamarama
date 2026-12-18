#!/usr/bin/env python3
"""Obraz CPC z paměti a stavu hradlového pole → PNG.

    from cpcscreen import render, save
    save('build/cpc/x.png', *render(ram, mode, inks, crtc))

`ram` je 64 KB, `inks` 17 hardwarových čísel barev (16 per + rámeček),
`crtc` registry 6845 (stačí R1, R6, R9, R12, R13). Je to pomůcka na dívání,
ne měřidlo – měří se bajty paměti a zápisy do hradlového pole.
"""
import struct, zlib

# hardwarové číslo barvy (0–31) → číslo firmwaru (0–26)
HARDWARE_TO_FIRMWARE = (13, 13, 19, 25, 1, 7, 10, 16, 7, 25, 24, 26, 6, 8, 15, 17,
                        1, 19, 18, 20, 0, 2, 9, 11, 4, 22, 21, 23, 3, 5, 12, 14)
LEVEL = (0, 128, 255)
BORDER = 16


def rgb(hardware):
    n = HARDWARE_TO_FIRMWARE[hardware & 31]
    return (LEVEL[(n // 3) % 3], LEVEL[n // 9], LEVEL[n % 3])


def pens(byte, mode):
    """Pera pixelů jednoho bajtu zleva doprava."""
    if mode == 0:
        return (((byte >> 7) & 1) | ((byte >> 3) & 1) << 1 | ((byte >> 5) & 1) << 2 | ((byte >> 1) & 1) << 3,
                ((byte >> 6) & 1) | ((byte >> 2) & 1) << 1 | ((byte >> 4) & 1) << 2 | (byte & 1) << 3)
    if mode == 1:
        return tuple(((byte >> (7 - k)) & 1) | ((byte >> (3 - k)) & 1) << 1 for k in range(4))
    return tuple((byte >> (7 - k)) & 1 for k in range(8))


def address(crtc, row, line, column):
    """Adresa bajtu: řádek znaku, řádek rastru v něm, sloupec bajtu."""
    ma = ((crtc[12] & 0x3F) << 8 | crtc[13]) + row * crtc[1] + (column >> 1)
    return ((ma & 0x3000) << 2) | ((line & 7) << 11) | ((ma & 0x3FF) << 1) | (column & 1)


def render(ram, mode, inks, crtc=None, border=BORDER):
    """→ (řádky RGB, šířka). 640 bodů na řádek, každý řádek rastru dvakrát."""
    crtc = crtc or [63, 40, 46, 0x8E, 38, 0, 25, 30, 0, 7, 0, 0, 0x30, 0]
    cols, rows, lines = crtc[1] * 2, crtc[6], crtc[9] + 1
    width = cols * 8 + 2 * border * 2
    edge = bytes(rgb(inks[16]))
    colours = [bytes(rgb(i)) for i in inks[:16]]
    repeat = {0: 4, 1: 2, 2: 1}[mode]
    out = [edge * width] * (border * 2)
    for row in range(rows):
        for line in range(lines):
            px = bytearray(edge * (border * 2))
            for col in range(cols):
                for p in pens(ram[address(crtc, row, line, col)], mode):
                    px += colours[p] * repeat
            px += edge * (border * 2)
            out.append(bytes(px))
            out.append(bytes(px))
    out += [edge * width] * (border * 2)
    return out, width


def save(path, rows, width):
    raw = b''.join(b'\x00' + r for r in rows)

    def chunk(tag, payload):
        return (struct.pack('>I', len(payload)) + tag + payload
                + struct.pack('>I', zlib.crc32(tag + payload) & 0xFFFFFFFF))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, len(rows), 8, 2, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))


def machine_png(path, m):
    """Snímek ze stavu stroje `cpcemu.Machine`."""
    save(path, *render(m.mem.ram, m.mode, m.inks, m.crtc))
