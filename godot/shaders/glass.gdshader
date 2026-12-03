shader_type spatial;
// Window glass: nearly clear when you look straight at it (you see the room behind), mirror-like at a slant (you see the sky and trees).
render_mode blend_mix, depth_draw_opaque, cull_back, specular_schlick_ggx, shadows_disabled;
uniform float clarity = 0.22;
uniform vec3 tint : source_color = vec3(0.07, 0.10, 0.11);
void fragment() {
	float f = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 4.0);
	ALBEDO = tint;
	ROUGHNESS = 0.03;
	METALLIC = 0.0;
	SPECULAR = 1.0;
	ALPHA = clamp(clarity + f * 0.78, 0.0, 1.0);
}
