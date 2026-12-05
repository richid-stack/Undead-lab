shader_type spatial;
render_mode cull_disabled, diffuse_burley;
// Scanned leaves: one quad per leaf carrying a piece of the scan's leaf atlas. The atlas has a black background instead of an alpha channel,
// so anything almost black is cut away. A little back-light makes sunlit canopies glow the way real leaves do.
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D orm_tex : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float cutoff = 0.06;
// Far away a leaf is smaller than a texel of the atlas, so smoothing the black background into it would wash every leaf out and cut the whole crown away:
// a negative bias keeps the leaf shapes sharp (and a little brighter) for the middle and far levels of detail.
uniform float mip_bias = 0.0;
uniform float blob = 0.0;          // 0 = sharp leaves, 1 = the leaves of a far-away tree are smeared into soft green clumps (a crown, not a few thin twigs)
uniform float leaf_val = 0.26;
uniform float back_light = 0.32;
uniform float rough = 0.62;
void fragment() {
	vec4 c = texture(albedo_tex, UV, mip_bias);
	float m = max(c.r, max(c.g, c.b));
	if (m < cutoff) discard;
	ALBEDO = mix(c.rgb, c.rgb / max(m, 0.001) * leaf_val, blob);
	ROUGHNESS = clamp(texture(orm_tex, UV).g * 0.5 + rough * 0.5, 0.35, 1.0);
	BACKLIGHT = c.rgb * back_light;
	SPECULAR = 0.4;
}
