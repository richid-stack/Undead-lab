extends Node3D
## Look-development scene: a Legon-style street (road, paving, a library-like block with sunshades, a Rocketbox student) lit by a real HDR sky.
## Run:  godot --path godot -- --out=/some/dir --shots=street,close,aerial
const A := "res://assets/"
var out_dir := "user://shots"
var shots: PackedStringArray = ["street", "close", "aerial"]
var sun: DirectionalLight3D
var cam: Camera3D

func mat(name: String, scale := 0.3, tint := Color.WHITE, rough_add := 0.0) -> StandardMaterial3D:
	var m: StandardMaterial3D = load(A + "ambientcg-materials/%s/%s_2K-JPG.tres" % [name, name]).duplicate()
	m.uv1_triplanar = true; m.uv1_world_triplanar = true; m.uv1_scale = Vector3(scale, scale, scale)
	m.heightmap_enabled = false; m.albedo_color = tint
	return m

func box(pos: Vector3, size: Vector3, m: Material, parent: Node = self, cast := true) -> MeshInstance3D:
	var mi := MeshInstance3D.new(); var bm := BoxMesh.new(); bm.size = size; mi.mesh = bm; mi.material_override = m; mi.position = pos
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi); return mi

func sky_and_light() -> void:
	var hdr: Texture2D = load(A + "polyhaven-hdris/noon_grass/noon_grass_2k.hdr")
	var sm := PanoramaSkyMaterial.new(); sm.panorama = hdr
	var sky := Sky.new(); sky.sky_material = sm; sky.radiance_size = Sky.RADIANCE_SIZE_512
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY; env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY; env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX; env.tonemap_exposure = 1.0; env.tonemap_white = 6.0
	env.ssao_enabled = true; env.ssao_radius = 1.6; env.ssao_intensity = 2.2; env.ssao_power = 1.6
	env.ssil_enabled = true; env.ssil_intensity = 1.0
	env.ssr_enabled = true; env.ssr_max_steps = 96; env.ssr_fade_in = .15; env.ssr_fade_out = 2.0
	env.sdfgi_enabled = true; env.sdfgi_use_occlusion = true; env.sdfgi_cascades = 5; env.sdfgi_min_cell_size = .4; env.sdfgi_energy = 1.0
	env.glow_enabled = true; env.glow_intensity = .35; env.glow_strength = .9; env.glow_bloom = .02; env.glow_hdr_threshold = 1.4
	env.fog_enabled = true; env.fog_light_color = Color(.78, .85, .95); env.fog_density = .0009; env.fog_sky_affect = .25; env.fog_aerial_perspective = .6
	env.adjustment_enabled = true; env.adjustment_saturation = 1.04; env.adjustment_contrast = 1.05
	var we := WorldEnvironment.new(); we.environment = env; add_child(we)
	# aim the sun where the brightest spot of the HDR sky is, so shadows agree with the picture
	var img := hdr.get_image(); if img.is_compressed(): img.decompress()
	var best := 0.0; var bx := 0; var by := 0
	for y in range(0, img.get_height(), 2):
		for x in range(0, img.get_width(), 2):
			var c := img.get_pixel(x, y); var l := c.r * .3 + c.g * .59 + c.b * .11
			if l > best: best = l; bx = x; by = y
	var az := float(bx) / img.get_width() * TAU; var th := float(by) / img.get_height() * PI
	var to_sun := Vector3(sin(az) * sin(th), cos(th), -cos(az) * sin(th)).normalized()
	print("sun elevation deg: ", rad_to_deg(asin(to_sun.y)), " dir ", to_sun)
	sun = DirectionalLight3D.new(); sun.light_energy = 3.2; sun.light_color = Color(1, .96, .9); sun.shadow_enabled = true
	sun.light_angular_distance = .45; sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_max_distance = 220.0; sun.shadow_blur = 1.2; sun.shadow_normal_bias = 1.4
	add_child(sun); sun.global_transform = Transform3D(Basis.looking_at(-to_sun, Vector3.UP), Vector3.ZERO)

func build_street() -> void:
	var earth := mat("Ground107", .25, Color(1.0, .86, .72)); var asphalt := mat("Asphalt031", .22); var paving := mat("PavingStones138", .45)
	var plaster := mat("Plaster002", .3, Color(.98, .92, .8)); var concrete := mat("Concrete034", .3); var roof := mat("CorrugatedSteel009", .35)
	box(Vector3(0, -.3, 0), Vector3(500, .6, 500), earth, self, false)
	box(Vector3(0, .005, 0), Vector3(240, .02, 7.4), asphalt)                                      # the road (top at y=.015)
	var white := StandardMaterial3D.new(); white.albedo_color = Color(.9, .9, .85); white.roughness = .8
	for i in range(-18, 18): box(Vector3(i * 6.0, .03, 0), Vector3(2.6, .004, .14), white, self, false)   # dashed centre line
	for sgn in [-1, 1]:
		box(Vector3(0, .09, sgn * 3.82), Vector3(240, .18, .24), concrete)                          # kerb
		box(Vector3(0, .09, sgn * 5.1), Vector3(240, .18, 2.4), paving)                             # footpath
	# the block: a two-storey building with windows, sunshades and a flat roof, 24 m long
	var wall := CSGCombiner3D.new(); wall.use_collision = false; add_child(wall)
	var shell := CSGBox3D.new(); shell.size = Vector3(26, 7.4, .5); shell.position = Vector3(0, 3.7, 8.6); shell.material = plaster; wall.add_child(shell)
	var glass := StandardMaterial3D.new(); glass.albedo_color = Color(.55, .7, .75, .22); glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; glass.roughness = .03; glass.metallic = .0; glass.metallic_specular = .9; glass.cull_mode = BaseMaterial3D.CULL_DISABLED
	var frame := StandardMaterial3D.new(); frame.albedo_color = Color(.16, .18, .2); frame.metallic = .85; frame.roughness = .35
	var dark := StandardMaterial3D.new(); dark.albedo_color = Color(.05, .045, .04); dark.roughness = 1.0
	for i in 7:
		var x := -9.0 + i * 3.0
		for f in 2:
			var y := 1.85 + f * 3.55; var door := (f == 0 and i == 3)
			var hole := CSGBox3D.new(); hole.operation = CSGShape3D.OPERATION_SUBTRACTION
			hole.size = Vector3(2.2 if door else 1.7, 2.5 if door else 1.45, 1.0); hole.position = Vector3(x, 1.25 if door else y, 8.6); wall.add_child(hole)
			var wy := 1.25 if door else y; var ww := 2.2 if door else 1.7; var wh := 2.5 if door else 1.45
			box(Vector3(x, wy, 8.78), Vector3(ww - .04, wh - .04, .02), glass, self, false)
			for k in [-1, 1]:
				box(Vector3(x + k * (ww / 2 - .035), wy, 8.76), Vector3(.07, wh, .1), frame)
				box(Vector3(x, wy + k * (wh / 2 - .035), 8.76), Vector3(ww, .07, .1), frame)
			box(Vector3(x, wy, 8.76), Vector3(.05, wh, .08), frame)
			box(Vector3(x, wy + wh / 2 + .12, 8.2), Vector3(ww + .7, .09, 1.1), concrete)           # sunshade over every opening
			box(Vector3(x, wy, 9.6), Vector3(ww + .6, wh + .6, .05), dark, self, false)              # dark room behind the glass
	box(Vector3(0, 7.55, 11.2), Vector3(26.4, .35, 6.4), concrete)                                     # roof slab
	box(Vector3(0, 7.9, 8.5), Vector3(26.4, .5, .3), concrete)                                          # parapet
	box(Vector3(0, 3.7, 14.5), Vector3(26, 7.4, 12), plaster)                                            # body of the block
	box(Vector3(0, .12, 7.6), Vector3(26, .24, 2.4), paving)                                             # forecourt
	for i in 4: box(Vector3(i * 6.0 - 9, .2, 6.3), Vector3(4.0, .5, .5), concrete)                      # a low wall and planters
	# a boundary wall and gate pillars to the left, in concrete, to give the street a second layer
	box(Vector3(-22, 1.2, 8.3), Vector3(16, 2.4, .35), concrete); box(Vector3(-14, 1.7, 8.3), Vector3(.6, 3.4, .6), concrete)
	# props from the Poly Haven library
	for p in [["power_box_01", Vector3(6.5, .18, 6.3), 180.0, 1.0], ["covered_car", Vector3(-4, .02, -4.6), 4.0, 1.0], ["potted_plant_02", Vector3(-1.4, .18, 7.6), 0.0, 1.0], ["grass_bermuda_01", Vector3(9, .0, 11.0), 0.0, 1.0]]:
		var path: String = A + "polyhaven-models/%s/gltf/%s_2k.gltf" % [p[0], p[0]]
		if ResourceLoader.exists(path):
			var n: Node3D = (load(path) as PackedScene).instantiate(); n.position = p[1]; n.rotation_degrees.y = p[2]; n.scale = Vector3.ONE * p[3]; add_child(n)
		else: print("missing ", path)

func add_student() -> void:
	var path := A + "rocketbox-avatars/Male_Adult_01/Export/Male_Adult_01.fbx"
	if not ResourceLoader.exists(path): print("no avatar"); return
	var n: Node3D = (load(path) as PackedScene).instantiate(); n.position = Vector3(2.0, .18, 6.0); n.rotation_degrees.y = 200.0; add_child(n)
	var tdir := A + "rocketbox-avatars/Male_Adult_01/Textures/"
	for mi in n.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		for s in m.mesh.get_surface_count():
			var sm: Material = m.mesh.surface_get_material(s); var nm := (sm.resource_name if sm else "?")
			print("avatar surface ", m.name, " ", s, " ", nm)
			var key := "body" if nm.contains("body") else ("head" if nm.contains("head") else ("opacity" if nm.contains("opacity") else ""))
			if key == "": continue
			var mm := StandardMaterial3D.new(); mm.roughness = .75
			var cpath := tdir + "m002_%s_color.tga" % key
			if ResourceLoader.exists(cpath): mm.albedo_texture = load(cpath)
			var npath := tdir + "m002_%s_normal.tga" % key
			if key != "opacity" and ResourceLoader.exists(npath): mm.normal_enabled = true; mm.normal_texture = load(npath)
			if key == "opacity": mm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; mm.alpha_scissor_threshold = .5; mm.cull_mode = BaseMaterial3D.CULL_DISABLED
			if key == "head": mm.subsurf_scatter_enabled = true; mm.subsurf_scatter_strength = .35
			m.set_surface_override_material(s, mm)

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="): out_dir = a.substr(6)
		elif a.begins_with("--shots="): shots = a.substr(8).split(",")
	DirAccess.make_dir_recursive_absolute(out_dir)
	sky_and_light(); build_street(); add_student()
	cam = Camera3D.new(); cam.fov = 52; cam.current = true; add_child(cam)
	var attrs := CameraAttributesPractical.new(); cam.attributes = attrs
	var views := {
		"street": [Vector3(-26, 1.65, 2.2), Vector3(0, 2.6, 8.0)],
		"close": [Vector3(5.6, 1.62, 3.6), Vector3(2.0, 1.4, 6.0)],
		"aerial": [Vector3(-30, 26, -26), Vector3(0, 2, 10)],
		"facade": [Vector3(-4, 1.7, 4.5), Vector3(0, 3.2, 8.7)],
	}
	for _f in 20: await get_tree().process_frame
	for name in shots:
		var v: Array = views[name]; cam.global_position = v[0]; cam.look_at(v[1])
		for _f in 14: await get_tree().process_frame
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("%s/%s.png" % [out_dir, name]); print("saved ", name)
	get_tree().quit()
