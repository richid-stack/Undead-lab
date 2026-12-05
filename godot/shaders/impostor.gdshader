shader_type spatial;
render_mode cull_disabled, diffuse_burley;
// Far-away trees: a few cards carrying renders of the real tree (tools/blender/prep_trees2.py). A card's own normal would make it black whenever the sun is
// behind it, and a crown is not a flat plate anyway: every card is lit as if it faced up (the way the top of a crown is lit), with a little light let through
// the leaves, so the impostor and the scanned tree it replaces have the same brightness.
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_disable;
uniform float tint = 0.52;
uniform float back_light = 0.08;
void fragment() {
	vec4 c = texture(albedo_tex, UV);
	ALBEDO = c.rgb * tint;
	ALPHA = c.a;
	ALPHA_SCISSOR_THRESHOLD = 0.45;
	ROUGHNESS = 1.0;
	SPECULAR = 0.0;
	NORMAL = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
	BACKLIGHT = c.rgb * back_light;
}
