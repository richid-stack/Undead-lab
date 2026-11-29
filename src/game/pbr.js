/**
 * pbr.js
 * Loads the real photographic PBR texture sets in public/textures/pbr/<name>/{color,normal,rough}.jpg
 * (CC0 materials from ambientCG and Poly Haven; see tools/pbr-sources.json and docs/ASSETS.md for every source).
 * A set that fails to load comes back as null so the caller can keep its procedural stand-in.
 */
import * as THREE from 'three';

const base = () => import.meta.env.BASE_URL + 'textures/pbr/';
const loader = new THREE.TextureLoader();

function tex(url, srgb) {
  return new Promise(res => loader.load(url, t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; res(t);
  }, undefined, () => res(null)));
}

/** { map, normalMap, roughnessMap } for a set, or null when the colour map is missing */
export async function pbr(name) {
  const [map, normalMap, roughnessMap] = await Promise.all([tex(base() + name + '/color.jpg', true), tex(base() + name + '/normal.jpg', false), tex(base() + name + '/rough.jpg', false)]);
  return map ? { map, normalMap, roughnessMap } : null;
}

/** the colour image of a set, for drawing into a canvas (windows on a real plaster wall, say) */
export function pbrImage(name) {
  return new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = base() + name + '/color.jpg'; });
}

/**
 * Breaks up the tiling of a big ground plane: the same map is read a second time at another scale and angle and the two are
 * blended by a slow noise, then patches of drier / richer colour are laid over it. Needs uv in metres / tile size.
 */
export function antiTile(mat, { dry = [1.16, 1.02, .7] } = {}) {
  mat.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', /* glsl */`
      #ifdef USE_MAP
        vec2 u0 = vMapUv;
        mat2 rot = mat2(.8, .6, -.6, .8);
        vec4 ta = texture2D(map, u0);
        vec4 tb = texture2D(map, rot * u0 * .31 + vec2(.37, .11));
        vec2 q = u0 * .045;
        float n1 = sin(q.x * 1.7 + sin(q.y * 2.3) * 1.5) * .5 + sin(q.y * 1.3 - q.x * .7) * .5;
        float n2 = sin(u0.x * .021 + 1.3) * sin(u0.y * .017 + .4) + sin(u0.x * .009 - u0.y * .013);
        vec4 texelColor = mix(ta, tb, smoothstep(-.4, .6, n1));
        texelColor.rgb *= mix(vec3(1.), vec3(${dry.map(v => v.toFixed(3)).join(',')}), smoothstep(-.2, .9, n2));
        diffuseColor *= texelColor;
      #endif`);
  };
  mat.customProgramCacheKey = () => 'antitile';
  return mat;
}
