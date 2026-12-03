shader_type spatial;
// The dim room seen through a window. Each window carries a random number in its vertex colour (R = how bright the room is, G = curtain style,
// B = wall hue). The shader fakes the room light, so it stays dim and cheap and does not depend on the sun getting through the glass.
render_mode cull_disabled, shadows_disabled, depth_draw_opaque;
varying vec3 wpos;
varying vec4 vcol;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vcol = COLOR;
}
void fragment() {
	float br = 0.04 + 0.16 * vcol.r * vcol.r;           // mostly dim rooms, a few lit ones
	vec3 wall = mix(vec3(0.78, 0.72, 0.6), vec3(0.62, 0.72, 0.7), vcol.b);
	float along = wpos.x + wpos.z;
	// curtains: vertical folds on some windows, blinds (horizontal slats) on others, bare on the rest
	float fold = 0.5 + 0.5 * sin(along * 28.0 + sin(along * 6.0) * 2.0);
	float slat = 0.5 + 0.5 * sin(wpos.y * 60.0);
	vec3 curtain = mix(vec3(0.55, 0.38, 0.3), vec3(0.4, 0.48, 0.55), fract(vcol.b * 7.0)) * (0.65 + 0.35 * fold);
	vec3 blind = vec3(0.7, 0.68, 0.62) * (0.7 + 0.3 * slat);
	vec3 col = wall;
	if (vcol.g > 0.66) col = curtain;
	else if (vcol.g > 0.4) col = blind;
	// the room is lit from the window and falls off towards the back and the sides
	float face = abs(dot(NORMAL, VIEW));                // back wall faces you and is brightest; side walls, floor and ceiling are darker
	col *= br * (0.3 + 0.7 * pow(face, 1.5));
	ALBEDO = vec3(0.0);
	EMISSION = col * 1.1;
}
