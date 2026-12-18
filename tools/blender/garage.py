"""Dimensions in metres, Y up, nose toward -Z. Batch each finish at its pivot."""
from collections import defaultdict
from math import cos, sin, copysign, pi, tau
from pathlib import Path
from random import Random

import bpy
import bmesh
from mathutils import Vector

out = Path(__file__).resolve().parents[2] / 'public/models'
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
parts = defaultdict(lambda: ([], []))
rand = Random(2025)


def skin(name, rows):
    verts, faces = parts[name]
    n = len(rows[0])
    start = len(verts)
    for j, row in enumerate(rows):
        base = len(verts)
        verts.extend((x, -z, y) for x, y, z in row)
        if j:
            for i in range(n):
                a, b = base+i, base+(i+1) % n
                faces.append((a-n, b-n, b, a))
    faces.append(tuple(reversed(range(start, start+n))))
    faces.append(tuple(range(base, base+n)))


def power(x, k):
    return copysign(abs(x)**k, x)


def loft(name, sections, k=.55, n=24):
    skin(name, [[(x+w*power(cos(i*tau/n), k), y+h*power(sin(i*tau/n), k), z)
                 for i in range(n)] for x, y, z, w, h in sections])


def pad(name, x, y, z, w, h, depth, k=.45, n=20):
    loft(name, [(x, y, z+depth*power(sin(a), k), w*cos(a)**k, h*cos(a)**k)
                for a in [-1.57, -1.45, -1.21, -.78, 0, .78, 1.21, 1.45, 1.57]], k, n)


def tube(name, points, n=12, flat=1):
    rows = []
    vec = [Vector(p[:3]) for p in points]
    for i, (p, point) in enumerate(zip(vec, points)):
        tangent = (vec[min(i+1, len(vec)-1)]-vec[max(i-1, 0)]).normalized()
        if i == 0:
            right = tangent.orthogonal()
        up = tangent.cross(right).normalized()
        right = up.cross(tangent)
        rows.append([p+point[3]*(right*cos(a*tau/n)+up*(flat*sin(a*tau/n))) for a in range(n)])
    skin(name, rows)


def export(filename):
    for name, (verts, faces) in parts.items():
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts, [], faces)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        for p in mesh.polygons:
            p.use_smooth = len(p.vertices) == 4
        bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
    bpy.ops.export_scene.gltf(filepath=str(out / (filename+'.glb')), export_format='GLB',
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=15, export_draco_normal_quantization=10,
        export_materials='NONE', export_yup=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    parts.clear()


# Survival cell, inner crash padding, rolled edge and pinstripe.
loft('carbon', [(0, .4, -.61, .178, .16), (0, .455, -.39, .29, .202),
                (0, .5, -.268, .342, .197), (0, .47, -.195, .34, .18)])
pad('carbon', 0, .31, .128, .45, .12, .49)
for s in [-1, 1]:
    sections = [(.152, .638, -.35, .082), (.204, .663, -.27, .094),
                (.276, .692, -.135, .09), (.324, .708, .06, .081),
                (.333, .731, .27, .077), (.326, .824, .46, .101)]
    loft('carbon', [(s*x, y-.14, z, w, .173) for x, y, z, w in sections], .27)
    loft('paint', [(s*x, y+.018, z, w*1.04, .028) for x, y, z, w in sections], .4)
    loft('gold', [(s*(x-.57*w), y+.045, z, .006, .002) for x, y, z, w in sections])
    loft('padding', [(s*(x-w), y-.017, z, .031, .052) for x, y, z, w in sections])
    for j in range(6):
        pad('metal', s*(.254+.023*j), .718+j*.008, -.16+.051*j, .005, .002, .005, 1, 8)
    # Mirror fairings and twin supports.
    tube('carbon', [(s*.255, .715, -.18, .019), (s*.375, .773, -.236, .012),
                    (s*.492, .813, -.256, .01)])
    tube('paint', [(s*.302, .712, -.13, .012), (s*.49, .768, -.194, .009),
                   (s*.53, .82, -.242, .013)])
    pad('paint', s*.487, .854, -.26, .111, .048, .059, .45, 36)
    pad('carbon', s*.487, .854, -.213, .107, .043, .017, .38)
    pad('gold', s*.522, .899, -.246, .093, .002, .024)
    # Wheel and hands share a steering column origin.
    pad('wheelCarbon', s*.087, -.002, 0, .028, .063, .014, .39)
    pad('wheelMetal', s*.097, -.007, -.028, .041, .043, .004)
    tube('wheelGrip', [(s*.085, -.046, 0, .014), (s*.122, -.062, 0, .016),
                       (s*.14, -.041, 0, .018), (s*.132, .031, 0, .018),
                       (s*.119, .061, 0, .019), (s*.083, .047, 0, .014)], 22)
    pad('wheelSuit', s*.142, -.005, .012, .033, .055, .029, .74)
    for j in range(4):
        x, y = s*(.138-.003*abs(j-1)), .034-.022*j
        tube('wheelSuit', [(x, y, .029, .011), (x+s*.024, y, .017, .012),
                           (x+s*.021, y, -.011, .011), (x, y, -.025, .009),
                           (x-s*.016, y, -.007, .008)])
        tube('wheelStitch', [(x+s*.018, y, .034, .001), (x+s*.027, y, .023, .0012),
                             (x+s*.028, y, .006, .001)], 6)
    tube('wheelSuit', [(s*.142, -.023, .023, .025), (s*.124, .004, .03, .017),
                       (s*.11, .024, .023, .013), (s*.109, .03, .02, .009)], 20)
    pad('wheelPatch', s*.155, -.018, .038, .017, .036, .006, .62)
    for edge in [-1, 1]:
        tube('wheelStitch', [(s*(.151+edge*.016), -.052, .055, .00083),
              (s*(.15+edge*.016), -.026, .045, .00078),
              (s*(.15+edge*.016), -.008, .044, .00078),
              (s*(.15+edge*.014), .019, .038, .00074),
              (s*(.145+edge*.008), .038, .034, .0005)], 6)
    for j in range(3):
        pad('wheelStitch', s*(.148+.004*j), .008-.006*j, .045, .009, .0013, .001)
    tube('wheelSuit', [(s*.146, -.031, .017, .032), (s*.154, -.06, .048, .037),
                       (s*.156, -.076, .063, .039)], 22)
    tube('wheelRed', [(s*.155, -.059, .047, .038), (s*.155, -.065, .053, .039)], 22)
    for j, color in enumerate(['Blue', 'Red', 'Gold']):
        x, y = s*(.078+j*.006), .046-j*.023
        pad('wheelMetal', x, y, .015, .009, .009, .003, 1)
        pad('wheel'+color, x, y, .018, .007, .007, .004, 1)
    for j in range(4):
        pad('wheelMetal', s*.067, .05-j*.032, .016, .002, .002, .002, 1, 8)
    # Diffuser edge, brake fence and rear crash structure hardware at LOD0.
    for i in range(3):
        x = s*(.55+.032*i)
        loft('diffuser', [(x, .131, 1.63, .005, .033), (x, .163, 1.94, .004, .062),
                          (x, .214, 2.23, .003, .11)], .26, 8)
    for i in range(6):
        tube('diffuser', [(s*.095, .32+i*.023, 2.14, .009),
                          (s*.17, .315+i*.023, 2.095, .007)], 7)

pad('wheelCarbon', 0, .002, 0, .093, .069, .015, .22, 40)
pad('wheelGrip', 0, .019, .014, .066, .037, .003, .2)
for x, color in [(-.058, 'Gold'), (0, 'Red'), (.058, 'Blue')]:
    for j in range(24):
        a = j*tau/24
        pad('wheelGrip', x+.016*sin(a), -.041+.016*cos(a), .019, .0014, .0014, .0028, .55, 6)
    pad('wheelGrip', x, -.041, .016, .018, .018, .004, 1)
    pad('wheel'+color, x, -.041, .022, .014, .014, .005, 1)
    pad('wheelGrip', x, -.041, .028, .005, .012, .003)
    pad('wheelStitch', x, -.033, .031, .0013, .004, .0008)

hoop = []
for i in range(-40, 41):
    a = i*pi/80
    hoop.append((.36*sin(a), 1.177-.11*(1-cos(a)), .31-.694*cos(a), .033+.009*abs(sin(a))))
tube('hoop', hoop, 24)
tube('gold', [(x, y+.008, z+r*1.007, .0025) for x, y, z, r in hoop], 8)
tube('pillar', [(0, .675, -.291, .039), (0, .734, -.308, .019),
                (0, 1.109, -.377, .013), (0, 1.161, -.385, .032)], 24)
pad('paint', 0, .689, -.285, .083, .023, .064)
for s in [-1, 1]:
    tube('hoop', [(s*.36, 1.067, .306, .042), (s*.355, .785, .36, .058)], 20)
    for z in [-.301, -.267]:
        pad('metal', s*.052, .711, z, .006, .004, .006, 1, 8)
diffuser = parts.pop('diffuser')
export('driver')

# Keep the aero surfaces separate from the animated wing, suspension and
# wheels. Each sidepod receives its team-specific atlas at load time.
parts['diffuser'] = diffuser
body = [(-2.70, .018, .19, .215), (-2.51, .112, .18, .26), (-1.52, .16, .21, .42),
        (-.5, .32, .14, .62), (.12, .37, .14, .72), (.76, .34, .17, .73),
        (1.6, .22, .18, .51), (2.12, .035, .26, .34)]
for lod, count in enumerate([36, 14, 8]):
    shape = body if lod == 0 else [body[0], body[2], body[3], (.41, .36, .17, .91), body[6], body[7]]
    loft('shell'+str(lod), [(0, (a+b)/2, z, w, (b-a)/2) for z, w, a, b in shape], .81, count)
    if lod < 2:
        loft('pod'+str(lod), [(0, .325, -.52, .07, .125), (.028, .40, -.35, .28, .22),
                              (.022, .43, .02, .31, .25), (-.013, .35, .87, .265, .17),
                              (-.052, .245, 1.56, .102, .049)], .72, count)
export('rival')

# Foliage volumes. Unit height, rooted just below the terrain.
for i in range(3):
    name = 'canopy'+str(i)
    tube(name, [(0, -.5, 0, .035), (.024, .345, 0, .011)], 7)
    for j in range(22):
        a = j*2.4
        y = -.17+.027*j
        radius = (.33-.012*j) if i == 0 else .215+.065*sin(j*.2)
        d = radius*(.4+rand.random()*.48)
        x, z = d*cos(a), d*sin(a)
        w = radius*(.55+rand.random()*.4)
        h = .052 if i == 0 else (.107 if i == 1 else .16)
        tube(name, [(0, y-.115, 0, .013), (x, y, z, .006)], 4)
        skin(name, [[(x+cos(k*tau/8)*w*m*rand.uniform(.68, 1.19), y+v*h,
                      z+sin(k*tau/8)*w*m*rand.uniform(.72, 1.15)) for k in range(8)]
                    for v, m in [(-.87, .17), (-.29, 1), (.29, .79), (1, .1)]])
for j in range(4):
    tube('impact', [(0, j*.255, 0, .32), (0, j*.255+.04, 0, .36),
                    (0, j*.255+.209, 0, .36), (0, j*.255+.248, 0, .32)], 14)
pad('module', 0, .57, 0, .315, .57, .69, .19)
for j in range(5):
    pad('rocks', rand.uniform(-1, 1), .04, rand.uniform(-1, 1), .49, rand.uniform(.3, .83), .53, .76, 7)
export('circuit')
