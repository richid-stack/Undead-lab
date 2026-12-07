"""
Cloth masks for the Rocketbox avatars, so that soldiers can wear uniforms.

    python tools/cloth_mask.py godot/assets/rocketbox-avatars

For each avatar it writes <prefix>_body_cloth.png next to the body texture: white where the body texture is clothes (and shoes), black where it is skin.
Skin is found by hue: pixels with the same red/green/blue ratios as the avatar's face (at any brightness), in big patches (arms, legs, hands), grown by a few pixels so no skin edge gets dyed. Khaki, olive, grey, blue and black clothes have other ratios.
godot/shaders/uniform.gdshader uses the mask to dye only the clothes in camouflage, black or olive, at run time, over whichever skin-tone variant the avatar wears.
"""
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from skintone import face_reference

def process(folder: str):
    tdir = os.path.join(folder, 'Textures')
    if not os.path.isdir(tdir): return
    heads = [f for f in os.listdir(tdir) if f.endswith('_head_color.tga')]
    if not heads: return
    pre = heads[0].replace('_head_color.tga', ''); body_p = os.path.join(tdir, f'{pre}_body_color.tga')
    if not os.path.exists(body_p): return
    out = os.path.join(tdir, f'{pre}_body_cloth.png')
    if os.path.exists(out) and '--force' not in sys.argv: return
    head = Image.open(os.path.join(tdir, heads[0])); ref = face_reference(head); rg0 = ref[0] / (ref[1] + 1.0); gb0 = ref[1] / (ref[2] + 1.0)
    body = np.asarray(Image.open(body_p).convert('RGB'), np.float32)
    r, g, bl = body[..., 0], body[..., 1], body[..., 2]
    rg = r / (g + 1.0); gb = g / (bl + 1.0)
    skin_like = (np.abs(rg - rg0) < 0.15) & (np.abs(gb - gb0) < 0.28) & (r > 30)      # the hue of this avatar's face, at any brightness
    skin = gaussian_filter(skin_like.astype(np.float32), 5.0) > 0.45                   # skin is in big patches (arms, legs, hands), cloth is not
    skin = binary_dilation(skin, iterations=3)                                         # keep a margin so no skin edge gets dyed
    occ = body.sum(-1) > 30
    frac = float(((~skin) & occ).sum() / max(occ.sum(), 1))
    if frac < 0.45:                                                                    # beige or brown clothes look like this avatar's skin: no reliable mask, no uniform
        print(os.path.basename(folder), pre, 'cloth fraction', round(frac, 2), '- skipped'); return
    cloth = gaussian_filter((~skin).astype(np.float32), 0.8)
    Image.fromarray((np.clip(cloth, 0, 1) * 255).astype(np.uint8), 'L').save(out)
    print(os.path.basename(folder), pre, 'cloth fraction', round(frac, 2))

if __name__ == '__main__':
    root = sys.argv[1] if len(sys.argv) > 1 else 'godot/assets/rocketbox-avatars'
    for n in sorted(os.listdir(root)): process(os.path.join(root, n))
