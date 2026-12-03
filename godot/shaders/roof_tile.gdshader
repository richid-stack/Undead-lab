shader_type spatial;
// Clay pantiles for the Legon roofs (reference photos: orange-red pitched roofs). The tiles are photo scans (ambientCG RoofingTiles014A, and the
// weathered, mossy RoofingTiles007 on about a quarter of the roofs; CC0), laid out in the plane of each roof face: u runs across the slope,
// v runs down it, so the barrels always run with the water whichever way the face points. COLOR.rgb tints the roof, COLOR.a is the variant (1 fresh, 2 weathered).
uniform sampler2D tile_col : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tile_nrm : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tile_rgh : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D old_col : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D old_nrm : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D old_rgh : filter_linear_mipmap_anisotropic, repeat_enable;
uniform float tile_size = 4.2;     // metres covered by one repeat of RoofingTiles014A
uniform float old_size = 2.4;      // ... and of RoofingTiles007
varying vec3 wpos;
varying vec3 wnrm;
varying vec4 vcol;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnrm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	vcol = COLOR;
}

void fragment() {
	vec2 hn = wnrm.xz;
	vec2 down = length(hn) > 0.05 ? normalize(hn) : vec2(1.0, 0.0);      // the way water runs off this face
	vec2 side = vec2(-down.y, down.x);
	float s = dot(wpos.xz, down) / max(wnrm.y, 0.35);                      // metres down the slope, measured along the roof
	float t = dot(wpos.xz, side);
	bool old = vcol.a > 1.5;
	vec2 uv = old ? vec2(t, s) / old_size : vec2(t, s) / tile_size;
	vec3 col = old ? texture(old_col, uv).rgb : texture(tile_col, uv).rgb;
	vec3 nm = (old ? texture(old_nrm, uv).rgb : texture(tile_nrm, uv).rgb) * 2.0 - 1.0;
	float rg = old ? texture(old_rgh, uv).r : texture(tile_rgh, uv).r;
	// the scans are a little muted: push them towards the saturated orange-red of the real roofs, and break the repeat with large soft patches
	col = mix(col, col * vec3(1.55, 0.68, 0.48), 0.85);
	float patch = vnoise(wpos.xz * 0.21) * 0.6 + vnoise(wpos.xz * 0.9 + 4.0) * 0.4;
	col *= 0.8 + 0.4 * patch;
	float algae = smoothstep(0.62, 0.85, vnoise(wpos.xz * 0.3 + 9.0));
	col = mix(col, col * vec3(0.55, 0.6, 0.42), algae * (old ? 0.5 : 0.22));
	ALBEDO = clamp(col * vcol.rgb * 0.75, 0.0, 1.0);
	ROUGHNESS = clamp(rg * 0.9 + 0.1, 0.0, 1.0);
	vec3 T = vec3(side.x, 0.0, side.y);
	vec3 up = -vec3(down.x, 0.0, down.y);
	vec3 B = normalize(up - wnrm * dot(up, wnrm));
	vec3 nw = normalize(wnrm + T * nm.x * 0.9 + B * nm.y * 0.9);
	NORMAL = normalize((VIEW_MATRIX * vec4(nw, 0.0)).xyz);
}
