shader_type spatial;
// Legon ground: grass, bare laterite soil and paving blended by a painted weight map (R, G, B) made by tools/blender/build_world.py,
// each with its own colour/normal/roughness photo texture, sampled twice at different scales so the pattern never visibly repeats.
uniform sampler2D splat : filter_linear, repeat_disable;
uniform float world_half = 600.0;
uniform sampler2D g_col : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D g_nrm : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D g_rgh : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D s_col : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D s_nrm : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D s_rgh : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D p_col : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D p_nrm : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D p_rgh : filter_linear_mipmap_anisotropic, repeat_enable;
uniform float g_scale = 0.22;
uniform float s_scale = 0.3;
uniform float p_scale = 0.45;
uniform vec3 g_tint : source_color = vec3(1.0);
uniform vec3 s_tint : source_color = vec3(1.0);
varying vec3 wpos;
varying vec3 wnrm;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnrm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}
void fragment() {
	vec2 suv = (wpos.xz + vec2(world_half)) / (2.0 * world_half);
	vec3 w = texture(splat, suv).rgb;
	// beyond the painted map: a plain mix of grass and soil, eased in over the last 40 m so there is no streaking from the clamped edge
	float inside = 1.0 - smoothstep(world_half - 40.0, world_half, max(abs(wpos.x), abs(wpos.z)));
	w = mix(vec3(0.82, 0.18, 0.0), w, inside);
	float macro = vnoise(wpos.xz * 0.045) * 0.6 + vnoise(wpos.xz * 0.19) * 0.4;
	w.r *= 0.75 + 0.5 * macro; w.g *= 1.25 - 0.5 * macro;
	// bare soil only in patches: the painted soil weight says where it MAY show (road edges), noise decides where it does, the rest is lawn
	float sp = vnoise(wpos.xz * 0.33) * 0.6 + vnoise(wpos.xz * 1.9) * 0.4;
	float keep = smoothstep(0.4, 0.62, sp + (w.g - 0.5) * 0.4);
	w.r += w.g * (1.0 - keep); w.g *= keep;
	w /= max(w.r + w.g + w.b, 1e-3);
	float br = vnoise(wpos.xz * 0.31);
	vec2 u1 = wpos.xz, u2 = wpos.xz * 0.173 + vec2(0.37, 0.71);
	vec3 col = vec3(0.0), nm = vec3(0.0); float rg = 0.0;
	{ vec2 a = u1 * g_scale, b = u2 * g_scale; col += w.r * mix(texture(g_col, a).rgb, texture(g_col, b).rgb, br) * g_tint; nm += w.r * mix(texture(g_nrm, a).rgb, texture(g_nrm, b).rgb, br); rg += w.r * mix(texture(g_rgh, a).r, texture(g_rgh, b).r, br); }
	{ vec2 a = u1 * s_scale, b = u2 * s_scale; col += w.g * mix(texture(s_col, a).rgb, texture(s_col, b).rgb, br) * s_tint; nm += w.g * mix(texture(s_nrm, a).rgb, texture(s_nrm, b).rgb, br); rg += w.g * mix(texture(s_rgh, a).r, texture(s_rgh, b).r, br); }
	{ vec2 a = u1 * p_scale, b = u2 * p_scale; col += w.b * mix(texture(p_col, a).rgb, texture(p_col, b).rgb, br); nm += w.b * mix(texture(p_nrm, a).rgb, texture(p_nrm, b).rgb, br); rg += w.b * mix(texture(p_rgh, a).r, texture(p_rgh, b).r, br); }
	ALBEDO = col;
	ROUGHNESS = clamp(rg, 0.2, 1.0);
	// planar projection on the xz plane: tangent = +x, bitangent = +z, so the map can be applied in world space without mesh tangents
	vec3 t = nm * 2.0 - 1.0;
	vec3 nw = normalize(wnrm + (vec3(1, 0, 0) * t.x + vec3(0, 0, 1) * (-t.y)) * 0.9);
	NORMAL = normalize((VIEW_MATRIX * vec4(nw, 0.0)).xyz);
}
