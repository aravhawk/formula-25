"""Bake one periodic twill tile in Cycles. Pack linear data, never display RGB."""
import ctypes as ct
import ctypes.util
from pathlib import Path

import bpy
import numpy as np

out = Path(__file__).resolve().parents[2] / 'public/textures'
out.mkdir(parents=True, exist_ok=True)
webp = ct.CDLL(ctypes.util.find_library('webp') or 'libwebp.so')
webp.WebPEncodeLosslessRGB.restype = ct.c_size_t


def save(name, *channels):
    image = np.clip(np.stack(channels, axis=-1)*255+.5, 0, 255).astype('uint8')
    h, w, _ = image.shape
    data = ct.c_void_p()
    size = webp.WebPEncodeLosslessRGB(ct.c_void_p(image.ctypes.data), w, h, w*3, ct.byref(data))
    assert size
    (out / (name+'.webp')).write_bytes(ct.string_at(data, size))
    webp.WebPFree(data)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.device = 'CPU'
prefs = bpy.context.preferences.addons['cycles'].preferences
for backend in ['OPTIX', 'CUDA']:
    try:
        prefs.compute_device_type = backend
        prefs.refresh_devices()
        if any(d.type == backend for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == backend
            scene.cycles.device = 'GPU'
            break
    except (TypeError, RuntimeError):
        continue
print('Cycles', scene.cycles.device, flush=True)

n = 256
y, x = np.mgrid[0:n+1, 0:n+1]/n
u, v = (x+y)*8, (x-y)*8
warp = (np.floor(u)-np.floor(v)) % 4 < 2
t = np.where(warp, u, v)
height = np.sin(np.pi*t)**2*.65 + .35*np.sin(np.pi*np.where(warp, v, u)/2)**2
height += .043*np.cos(8*np.pi*t)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=n, y_subdivisions=n, size=2)
tile = bpy.context.object
for vert in tile.data.vertices:
    a, b = (round((p+1)*n/2) for p in vert.co[:2])
    vert.co.z = .018*height[b, a]
tile.data.update()
material = bpy.data.materials.new('Weave')
tile.data.materials.append(material)
material.use_nodes = True
nodes = material.node_tree.nodes
target = nodes.new('ShaderNodeTexImage')
target.image = bpy.data.images.new('occlusion', n, n, float_buffer=True, is_data=True)
nodes.active = target
bpy.ops.object.bake(type='AO', margin=0)
ao = np.array(target.image.pixels[:]).reshape(n, n, 4)[:, :, 0]
assert .1 < ao.mean() <= 1
h = height[:-1, :-1]
dx, dy = [np.roll(h, -1, axis=i)-np.roll(h, 1, axis=i) for i in [1, 0]]
curvature = sum(2*h-np.roll(h, 1, axis=i)-np.roll(h, -1, axis=i) for i in [0, 1])
save('twill', .5-.42*dx, .5-.42*dy, ao)
save('resin', .5+curvature, .31+.2*(1-h), .25+.5*warp[:-1, :-1])
rng = np.random.default_rng(25)
y, x = np.mgrid[-256:256, -256:256]
r = np.hypot(x, y)
wear = rng.normal(0, .08, 1100)[(r*3).astype(int)]
save('rotor', .48+np.round(wear, 2), .31+wear*.6, .24+wear*.4)
