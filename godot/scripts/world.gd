extends Node3D
## The Legon map in Godot: chunks made by tools/blender/build_world.py (ground, roads, buildings with windows/sunshades, colliders), photo materials from
## the asset library, a splat-blended ground shader, an HDR sky and a sun that agrees with it.
## Run:  godot --path godot res://scenes/world.tscn -- --out=/some/dir --shots=library_front,entrance
const A := "res://assets/"
const W := "res://world/"
var info := {}
var out_dir := "user://shots"
var shots: PackedStringArray = []
var sun: DirectionalLight3D
var cam: Camera3D
var mats := {}
var people: Node3D
var use_gi := false        # SDFGI global illumination: nice on a real GPU, but it needs many frames to settle, so it is off for test pictures (--gi turns it on)
var play_shots := false    # true: take the pictures and quit; false: let a person walk around
var walk_secs := 0.0       # test mode: walk forward for this long, save a picture, quit

func std(name: String, scale := 0.3, tint := Color.WHITE, vcol := false, rough_add := 0.0) -> StandardMaterial3D:
	var m: StandardMaterial3D = load(A + "ambientcg-materials/%s/%s_2K-JPG.tres" % [name, name]).duplicate()
	m.uv1_triplanar = true; m.uv1_world_triplanar = true; m.uv1_scale = Vector3(scale, scale, scale)
	m.heightmap_enabled = false; m.albedo_color = tint; m.vertex_color_use_as_albedo = vcol; m.roughness = clampf(m.roughness + rough_add, 0, 1)
	return m

func plain(c: Color, rough := .8, metal := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new(); m.albedo_color = c; m.roughness = rough; m.metallic = metal; return m

func tex(pack: String, name: String, kind: String) -> Texture2D:
	return load(A + "ambientcg-materials/%s/%s_2K-JPG_%s.jpg" % [name, name, kind])

func make_materials() -> void:
	var g := ShaderMaterial.new(); g.shader = load("res://shaders/ground.gdshader")
	g.set_shader_parameter("splat", load(W + "splat.png")); g.set_shader_parameter("world_half", float(info.radius))
	for p in [["g", "Grass001"], ["s", "Ground107"], ["p", "PavingStones138"]]:
		g.set_shader_parameter(p[0] + "_col", tex("", p[1], "Color")); g.set_shader_parameter(p[0] + "_nrm", tex("", p[1], "NormalGL")); g.set_shader_parameter(p[0] + "_rgh", tex("", p[1], "Roughness"))
	g.set_shader_parameter("s_tint", Vector3(.74, .52, .40)); g.set_shader_parameter("g_tint", Vector3(.82, .95, .62))
	mats["ground"] = g
	mats["plaster"] = std("Plaster002", .3, Color.WHITE, true)
	mats["concrete"] = std("Concrete034", .3, Color(.92, .92, .9))
	mats["roof_flat"] = std("Asphalt025C", .25, Color(.75, .75, .75))
	mats["roof_metal"] = std("CorrugatedSteel009", .4, Color(.8, .45, .35))
	mats["asphalt"] = std("Asphalt031", .2)
	mats["shoulder"] = std("Ground107", .3, Color(1.0, .85, .72))
	mats["dirt"] = std("Ground107", .3, Color(.95, .8, .66))
	mats["pave"] = std("PavingStones138", .4)
	mats["wall_block"] = std("Concrete034", .3, Color(.95, .93, .88))
	mats["mark"] = plain(Color(.93, .93, .88), .7)
	var glass := plain(Color(.30, .32, .34), .05, .92); mats["glass"] = glass
	mats["frame"] = plain(Color(.17, .18, .2), .35, .85)
	mats["door"] = plain(Color(.22, .13, .08), .6)
	var water := plain(Color(.07, .16, .2), .05); water.metallic_specular = .8; mats["water"] = water

func load_chunks() -> void:
	var tris := 0
	for f in info.chunks:
		var ps = load(W + f)
		if ps == null: print("missing ", f); continue
		var n: Node = ps.instantiate(); add_child(n)
		for mi in n.find_children("*", "MeshInstance3D", true, false):
			var m := mi as MeshInstance3D; var mesh := m.mesh
			if mesh == null: continue
			for s in mesh.get_surface_count():
				var sm: Material = mesh.surface_get_material(s); var key := (sm.resource_name if sm else "")
				if mats.has(key): mesh.surface_set_material(s, mats[key])
				else: print("no material for ", key)
			if String(m.name).begins_with("ground"): m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

var leaf_shader: Shader
func leafify(mi: MeshInstance3D) -> void:
	var mesh := mi.mesh
	if mesh == null: return
	for s in mesh.get_surface_count():
		var sm: Material = mesh.surface_get_material(s)
		if sm is StandardMaterial3D and String(sm.resource_name).ends_with("leaves") and sm.albedo_texture != null:
			var m := ShaderMaterial.new(); m.shader = leaf_shader; m.set_shader_parameter("albedo_tex", sm.albedo_texture)
			if sm.roughness_texture != null: m.set_shader_parameter("orm_tex", sm.roughness_texture)
			mesh.surface_set_material(s, m)

## Trees: the decimated Poly Haven scans from tools/blender/prep_trees.py, drawn with MultiMesh in 150 m cells and two levels of detail
func place_trees() -> void:
	var avail: Array = []
	for k in ["island_tree_01", "island_tree_02", "jacaranda_tree"]:
		if ResourceLoader.exists(W + "props/%s_hi.glb" % k) and ResourceLoader.exists(W + "props/%s_lo.glb" % k) and ResourceLoader.exists(W + "props/%s_far.glb" % k): avail.append(k)
	if avail.is_empty(): print("no tree props, skipping trees"); return
	leaf_shader = load("res://shaders/leaf.gdshader")
	var parts := {}      # "kind|lod" -> [{mesh, xf}]
	var height := {}
	for k in avail:
		for lod in ["hi", "lo", "far"]:
			var root: Node3D = (load(W + "props/%s_%s.glb" % [k, lod]) as PackedScene).instantiate(); add_child(root)
			var arr: Array = []; var box := AABB(); var first := true
			for mi in root.find_children("*", "MeshInstance3D", true, false):
				leafify(mi as MeshInstance3D)
				var xf: Transform3D = root.global_transform.affine_inverse() * (mi as MeshInstance3D).global_transform
				arr.append({"mesh": (mi as MeshInstance3D).mesh, "xf": xf})
				var bb: AABB = xf * (mi as MeshInstance3D).mesh.get_aabb()
				box = bb if first else box.merge(bb); first = false
			parts["%s|%s" % [k, lod]] = arr
			if lod == "hi": height[k] = maxf(box.size.y, .1)
			root.queue_free()
	var groups := {}
	for t in info.trees:
		var k: String = t[0] if avail.has(t[0]) else avail[int(absf(t[1] * 7.0 + t[3] * 13.0)) % avail.size()]
		var key := "%s|%d|%d" % [k, floori(t[1] / 150.0), floori(t[3] / 150.0)]
		if not groups.has(key): groups[key] = []
		groups[key].append([k, t])
	var count := 0
	for key in groups:
		var list: Array = groups[key]; var k: String = list[0][0]
		for lod in ["hi", "lo", "far"]:
			for part in parts["%s|%s" % [k, lod]]:
				var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = part.mesh; mm.instance_count = list.size()
				for i in list.size():
					var t: Array = list[i][1]; var sc: float = 9.5 * t[5] / height[k]
					var b := Basis(Vector3.UP, t[4]).scaled(Vector3.ONE * sc)
					mm.set_instance_transform(i, Transform3D(b, Vector3(t[1], t[2], t[3])) * part.xf)
				var inst := MultiMeshInstance3D.new(); inst.multimesh = mm; inst.name = "trees_%s_%s" % [k, lod]
				if lod == "hi": inst.visibility_range_end = 55.0
				elif lod == "lo": inst.visibility_range_begin = 50.0; inst.visibility_range_end = 260.0
				else: inst.visibility_range_begin = 250.0; inst.visibility_range_end = 1400.0
				add_child(inst)
		count += list.size()
	print("trees placed: ", count)

func place_people() -> void:
	if not info.has("paths"): return
	var pp := Node3D.new(); pp.set_script(load("res://scripts/people.gd")); pp.name = "People"; add_child(pp)
	pp.spawn(info.paths, 28, 11); people = pp

func sky_and_light() -> void:
	var hdr: Texture2D = load(A + "polyhaven-hdris/noon_grass/noon_grass_2k.hdr")
	var sm := PanoramaSkyMaterial.new(); sm.panorama = hdr
	var sky := Sky.new(); sky.sky_material = sm; sky.radiance_size = Sky.RADIANCE_SIZE_512
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY; env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR; env.ambient_light_color = Color(.62, .64, .68); env.ambient_light_sky_contribution = .45; env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_ACES; env.tonemap_exposure = 0.9; env.tonemap_white = 6.0
	env.ssao_enabled = true; env.ssao_radius = 1.6; env.ssao_intensity = 2.0; env.ssao_power = 1.6
	env.ssil_enabled = true; env.ssil_intensity = 1.0
	env.ssr_enabled = true; env.ssr_max_steps = 96; env.ssr_fade_in = .15; env.ssr_fade_out = 2.0
	env.ambient_light_energy = 0.85
	if use_gi: env.sdfgi_enabled = true; env.sdfgi_use_occlusion = true; env.sdfgi_cascades = 5; env.sdfgi_min_cell_size = .6; env.sdfgi_energy = 1.0
	env.glow_enabled = true; env.glow_intensity = .3; env.glow_strength = .9; env.glow_bloom = .02; env.glow_hdr_threshold = 1.4
	env.fog_enabled = true; env.fog_light_color = Color(.78, .85, .95); env.fog_density = .00012; env.fog_sky_affect = .1; env.fog_aerial_perspective = .15
	env.adjustment_enabled = true; env.adjustment_saturation = 1.04; env.adjustment_contrast = 1.05
	var we := WorldEnvironment.new(); we.environment = env; add_child(we)
	var img := hdr.get_image(); if img.is_compressed(): img.decompress()
	var best := 0.0; var bx := 0; var by := 0
	for y in range(0, img.get_height(), 2):
		for x in range(0, img.get_width(), 2):
			var c := img.get_pixel(x, y); var l := c.r * .3 + c.g * .59 + c.b * .11
			if l > best: best = l; bx = x; by = y
	var az := float(bx) / img.get_width() * TAU; var th := float(by) / img.get_height() * PI
	var to_sun := Vector3(sin(az) * sin(th), cos(th), -cos(az) * sin(th)).normalized()
	sun = DirectionalLight3D.new(); sun.light_energy = 2.7; sun.light_color = Color(1, .96, .9); sun.shadow_enabled = true
	sun.light_angular_distance = .45; sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_max_distance = 260.0; sun.shadow_blur = 1.2; sun.shadow_normal_bias = 1.4
	add_child(sun); sun.global_transform = Transform3D(Basis.looking_at(-to_sun, Vector3.UP), Vector3.ZERO)

func spawn_player(views: Dictionary) -> void:
	var p := CharacterBody3D.new(); p.set_script(load("res://scripts/player.gd")); add_child(p)
	var v: Dictionary = views["entrance"]; p.global_position = Vector3(v.pos[0], v.pos[1] - 1.5, v.pos[2]); p.look_toward(Vector3(v.look[0], v.pos[1], v.look[2]))
	var hud := CanvasLayer.new(); var l := Label.new(); l.text = "WASD move   Shift run   Space jump   Esc mouse"; l.position = Vector2(16, 12); l.add_theme_color_override("font_color", Color(1, 1, 1, .8)); l.add_theme_color_override("font_outline_color", Color(0, 0, 0, .8)); l.add_theme_constant_override("outline_size", 6); hud.add_child(l); add_child(hud)
	if walk_secs > 0.0:            # scripted walk for tests
		p.sim_on = true; p.sim = Vector2(0, 1); await get_tree().create_timer(walk_secs).timeout
		await RenderingServer.frame_post_draw; get_viewport().get_texture().get_image().save_png("%s/walk.png" % out_dir); print("walked to ", p.global_position); get_tree().quit()

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="): out_dir = a.substr(6)
		elif a.begins_with("--shots="): shots = a.substr(8).split(","); play_shots = true
		elif a == "--gi": use_gi = true
		elif a.begins_with("--walk="): walk_secs = float(a.substr(7)); play_shots = false
	info = JSON.parse_string(FileAccess.get_file_as_string(W + "world.json"))
	DirAccess.make_dir_recursive_absolute(out_dir)
	sky_and_light(); make_materials(); load_chunks(); place_trees(); place_people()
	var views := {}
	for v in info.views: views[v.name] = v
	views["people"] = {}
	if not play_shots:
		spawn_player(views); return
	cam = Camera3D.new(); cam.fov = 58; cam.far = 2500.0; cam.current = true; add_child(cam); cam.attributes = CameraAttributesPractical.new()
	if shots.is_empty() or shots[0] == "" or shots[0] == "all" or not views.has(shots[0]): shots = PackedStringArray(views.keys())
	for _f in 20: await get_tree().process_frame
	for name in shots:
		var v: Dictionary = views[name]
		if name == "people":                       # in front of the first walking student, looking at them
			if people == null or people.walkers.is_empty(): continue
			var wn: Node3D = people.walkers[0].node; var fw: Vector3 = wn.global_transform.basis.z
			var cp: Vector3 = wn.global_position + fw * 4.2 + Vector3.UP * 1.45; var lp: Vector3 = wn.global_position + Vector3.UP * 1.15
			v = {"pos": [cp.x, cp.y, cp.z], "look": [lp.x, lp.y, lp.z]}
		cam.global_position = Vector3(v.pos[0], v.pos[1], v.pos[2]); cam.look_at(Vector3(v.look[0], v.look[1], v.look[2]))
		for _f in 14: await get_tree().process_frame
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("%s/%s.png" % [out_dir, name]); print("saved ", name)
	get_tree().quit()
