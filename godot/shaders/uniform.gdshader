shader_type spatial;
// The body of a Rocketbox avatar in a uniform: the clothes pixels (marked in cloth_mask, made by tools/cloth_mask.py) are dyed camouflage, black, olive or desert,
// keeping the folds and shading of the original cloth; skin stays as it is (in whichever skin-tone variant the avatar wears).
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D cloth_mask : hint_default_black, filter_linear_mipmap, repeat_enable;
uniform vec3 c0 : source_color = vec3(0.17, 0.2, 0.11);
uniform vec3 c1 : source_color = vec3(0.27, 0.31, 0.17);
uniform vec3 c2 : source_color = vec3(0.4, 0.34, 0.2);
uniform vec3 c3 : source_color = vec3(0.1, 0.1, 0.07);
uniform float camo_scale = 6.0;
uniform float seed = 0.0;
uniform float roughness_cloth = 0.82;
uniform float fold_strength = 0.6;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int k = 0; k < 4; k++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; } return v; }

void fragment() {
	vec4 a = texture(albedo_tex, UV);
	float m = texture(cloth_mask, UV).r;
	float lum = dot(a.rgb, vec3(0.2126, 0.7152, 0.0722));
	float avg = max(dot(textureLod(albedo_tex, UV, 5.0).rgb, vec3(0.2126, 0.7152, 0.0722)), 0.01);
	float detail = mix(1.0, clamp(lum / avg, 0.4, 1.8), fold_strength);        // folds and creases of the cloth, without its old colour
	vec2 q = UV * camo_scale + vec2(seed, seed * 1.7);
	vec3 col = c0;
	col = mix(col, c1, smoothstep(0.42, 0.45, fbm(q)));
	col = mix(col, c2, smoothstep(0.55, 0.58, fbm(q * 1.7 + 11.3)));
	col = mix(col, c3, smoothstep(0.62, 0.64, fbm(q * 2.3 + 5.1)));
	ALBEDO = mix(a.rgb, col * detail, m);
	NORMAL_MAP = texture(normal_tex, UV).xyz;
	ROUGHNESS = mix(0.72, roughness_cloth, m);
}
