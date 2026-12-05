shader_type spatial;
// Weathered plaster for the Legon buildings: the photo plaster (ambientCG) tinted per building by vertex colour, then dirtied the way tropical
// concrete and plaster really age: damp/dirt splash near the ground (COLOR.a = metres above the foot of the wall), long rain streaks,
// large soft patches of mould and fading, and a little grit everywhere.
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rough_tex : filter_linear_mipmap_anisotropic, repeat_enable;
uniform float tex_scale = 0.3;
uniform float grime = 1.0;
varying vec3 wpos;
varying vec3 wnrm;
varying vec4 vcol;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.1 + 7.3) * 0.3 + vnoise(p * 4.3 + 3.1) * 0.15; }

vec3 tri(sampler2D t, vec3 p, vec3 w) {
	return texture(t, p.zy).rgb * w.x + texture(t, p.xz).rgb * w.y + texture(t, p.xy).rgb * w.z;
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnrm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	vcol = COLOR;
}

void fragment() {
	vec3 w = pow(abs(wnrm), vec3(6.0)); w /= (w.x + w.y + w.z);
	vec3 p = wpos * tex_scale;
	vec3 col = tri(albedo_tex, p, w) * vcol.rgb;
	float rg = tri(rough_tex, p, w).r;
	// position along the wall, whichever way it faces
	float along = wpos.x * abs(wnrm.z) + wpos.z * abs(wnrm.x);
	bool band = vcol.a > 50.0;                                           // vertex alpha: metres above the foot of the wall, +100 on halls with the red-painted band
	float h = max(vcol.a - (band ? 100.0 : 0.0), 0.0);
	// splash zone: dirty and damp for the first metre or so
	float splash = (1.0 - smoothstep(0.15, 1.25, h + (fbm(vec2(along * 1.7, 3.0)) - 0.5) * 0.7)) * grime;
	// rain streaks: long vertical bands, strongest under the sunshades and roof edge
	float st = vnoise(vec2(along * 5.5, wpos.y * 0.22)) * vnoise(vec2(along * 13.0 + 4.0, wpos.y * 0.35));
	float streak = smoothstep(0.26, 0.55, st) * 0.16 * grime;
	// big patches: fading and mould
	float patch = fbm(vec2(along, wpos.y) * 0.22 + vec2(wpos.x * 0.03, wpos.z * 0.03));
	float mould = smoothstep(0.55, 0.8, fbm(vec2(along * 0.7, wpos.y * 0.5) + 11.0)) * 0.14 * grime * (1.0 - smoothstep(0.0, 3.0, h));
	col *= 0.9 + 0.2 * patch;
	col = mix(col, col * vec3(0.62, 0.54, 0.46), splash * 0.5);
	col = mix(col, col * vec3(0.62, 0.62, 0.6), streak);
	col = mix(col, col * vec3(0.55, 0.62, 0.45), mould);
	// grey-brown grit
	col *= 0.93 + 0.14 * vnoise(wpos.xz * 9.0 + wpos.y * 7.0);
	if (band) {                                                          // red-painted foot of the wall (about 0.9 m, with a slightly wavy top edge), scuffed by splashes
		float top = 0.92 + (vnoise(vec2(along * 2.0, 1.0)) - 0.5) * 0.06;
		float paint = 1.0 - smoothstep(top - 0.02, top + 0.02, h);
		vec3 red = vec3(0.34, 0.05, 0.035) * (0.8 + 0.4 * vnoise(wpos.xz * 11.0 + wpos.y * 9.0)) * (1.0 - 0.35 * splash);
		col = mix(col, red, paint);
	}
	col *= 1.45;                                                         // whitewash reads much brighter than the grey ambientCG scan (the reference photos show white and cream, not concrete grey)
	ALBEDO = clamp(col, 0.0, 1.0);
	ROUGHNESS = clamp(rg * 0.8 + 0.25 + splash * 0.2, 0.0, 1.0);
	// triplanar normal map without mesh tangents: each projection perturbs the normal in its own plane
	vec3 nx = texture(normal_tex, p.zy).rgb * 2.0 - 1.0;
	vec3 ny = texture(normal_tex, p.xz).rgb * 2.0 - 1.0;
	vec3 nz = texture(normal_tex, p.xy).rgb * 2.0 - 1.0;
	vec3 pert = vec3(0.0, nx.y, nx.x) * w.x + vec3(ny.x, 0.0, -ny.y) * w.y + vec3(nz.x, nz.y, 0.0) * w.z;
	vec3 nw = normalize(wnrm + pert * 0.6);
	NORMAL = normalize((VIEW_MATRIX * vec4(nw, 0.0)).xyz);
}
