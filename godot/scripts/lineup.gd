extends Node3D
## Character line-up: Rocketbox avatars in several field loadouts on a plain lawn, for checking the gear (helmet, vest, pack, radio, rifle in both hands).
## Run:  godot --path godot res://scenes/lineup.tscn -- --out=/some/dir --shots=group,front,side
const A := "res://assets/"
var out_dir := "user://shots"
var shots: PackedStringArray = ["group", "front", "side", "back"]
var cam: Camera3D
var people: Node
var stand: Array = []
var animate := false

func sky_and_light() -> void:
	var sm := ProceduralSkyMaterial.new(); sm.sky_top_color = Color(.32, .5, .82); sm.sky_horizon_color = Color(.72, .8, .88); sm.ground_horizon_color = Color(.55, .55, .5); sm.ground_bottom_color = Color(.3, .3, .28)
	var sky := Sky.new(); sky.sky_material = sm
	var env := Environment.new(); env.background_mode = Environment.BG_SKY; env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY; env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX; env.tonemap_white = 6.0
	env.ssao_enabled = true; env.ssao_radius = 1.0; env.ssao_intensity = 1.8
	var we := WorldEnvironment.new(); we.environment = env; add_child(we)
	var sun := DirectionalLight3D.new(); sun.light_energy = 3.0; sun.light_color = Color(1, .96, .9); sun.shadow_enabled = true; sun.shadow_normal_bias = 1.2
	add_child(sun); sun.global_transform = Transform3D(Basis.looking_at(Vector3(-.45, -.8, -.55).normalized(), Vector3.UP), Vector3.ZERO)

func add_ground() -> void:
	var mi := MeshInstance3D.new(); var pm := PlaneMesh.new(); pm.size = Vector2(120, 120); mi.mesh = pm
	var m := StandardMaterial3D.new(); m.albedo_color = Color(.42, .33, .24); m.roughness = 1.0; mi.material_override = m; add_child(mi)

# name, avatar, skin tone, kit
func loadouts() -> Array:
	var olive := Color(1, 1, 1); var black := Color(.22, .22, .22); var tan := Color(1.5, 1.25, .85)
	return [
		["infantry", "Male_Adult_01", 2, {"head": "helmet", "vest": olive, "pack": true, "radio": true, "weapon": "ak12"}],
		["handler",  "Male_Adult_02", 3, {"head": "balaclava", "vest": black, "radio": true, "weapon": "ak105"}],
		["trooper",  "Female_Adult_01", 1, {"head": "helmet", "vest": olive, "pack": true, "weapon": "mp5"}],
		["guard",    "Male_Adult_03", 2, {"weapon": "shotgun", "radio": true}],
		["officer",  "Male_Adult_04", 3, {"vest": tan, "radio": true, "weapon": "pistol"}],
		["civilian", "Female_Adult_02", 1, {}],
	]

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="): out_dir = a.substr(6)
		elif a.begins_with("--shots="): shots = a.substr(8).split(",")
		elif a == "--anim": animate = true
	DirAccess.make_dir_recursive_absolute(out_dir)
	sky_and_light(); add_ground()
	people = (load("res://scripts/people.gd") as GDScript).new(); add_child(people)
	var L := loadouts(); var dirs: Array = people.avatar_dirs(); print("avatars: ", dirs)
	for i in L.size():
		var d: Array = L[i]; var name: String = d[1]
		if not dirs.has(name): name = dirs[i % dirs.size()]
		var tn: Array = people.tones_for(name); var tone: int = int(d[2]) if tn.has(int(d[2])) else (int(tn[0]) if not tn.is_empty() else -1)
		var av: Node3D = people.make_avatar(name, tone); add_child(av); av.position = Vector3((i - (L.size() - 1) / 2.0) * 1.1, 0, 0)
		av.rotation_degrees.y = float(i % 3 - 1) * 8.0
		var r := Gear.dress(av, d[3]); print(d[0], " ", name, " ", r.keys())
		stand.append(av)
		if animate:                                                          # the walk cycle plays under the arm IK
			var an: Animation = people.get_anim(("f_" if name.begins_with("Female") else "m_") + "walk_neutral_01.max.fbx")
			var ap := av.find_children("*", "AnimationPlayer", true, false)
			if an != null and not ap.is_empty():
				var pl: AnimationPlayer = ap[0]; var lib := AnimationLibrary.new(); lib.add_animation("walk", an); pl.add_animation_library("people", lib); pl.play("people/walk"); pl.seek(.3 * i)
	cam = Camera3D.new(); cam.fov = 40; cam.current = true; add_child(cam); cam.attributes = CameraAttributesPractical.new()
	var cx := 0.0
	var views := {
		"group": [Vector3(0, 1.5, 7.2), Vector3(0, 1.0, 0)],
		"front": [Vector3(-2.2, 1.45, 3.4), Vector3(-1.9, 1.15, 0)],
		"front2": [Vector3(-0.2, 1.45, 3.4), Vector3(-0.35, 1.15, 0)],
		"front3": [Vector3(1.9, 1.45, 3.4), Vector3(1.55, 1.15, 0)],
		"side": [Vector3(3.6, 1.35, 1.8), Vector3(-1.1, 1.1, 0)],
		"back": [Vector3(-1.2, 1.5, -4.0), Vector3(-1.1, 1.2, 0)],
		"close": [Vector3(-2.1, 1.45, 1.5), Vector3(-2.75, 1.25, 0)],
		"close2": [Vector3(-1.3, 1.45, 1.5), Vector3(-1.65, 1.25, 0)],
		"close3": [Vector3(-0.2, 1.45, 1.5), Vector3(-0.55, 1.25, 0)],
	}
	for _f in 8: await get_tree().process_frame
	for name in shots:
		var v: Array = views[name]; cam.global_position = v[0]; cam.look_at(v[1])
		for _f in 5: await get_tree().process_frame
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("%s/%s.png" % [out_dir, name]); print("saved ", name)
	get_tree().quit()
