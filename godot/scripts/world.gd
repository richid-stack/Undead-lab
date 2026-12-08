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
var max_avatars := 99
var no_cover := false
var no_cars := false
var no_people := false
var far_only := false      # test pictures only: draw only the impostor level of every tree (a small machine cannot hold more)
var no_soldiers := false
var peace := false         # the armed patrols do not react to the hero
var students := 28
var squads := 5
var no_ftrees := false     # test pictures only: leave out the far-field trees beyond the map
var low_trees := false      # test pictures only: leave out the close-up trees (the heaviest level of detail) so a small machine can draw the far ones
var no_flora := false
var no_shadow := false     # debugging: sun without shadows
var use_gi := false        # SDFGI global illumination: nice on a real GPU, but it needs many frames to settle, so it is off for test pictures (--gi turns it on)
var batch_i := 0
var batch_n := 1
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
	var fac := ShaderMaterial.new(); fac.shader = load("res://shaders/facade.gdshader")
	fac.set_shader_parameter("albedo_tex", tex("", "Plaster002", "Color")); fac.set_shader_parameter("normal_tex", tex("", "Plaster002", "NormalGL")); fac.set_shader_parameter("rough_tex", tex("", "Plaster002", "Roughness"))
	fac.set_shader_parameter("tex_scale", 0.3)
	mats["plaster"] = fac
	mats["concrete"] = std("Concrete034", .3, Color(.92, .92, .9))
	mats["roof_flat"] = std("Asphalt025C", .25, Color(.75, .75, .75))
	mats["roof_metal"] = std("CorrugatedSteel009", .4, Color(.8, .45, .35))
	var tile := ShaderMaterial.new(); tile.shader = load("res://shaders/roof_tile.gdshader"); mats["roof_tile"] = tile
	for pr in [["tile", "RoofingTiles014A"], ["old", "RoofingTiles007"]]:
		for kind in [["col", "Color"], ["nrm", "NormalGL"], ["rgh", "Roughness"]]:
			tile.set_shader_parameter("%s_%s" % [pr[0], kind[0]], load(A + "ambientcg-roofing-tiles/%s_%s.jpg" % [pr[1], kind[1]]))
	mats["asphalt"] = std("Asphalt031", .2)
	mats["shoulder"] = std("Ground107", .3, Color(1.0, .85, .72))
	mats["dirt"] = std("Ground107", .3, Color(.95, .8, .66))
	mats["pave"] = std("PavingStones138", .4)
	mats["wall_block"] = std("Concrete034", .3, Color(.95, .93, .88))
	mats["mark"] = plain(Color(.93, .93, .88), .7)
	var glass := ShaderMaterial.new(); glass.shader = load("res://shaders/glass.gdshader"); mats["glass"] = glass
	var room := ShaderMaterial.new(); room.shader = load("res://shaders/room.gdshader"); mats["room"] = room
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
func leafify(mi: MeshInstance3D, lod: String = "hi") -> void:
	var mesh := mi.mesh
	if mesh == null: return
	for s in mesh.get_surface_count():
		var sm: Material = mesh.surface_get_material(s)
		if sm is StandardMaterial3D and String(sm.resource_name).ends_with("leaves") and sm.albedo_texture != null:
			var m := ShaderMaterial.new(); m.shader = leaf_shader; m.set_shader_parameter("albedo_tex", sm.albedo_texture)
			m.set_shader_parameter("mip_bias", {"hi": 0.0, "lo": 1.0, "far": 2.0}.get(lod, 0.0))
			m.set_shader_parameter("blob", {"hi": 0.0, "lo": 0.6, "far": 1.0}.get(lod, 0.0))
			m.set_shader_parameter("cutoff", {"hi": 0.06, "lo": 0.035, "far": 0.018}.get(lod, 0.06))
			if sm.roughness_texture != null: m.set_shader_parameter("orm_tex", sm.roughness_texture)
			mesh.surface_set_material(s, m)

## The impostor level of a tree: cards carrying renders of the real tree, drawn with the impostor shader (see shaders/impostor.gdshader)
var impostor_shader: Shader
func impostorify(mi: MeshInstance3D) -> void:
	var mesh := mi.mesh
	if mesh == null: return
	for s in mesh.get_surface_count():
		var sm: Material = mesh.surface_get_material(s)
		if sm is StandardMaterial3D and String(sm.resource_name).ends_with("_impostor") and sm.albedo_texture != null:
			var m := ShaderMaterial.new(); m.shader = impostor_shader; m.set_shader_parameter("albedo_tex", sm.albedo_texture)
			mesh.surface_set_material(s, m)

## Trees: the decimated Poly Haven scans from tools/blender/prep_trees.py, drawn with MultiMesh in 150 m cells and two levels of detail
## Shade trees: real scanned trees (godot/trees/*.glb: Royal poinciana, Chinese banyan, see docs/TREES_CREDITS.md).
## Three levels of detail each: the scan (to 60 m), a thinned scan (to 175 m) and, beyond, an impostor made of renders of the same tree. Value = height in metres of a mature tree here.
const TREE_H := {"poinciana_a": 7.2, "poinciana_b": 7.8, "poinciana_c": 7.5, "poinciana_red": 7.6, "banyan": 13.0}
func tree_path(k: String, lod: String) -> String:
	for p in ["res://trees/%s_%s.glb" % [k, lod], W + "props/%s_%s.glb" % [k, lod]]:
		if ResourceLoader.exists(p): return p
	return ""

func place_trees() -> void:
	var avail: Array = []
	for k in TREE_H:
		if tree_path(k, "hi") != "" and tree_path(k, "lo") != "" and tree_path(k, "far") != "": avail.append(k)
	if avail.is_empty(): print("no tree props, skipping trees"); return
	leaf_shader = load("res://shaders/leaf.gdshader"); impostor_shader = load("res://shaders/impostor.gdshader")
	var parts := {}      # "kind|lod" -> [{mesh, xf}]
	var height := {}
	var lods: Array = ["far"] if far_only else (["lo", "far"] if low_trees else ["hi", "lo", "far"])
	for k in avail:
		for lod in lods:
			var root: Node3D = (load(tree_path(k, lod)) as PackedScene).instantiate(); add_child(root)
			var arr: Array = []; var box := AABB(); var first := true
			for mi in root.find_children("*", "MeshInstance3D", true, false):
				leafify(mi as MeshInstance3D, lod)
				if lod == "far": impostorify(mi as MeshInstance3D)
				var xf: Transform3D = root.global_transform.affine_inverse() * (mi as MeshInstance3D).global_transform
				arr.append({"mesh": (mi as MeshInstance3D).mesh, "xf": xf})
				var bb: AABB = xf * (mi as MeshInstance3D).mesh.get_aabb()
				box = bb if first else box.merge(bb); first = false
			parts["%s|%s" % [k, lod]] = arr
			if lod == lods[0]: height[k] = maxf(box.size.y, .1)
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
		for lod in lods:
			for part in parts["%s|%s" % [k, lod]]:
				var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = part.mesh; mm.instance_count = list.size()
				for i in list.size():
					var t: Array = list[i][1]; var sc: float = TREE_H[k] * t[5] / height[k]
					var b := Basis(Vector3.UP, t[4]).scaled(Vector3.ONE * sc)
					mm.set_instance_transform(i, Transform3D(b, Vector3(t[1], t[2], t[3])) * part.xf)
				var inst := MultiMeshInstance3D.new(); inst.multimesh = mm; inst.name = "trees_%s_%s" % [k, lod]
				if lod == "hi": inst.visibility_range_end = 60.0
				elif lod == "lo": inst.visibility_range_begin = 0.0 if low_trees else 55.0; inst.visibility_range_end = 175.0
				else:
					inst.visibility_range_begin = 165.0; inst.visibility_range_end = 1400.0
					inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				add_child(inst)
		count += list.size()
	# beyond the detailed map (the apron): impostors only, in 500 m cells, so the land out to the horizon is wooded like the real surroundings and not a bare green plane
	if info.has("ftrees") and not no_ftrees:
		var fg := {}
		for t in info.ftrees:
			var k: String = t[0] if avail.has(t[0]) else avail[int(absf(t[1] * 7.0 + t[3] * 13.0)) % avail.size()]
			var key := "%s|%d|%d" % [k, floori(t[1] / 500.0), floori(t[3] / 500.0)]
			if not fg.has(key): fg[key] = []
			fg[key].append(t)
		for key in fg:
			var list: Array = fg[key]; var k: String = String(key).split("|")[0]
			for part in parts["%s|far" % k]:
				var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = part.mesh; mm.instance_count = list.size()
				for i in list.size():
					var t: Array = list[i]; var sc: float = TREE_H[k] * t[5] / height[k]
					mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, t[4]).scaled(Vector3.ONE * sc), Vector3(t[1], t[2], t[3])) * part.xf)
				var inst := MultiMeshInstance3D.new(); inst.multimesh = mm; inst.name = "ftrees_%s" % k
				inst.visibility_range_end = 2600.0; inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				add_child(inst)
			count += list.size()
	print("trees placed: ", count)

## Cars: real models (godot/vehicles/*.glb, CC-BY, see docs/VEHICLES_CREDITS.md) parked in the car parks, along the kerbs and at the bus stops. info.cars rows are
## [kind, x, y, z, yaw, pitch, roll, paint]; they are drawn with MultiMesh in 150 m cells and vanish beyond 320 m. Corolla paint colours are made by copying the body-paint surface.
const CAR_PAINT := [Color(0.93, 0.93, 0.91), Color(0.52, 0.53, 0.56), Color(0.03, 0.03, 0.035), Color(0.04, 0.08, 0.22), Color(0.42, 0.03, 0.03)]
const CAR_BOX := {"corolla": Vector3(4.62, 1.47, 1.8), "civic": Vector3(4.5, 1.41, 1.8), "xenia": Vector3(4.1, 1.69, 1.7), "innova": Vector3(4.6, 1.78, 1.8), "fortuner": Vector3(4.8, 1.83, 1.9), "panther": Vector3(4.5, 1.88, 1.85), "alphard": Vector3(4.9, 1.88, 1.85), "hilux_blue": Vector3(5.1, 1.97, 1.8), "hilux_olive": Vector3(5.2, 2.2, 1.8), "carry": Vector3(3.4, 1.67, 1.6), "van_t1": Vector3(5.1, 2.39, 2.0), "angkot": Vector3(3.9, 1.9, 1.6), "tuktuk": Vector3(2.7, 1.78, 1.3), "moped": Vector3(1.75, 1.05, .6), "scooter": Vector3(1.8, 1.0, .7), "vespa": Vector3(1.75, 1.0, .6)}
func car_parts(kind: String, paint: int) -> Array:
	var path := "res://vehicles/%s.glb" % kind
	if not ResourceLoader.exists(path): return []
	var root: Node3D = (load(path) as PackedScene).instantiate(); add_child(root)
	var arr: Array = []
	for mi in root.find_children("*", "MeshInstance3D", true, false):
		var m: MeshInstance3D = mi
		var xf: Transform3D = root.global_transform.affine_inverse() * m.global_transform
		var mesh: Mesh = m.mesh
		if paint > 0 and kind == "corolla":
			mesh = mesh.duplicate()
			for si in mesh.get_surface_count():
				var sm := mesh.surface_get_material(si) as StandardMaterial3D
				if sm != null and sm.resource_name.begins_with("main_paint") and sm.albedo_texture == null:
					var nm := sm.duplicate() as StandardMaterial3D; nm.albedo_color = CAR_PAINT[paint]; mesh.surface_set_material(si, nm)
		arr.append({"mesh": mesh, "xf": xf})
	root.queue_free()
	return arr

func place_cars() -> void:
	if not info.has("cars"): return
	var cache := {}          # "kind|paint" -> parts
	var groups := {}         # "kind|paint|cx|cz" -> rows
	for c in info.cars:
		var key := "%s|%d" % [c[0], c[7]]
		if not cache.has(key): cache[key] = car_parts(c[0], int(c[7]))
		if (cache[key] as Array).is_empty(): continue
		var gk := "%s|%d|%d" % [key, floori(c[1] / 150.0), floori(c[3] / 150.0)]
		if not groups.has(gk): groups[gk] = []
		groups[gk].append(c)
	var count := 0
	var body := StaticBody3D.new(); body.name = "car_colliders"; add_child(body)
	for gk in groups:
		var list: Array = groups[gk]; var key: String = "%s|%s" % [gk.split("|")[0], gk.split("|")[1]]
		for part in cache[key]:
			var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = part.mesh; mm.instance_count = list.size()
			for i in list.size():
				var c: Array = list[i]
				var b := Basis(Vector3.UP, c[4]) * Basis(Vector3(0, 0, 1), c[5]) * Basis(Vector3(1, 0, 0), c[6])
				mm.set_instance_transform(i, Transform3D(b, Vector3(c[1], c[2], c[3])) * part.xf)
			var inst := MultiMeshInstance3D.new(); inst.multimesh = mm; inst.name = "cars_" + gk.replace("|", "_"); inst.visibility_range_end = 320.0
			add_child(inst)
		for c in list:
			var sz: Vector3 = CAR_BOX.get(c[0], Vector3(4.5, 1.5, 1.8))
			var cs := CollisionShape3D.new(); var bx := BoxShape3D.new(); bx.size = sz; cs.shape = bx
			var b2 := Basis(Vector3.UP, c[4]) * Basis(Vector3(0, 0, 1), c[5]); cs.transform = Transform3D(b2, Vector3(c[1], c[2], c[3]) + b2 * Vector3(0, sz.y * .5, 0)); body.add_child(cs)
		count += list.size()
	print("cars placed: ", count)

## Palms, garden shrubs and wooden poles (godot/flora/*.glb, CC-BY, docs/FLORA_CREDITS.md). info.flora rows are [kind, x, y, z, yaw, scale]; MultiMesh in 150 m cells,
## palms and poles are visible far, shrubs only up close.
const FLORA_RANGE := {"palm_royal": 520.0, "palm_coconut": 520.0, "palm_fan": 260.0, "palm_date": 260.0, "pole_wood": 330.0, "pole_concrete": 330.0, "lamp_road": 300.0, "lamp_vintage": 200.0, "bus_shelter_a": 220.0, "bus_shelter_b": 220.0, "billboard": 300.0, "fountain": 260.0, "dumpster": 130.0, "bench": 110.0, "bins": 90.0, "bollard": 90.0}
func place_flora() -> void:
	if not info.has("flora"): return
	var cache := {}
	var groups := {}
	for f in info.flora:
		var k: String = f[0]
		if not cache.has(k):
			var arr: Array = []
			var path := "res://flora/%s.glb" % k
			if ResourceLoader.exists(path):
				var root: Node3D = (load(path) as PackedScene).instantiate(); add_child(root)
				for mi in root.find_children("*", "MeshInstance3D", true, false):
					arr.append({"mesh": (mi as MeshInstance3D).mesh, "xf": root.global_transform.affine_inverse() * (mi as MeshInstance3D).global_transform})
				root.queue_free()
			cache[k] = arr
		if (cache[k] as Array).is_empty(): continue
		var gk := "%s|%d|%d" % [k, floori(f[1] / 150.0), floori(f[3] / 150.0)]
		if not groups.has(gk): groups[gk] = []
		groups[gk].append(f)
	var count := 0
	for gk in groups:
		var list: Array = groups[gk]; var k: String = gk.split("|")[0]
		for part in cache[k]:
			var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = part.mesh; mm.instance_count = list.size()
			for i in list.size():
				var f: Array = list[i]
				mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, f[4]).scaled(Vector3.ONE * f[5]), Vector3(f[1], f[2], f[3])) * part.xf)
			var inst := MultiMeshInstance3D.new(); inst.multimesh = mm; inst.name = "flora_" + gk.replace("|", "_")
			inst.visibility_range_end = FLORA_RANGE.get(k, 130.0)
			add_child(inst)
		count += list.size()
	print("flora placed: ", count)

## Undergrowth: grass clumps, ferns and shrubs (Poly Haven scans, CC0) scattered round the feet of the trees, each with a short visibility range so the far field stays cheap.
func place_cover() -> void:
	var kinds := [["grass_bermuda_01", 5.0, .55, 45.0], ["fern_02", 1.3, .9, 90.0], ["shrub_sorrel_01", .9, 1.2, 150.0]]     # name, clumps per tree, width in metres, visible out to
	var rng := RandomNumberGenerator.new(); rng.seed = 5
	var made := 0
	for kd in kinds:
		var name: String = kd[0]; var path := A + "polyhaven-models/%s/gltf/%s_2k.gltf" % [name, name]
		if not ResourceLoader.exists(path): continue
		var root: Node3D = (load(path) as PackedScene).instantiate(); add_child(root)
		var arr: Array = []; var box := AABB(); var first := true
		for mi in root.find_children("*", "MeshInstance3D", true, false):
			var xf: Transform3D = root.global_transform.affine_inverse() * (mi as MeshInstance3D).global_transform
			arr.append({"mesh": (mi as MeshInstance3D).mesh, "xf": xf})
			var bb: AABB = xf * (mi as MeshInstance3D).mesh.get_aabb(); box = bb if first else box.merge(bb); first = false
		root.queue_free()
		if arr.is_empty(): continue
		var base: float = maxf(maxf(box.size.x, box.size.z), .01)
		var cells := {}
		for t in info.trees:
			var n: float = kd[1]; var c := int(n) + (1 if rng.randf() < n - floorf(n) else 0)
			for i in c:
				var a := rng.randf() * TAU; var r := rng.randf_range(1.8, 8.0)
				var pos := Vector3(t[1] + cos(a) * r, t[2] - .03, t[3] + sin(a) * r)
				var key := "%d|%d" % [floori(pos.x / 150.0), floori(pos.z / 150.0)]
				if not cells.has(key): cells[key] = []
				cells[key].append(Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * (float(kd[2]) * rng.randf_range(.7, 1.35) / base)), pos))
		for key in cells:
			var list: Array = cells[key]
			for part in arr:
				var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = part.mesh; mm.instance_count = list.size()
				for i in list.size(): mm.set_instance_transform(i, (list[i] as Transform3D) * part.xf)
				var inst := MultiMeshInstance3D.new(); inst.multimesh = mm; inst.name = "cover_" + name; inst.visibility_range_end = float(kd[3]); inst.visibility_range_end_margin = 6.0
				inst.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_DISABLED; inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				add_child(inst); made += list.size()
	print("cover placed: ", made)

func place_people() -> void:
	if not info.has("paths"): return
	var pp := Node3D.new(); pp.set_script(load("res://scripts/people.gd")); pp.name = "People"; add_child(pp)
	pp.max_kinds = max_avatars; pp.spawn(info.paths, students, 11); (pp.spawn_armed(info.paths, squads, 23) if not no_soldiers else null); people = pp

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
	env.ambient_light_energy = 1.05
	if use_gi: env.sdfgi_enabled = true; env.sdfgi_use_occlusion = true; env.sdfgi_cascades = 5; env.sdfgi_min_cell_size = .6; env.sdfgi_energy = 1.0
	env.glow_enabled = true; env.glow_intensity = .3; env.glow_strength = .9; env.glow_bloom = .02; env.glow_hdr_threshold = 1.4
	env.fog_enabled = true; env.fog_light_color = Color(.78, .85, .95); env.fog_density = .00012; env.fog_sky_affect = .1; env.fog_aerial_perspective = .15
	env.adjustment_enabled = true; env.adjustment_saturation = 1.04; env.adjustment_contrast = 1.05
	var we := WorldEnvironment.new(); we.environment = env; add_child(we)
	var img := hdr.get_image(); if img.is_compressed(): img.decompress()
	var hz := Color(0, 0, 0); var hn := 0                       # average colour of the horizon band: distance haze should match it, so the far ground melts into the photographed tree line
	for y in range(int(img.get_height() * .47), int(img.get_height() * .5), 2):
		for x in range(0, img.get_width(), 8): hz += img.get_pixel(x, y); hn += 1
	if hn > 0:
		hz = hz / float(hn); hz = Color(minf(hz.r, 1.0), minf(hz.g, 1.0), minf(hz.b, 1.0))
		env.fog_light_color = hz.lerp(Color(.78, .85, .95), .25); env.fog_density = .00038; env.fog_sky_affect = .3; env.fog_aerial_perspective = .35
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
	var p := Hero.new(); p.people = people
	if walk_secs > 0.0: p.sim_on = true
	add_child(p)
	var v: Dictionary = views["entrance"]; p.global_position = Vector3(v.pos[0], v.pos[1] - 1.5, v.pos[2]); p.start_pos = p.global_position; p.look_toward(Vector3(v.look[0], v.pos[1], v.look[2]))
	if walk_secs > 0.0:            # scripted walk for tests
		p.sim_on = true; p.sim = Vector2(0, 1); await get_tree().create_timer(walk_secs).timeout
		await RenderingServer.frame_post_draw; get_viewport().get_texture().get_image().save_png("%s/walk.png" % out_dir); print("walked to ", p.global_position); get_tree().quit()

## Test scenario: the hero stands in the road 16 m in front of the first armed patrol, aims, shoots the leader, and the squad answers. Saves fight_*.png.
func fight_scenario() -> void:
	if people == null: return
	var sw = null
	for ww in people.walkers:
		if ww.get("armed", false): sw = ww; break
	if sw == null: return
	var sol: Soldier = sw.node as Soldier; var squad: Array = sol.squad
	var sf := sol.global_transform.basis.z
	var h := Hero.new(); h.people = people; h.sim_on = true; add_child(h); h.global_position = sol.global_position + sf * 16.0 + Vector3(0, .4, 0); h.start_pos = h.global_position
	for _f in 25: await get_tree().process_frame
	Fx.still = true; h.sim_aim = true; h.look_toward(sol.global_position)
	var chest := func() -> Vector3: return sol.global_position + Vector3(0, 1.3, 0)
	for _f in 3: aim_hero(h, chest.call()); await get_tree().process_frame
	for _f in 12: await get_tree().process_frame
	await RenderingServer.frame_post_draw; get_viewport().get_texture().get_image().save_png("%s/fight_aim.png" % out_dir); print("saved fight_aim")
	h.fire_cd = 0.0; h.fire(); await get_tree().process_frame; await RenderingServer.frame_post_draw
	get_viewport().get_texture().get_image().save_png("%s/fight_fire.png" % out_dir); print("saved fight_fire")
	var n := 0
	while sol.state != "dead" and n < 12:
		aim_hero(h, chest.call()); await get_tree().process_frame; h.fire_cd = 0.0; h.fire(); n += 1; await get_tree().process_frame
	print("leader dead after ", n, " shots: ", sol.state == "dead")
	for _f in 10: await get_tree().process_frame
	await RenderingServer.frame_post_draw; get_viewport().get_texture().get_image().save_png("%s/fight_hit.png" % out_dir); print("saved fight_hit")
	h.sim_aim = false
	var got := false
	for _i in 120:
		await get_tree().process_frame
		for m in squad:
			if is_instance_valid(m) and m.state != "dead" and m.flash != null and m.flash.visible: got = true
		if got: break
	await RenderingServer.frame_post_draw; get_viewport().get_texture().get_image().save_png("%s/fight_back.png" % out_dir); print("saved fight_back, hero hp ", h.hp)
	var side := sf.cross(Vector3.UP).normalized()
	cam.global_position = sol.global_position + sf * 8.0 + side * 9.0 + Vector3(0, 2.2, 0); cam.look_at(sol.global_position + sf * 6.0 + Vector3(0, 1.1, 0)); cam.current = true
	for _f in 6: await get_tree().process_frame
	await RenderingServer.frame_post_draw; get_viewport().get_texture().get_image().save_png("%s/fight_side.png" % out_dir); print("saved fight_side")
	h.queue_free()

func aim_hero(h: Hero, p: Vector3) -> void:
	for _i in 4:
		h.rig.rotation = Vector3(h.pitch, h.yaw, 0); var d: Vector3 = p - h.rig.to_global(h.cam.position)
		h.yaw = atan2(-d.x, -d.z); h.pitch = atan2(d.y, Vector2(d.x, d.z).length())
	h.rig.rotation = Vector3(h.pitch, h.yaw, 0)
	h.body_yaw = h.yaw + PI; h.avatar.rotation.y = h.body_yaw

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="): out_dir = a.substr(6)
		elif a.begins_with("--shots="): shots = a.substr(8).split(","); play_shots = true
		elif a.begins_with("--batch="):                    # "--batch=1/4": with "all", render only every 4th view starting at the 2nd (one Godot process per batch keeps memory down)
			var bp := a.substr(8).split("/")
			if bp.size() == 2: batch_i = int(bp[0]); batch_n = maxi(int(bp[1]), 1)
		elif a == "--gi": use_gi = true
		elif a == "--noshadow": no_shadow = true
		elif a == "--nocover": no_cover = true
		elif a == "--nocars": no_cars = true
		elif a == "--nopeople": no_people = true
		elif a == "--nosoldiers": no_soldiers = true
		elif a == "--peace": peace = true
		elif a.begins_with("--students="): students = int(a.substr(11))
		elif a.begins_with("--squads="): squads = int(a.substr(9))
		elif a == "--lowtrees": low_trees = true
		elif a == "--noftrees": no_ftrees = true
		elif a == "--fartrees": far_only = true; low_trees = true
		elif a == "--noflora": no_flora = true
		elif a.begins_with("--maxavatars="): max_avatars = int(a.substr(13))
		elif a.begins_with("--walk="): walk_secs = float(a.substr(7)); play_shots = false
	info = JSON.parse_string(FileAccess.get_file_as_string(W + "world.json"))
	DirAccess.make_dir_recursive_absolute(out_dir)
	sky_and_light(); if no_shadow: sun.shadow_enabled = false
	make_materials(); load_chunks(); place_trees(); (place_cover() if not no_cover else null); (place_cars() if not no_cars else null); (place_flora() if not no_flora else null); (place_people() if not no_people else null)
	if peace:
		for sd in get_tree().get_nodes_in_group("soldiers"): sd.hostile = false
	var views := {}
	for v in info.views: views[v.name] = v
	views["people"] = {}
	views["soldiers"] = {}; views["soldiers_side"] = {}; views["fight"] = {}
	if not play_shots:
		spawn_player(views); return
	cam = Camera3D.new(); cam.fov = 58; cam.far = 2500.0; cam.current = true; add_child(cam); cam.attributes = CameraAttributesPractical.new()
	if shots.is_empty() or shots[0] == "" or shots[0] == "all" or not views.has(shots[0]):
		shots = PackedStringArray()
		var vi := 0
		for k in views.keys():
			if vi % batch_n == batch_i: shots.append(k)
			vi += 1
	for _f in 20: await get_tree().process_frame
	for name in shots:
		var v: Dictionary = views[name]
		if name == "people":                       # in front of the first walking student, looking at them
			if people == null or people.walkers.is_empty(): continue
			var wn: Node3D = people.walkers[0].node; var fw: Vector3 = wn.global_transform.basis.z
			var cp: Vector3 = wn.global_position + fw * 7.5 + Vector3.UP * 1.55; var lp: Vector3 = wn.global_position + Vector3.UP * .95
			v = {"pos": [cp.x, cp.y, cp.z], "look": [lp.x, lp.y, lp.z]}
		if name == "fight":
			await fight_scenario(); continue
		if name == "soldiers" or name == "soldiers_side":      # the first armed patrol, from the front / from the side
			var sw = null
			if people != null:
				for ww in people.walkers:
					if ww.get("armed", false): sw = ww; break
			if sw == null: continue
			var sn: Node3D = sw.node; var sf: Vector3 = sn.global_transform.basis.z; var sr := Vector3(-sf.z, 0, sf.x)
			var cp2: Vector3 = sn.global_position + (sf * 6.0 + sr * 1.0 if name == "soldiers" else sr * 5.5 + sf * 1.0) + Vector3.UP * 1.5; var lp2: Vector3 = sn.global_position - sf * 2.0 * (1.0 if name == "soldiers" else 0.0) + Vector3.UP * 1.0
			v = {"pos": [cp2.x, cp2.y, cp2.z], "look": [lp2.x, lp2.y, lp2.z]}
		cam.global_position = Vector3(v.pos[0], v.pos[1], v.pos[2]); cam.look_at(Vector3(v.look[0], v.look[1], v.look[2]))
		for _f in 14: await get_tree().process_frame
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("%s/%s.png" % [out_dir, name]); print("saved ", name)
	get_tree().quit()
