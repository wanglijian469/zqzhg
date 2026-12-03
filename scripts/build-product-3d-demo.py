"""Build the fictional agricultural implement used on the public 3D demo page."""
from collections import defaultdict
from itertools import product
import json
import math
from pathlib import Path
import struct

from PIL import Image, ImageDraw


GEOMETRY = defaultdict(list)


def quad(color, a, b, c, d):
    GEOMETRY[color].extend((a, b, c, a, c, d))


def box(color, center, size):
    for axis, sign in product(range(3), (-1, 1)):
        perp = [i for i in range(3) if i != axis]
        vertices = []
        for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            p = list(center)
            p[axis] += sign * size[axis] / 2
            p[perp[0]] += u * size[perp[0]] / 2
            p[perp[1]] += v * size[perp[1]] / 2
            vertices.append(p)
        quad(color, *vertices)


def disc(color, center, radius, half_width):
    x, y, z = center
    rings = []
    for side in (-1, 1):
        rings.append([(x + side * half_width, y + radius * math.cos(i * math.tau / 24),
                       z + radius * math.sin(i * math.tau / 24)) for i in range(24)])
    for i in range(24):
        j = (i + 1) % 24
        quad(color, rings[0][i], rings[0][j], rings[1][j], rings[1][i])
        for side, ring in zip((-1, 1), rings):
            GEOMETRY[color].extend(((x + side * half_width, y, z), ring[i], ring[j]))


def build():
    blue, gray, steel = (27, 111, 182), (48, 61, 72), (151, 169, 181)
    for z in (-0.62, 0, 0.62):
        box(blue, (0, 0.86, z), (3.55, 0.17, 0.16))
    for x in (-1.65, -0.76, 0.76, 1.65):
        box(blue, (x, 0.86, 0), (0.16, 0.18, 1.48))
    for x in (-0.34, 0.34):
        box(blue, (x, 1.12, -0.55), (0.13, 0.65, 0.15))
        box(steel, (x, 1.41, -0.65), (0.18, 0.13, 0.24))
    box(blue, (0, 1.42, -0.56), (0.8, 0.13, 0.15))
    for z in (-0.39, 0.42):
        box(gray, (0, 0.43, z), (3.35, 0.065, 0.065))
        for x in (-1.44, -0.96, -0.48, 0, 0.48, 0.96, 1.44):
            box(blue, (x, 0.65, z), (0.09, 0.48, 0.09))
            disc(steel, (x, 0.42, z), 0.32, 0.022)
            disc(gray, (x, 0.42, z), 0.09, 0.055)


def save_glb(out):
    doc = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}],
           "nodes": [{"mesh": 0}], "meshes": [{"primitives": []}],
           "buffers": [], "bufferViews": [], "accessors": [], "materials": []}
    binary = bytearray()
    for color, vertices in GEOMETRY.items():
        idx = len(doc["accessors"])
        bounds = list(zip(*vertices))
        doc["materials"].append({"doubleSided": True, "pbrMetallicRoughness": {
            "baseColorFactor": [(value / 255) ** 2.2 for value in color] + [1],
            "metallicFactor": 0.13, "roughnessFactor": 0.72}})
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(vertices) * 12})
        doc["accessors"].append({"bufferView": idx, "componentType": 5126, "count": len(vertices),
                                 "type": "VEC3", "min": [min(col) for col in bounds], "max": [max(col) for col in bounds]})
        doc["meshes"][0]["primitives"].append({"attributes": {"POSITION": idx}, "material": idx})
        for vertex in vertices:
            binary.extend(struct.pack("<3f", *vertex))
    doc["buffers"].append({"byteLength": len(binary)})
    content = json.dumps(doc, separators=(",", ":")).encode()
    content += b" " * (-len(content) % 4)
    out.write_bytes(struct.pack("<4s4I", b"glTF", 2, 28 + len(content) + len(binary),
                                len(content), 0x4E4F534A) + content + struct.pack("<2I", len(binary), 0x004E4942) + binary)


def save_cover(out):
    image = Image.new("RGB", (1000, 550), "#eef2f7")
    draw = ImageDraw.Draw(image)
    draw.ellipse((177, 350, 823, 480), fill="#dce4ed")
    faces = []
    for color, vertices in GEOMETRY.items():
        for a, b, c in zip(vertices[0::3], vertices[1::3], vertices[2::3]):
            points = [((x * .9 - z * .53) * 165 + 500, (x * .21 + z * .34 - y * .95) * 165 + 380) for x,y,z in (a,b,c)]
            a1, b1, c1 = [tuple(p[i] - a[i] for i in range(3)) for p in (b,c)] + [color]
            normal = (a1[1]*b1[2]-a1[2]*b1[1], a1[2]*b1[0]-a1[0]*b1[2], a1[0]*b1[1]-a1[1]*b1[0])
            length = math.sqrt(sum(x*x for x in normal)) or 1
            shade = .68 + .3 * abs(sum(x*y for x,y in zip(normal,(.25,.83,.37)))) / length
            depth = sum(x*.4 + z*.7 + y*.45 for x,y,z in (a,b,c))
            faces.append((depth, points, tuple(int(value * shade) for value in c1)))
    for _, points, color in sorted(faces, key=lambda face: face[0]):
        draw.polygon(points, fill=color)
    image.save(out, optimize=True)


if __name__ == "__main__":
    folder = Path(__file__).resolve().parents[1] / "web/public/assets"
    folder.mkdir(parents=True, exist_ok=True)
    build()
    save_glb(folder / "product-3d-sample.glb")
    save_cover(folder / "product-3d-sample.png")
