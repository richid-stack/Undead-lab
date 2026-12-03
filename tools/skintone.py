"""
Skin-tone variants for the Rocketbox avatars.

Microsoft Rocketbox has only a handful of dark-skinned adults, and almost none among the women, but a Legon campus is full of people with deep
brown skin. This script re-colours the SKIN of an avatar's head and body textures towards a target tone and leaves hair, eyes, teeth and clothes alone:

    python tools/skintone.py godot/assets/rocketbox-avatars            # every avatar folder in there

For each avatar it reads <prefix>_head_color.tga, takes the average colour of the face as the reference, and writes
<prefix>_head_color_t0.jpg ... and <prefix>_body_color_t0.jpg ...  (t0 medium brown, t1 brown, t2 dark brown, t3 deep brown) -
only tones that are darker than the avatar already is. godot/scripts/people.gd picks one at random for each walker.
How it works: pixels close to the reference skin colour in Lab space (lightness counted less, so shading and highlights stay inside the mask)
get their linear-RGB channels scaled by target/reference. Shading, pores and freckles survive because they are only scaled, not replaced.
"""
import os, sys
import numpy as np
from PIL import Image

TONES = [(124, 84, 60), (100, 66, 47), (80, 52, 38), (64, 41, 31)]      # average face colour (sRGB) of each tone

def to_lin(c): c = c / 255.0; return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def to_srgb(l): l = np.clip(l, 0, 1); return (np.where(l <= 0.0031308, l * 12.92, 1.055 * np.power(l, 1 / 2.4) - 0.055) * 255.0)

def lab(lin):
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]], np.float32)
    xyz = lin @ M.T / np.array([0.9505, 1.0, 1.089], np.float32)
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)

def face_reference(head: Image.Image):
    w, h = head.size; a = np.asarray(head.convert('RGB').crop((int(w * .38), int(h * .36), int(w * .62), int(h * .52))), np.float32)
    return a.reshape(-1, 3).mean(0)

def recolour(img: Image.Image, ref_rgb, target_rgb, lab_ref):
    a = np.asarray(img.convert('RGB'), np.float32); lin = to_lin(a)
    out = np.empty_like(a)
    k = to_lin(np.array(target_rgb, np.float32)) / np.maximum(to_lin(np.array(ref_rgb, np.float32)), 1e-4)
    step = 512                                                              # process in strips to keep memory small
    for y in range(0, a.shape[0], step):
        l = lin[y:y + step]; L = lab(l)
        d = np.sqrt(((L[..., 0] - lab_ref[0]) / 1.8) ** 2 + (L[..., 1] - lab_ref[1]) ** 2 + (L[..., 2] - lab_ref[2]) ** 2)
        m = np.clip(1 - (d - 13) / 14, 0, 1)[..., None]
        out[y:y + step] = to_srgb(l * (1 - m + m * k))
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))

def process(folder: str):
    tdir = os.path.join(folder, 'Textures')
    if not os.path.isdir(tdir): return
    heads = [f for f in os.listdir(tdir) if f.endswith('_head_color.tga')]
    if not heads: return
    pre = heads[0].replace('_head_color.tga', '')
    head = Image.open(os.path.join(tdir, heads[0])); body_p = os.path.join(tdir, f'{pre}_body_color.tga')
    body = Image.open(body_p) if os.path.exists(body_p) else None
    ref = face_reference(head); lab_ref = lab(to_lin(ref[None, None, :].astype(np.float32)))[0, 0]
    made = []
    for i, t in enumerate(TONES):
        if sum(t) >= sum(ref) * 0.97: continue                              # never lighten an avatar
        head_o = os.path.join(tdir, f'{pre}_head_color_t{i}.jpg')
        if not os.path.exists(head_o): recolour(head, ref, t, lab_ref).save(head_o, quality=93)
        if body is not None:
            body_o = os.path.join(tdir, f'{pre}_body_color_t{i}.jpg')
            if not os.path.exists(body_o): recolour(body, ref, t, lab_ref).save(body_o, quality=93)
        made.append(i)
    print(os.path.basename(folder), pre, 'face', tuple(int(x) for x in ref), '-> tones', made)

if __name__ == '__main__':
    root = sys.argv[1] if len(sys.argv) > 1 else 'godot/assets/rocketbox-avatars'
    for n in sorted(os.listdir(root)): process(os.path.join(root, n))
