extends Node3D
## Shooting range for checking the combat: the hero, soldiers standing 20 m away, a wall and a car to shoot at. Scripted test shots, or play it yourself with --play.
## Run:  godot --path godot res://scenes/range.tscn -- --out=/some/dir --shots=ready,aim,fire   (add --play for a person at the keyboard)
var out_dir := "user://shots"
var shots: PackedStringArray = ["ready", "aim", "fire", "impact", "hit", "dead", "reload", "hostile", "switch"]
var play_it := false
var hero: Hero
var people: Node
var sols: Array = []
var cam: Camera3D

func sky_and_light() -> void:
	var sm := ProceduralSkyMaterial.new(); sm.sky_top_color = Color(.32, .5, .82); sm.sky_horizon_color = Color(.72, .8, .88); sm.ground_horizon_color = Color(.55, .55, .5); sm.ground_bottom_color = Color(.3, .3, .28)
	var sky := Sky.new(); sky.sky_material = sm
	var env := Environment.new(); env.background_mode = Environment.BG_SKY; env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY; env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX; env.tonemap_white = 6.0
	env.glow_enabled = true; env.glow_intensity = .3; env.glow_hdr_threshold = 1.4
	var we := WorldEnvironment.new(); we.environment = env; add_child(we)
	var sun := DirectionalLight3D.new(); sun.light_energy = 3.0; sun.light_color = Color(1, .96, .9); sun.shadow_enabled = true; sun.shadow_normal_bias = 1.2
	add_child(sun); sun.global_transform = Transform3D(Basis.looking_at(Vector3(-.45, -.8, -.55).normalized(), Vector3.UP), Vector3.ZERO)

func solid(name: String, size: Vector3, pos: Vector3, col: Color, yaw := 0.0) -> StaticBody3D:
	var b := StaticBody3D.new(); b.name = name; var cs := CollisionShape3D.new(); var bx := BoxShape3D.new(); bx.size = size; cs.shape = bx; b.add_child(cs)
	var mi := MeshInstance3D.new(); var bm := BoxMesh.new(); bm.size = size; mi.mesh = bm; var m := StandardMaterial3D.new(); m.albedo_color = col; m.roughness = .9; mi.material_override = m; b.add_child(mi)
	add_child(b); b.global_position = pos; b.rotation.y = yaw; return b

func build() -> void:
	solid("ground", Vector3(300, 1, 300), Vector3(0, -.5, 0), Color(.45, .35, .25))
	solid("wall", Vector3(8, 3, .4), Vector3(-7, 1.5, -12), Color(.78, .77, .74))
	var car := solid("car_colliders", Vector3(4.6, 1.5, 1.8), Vector3(7, .75, -9), Color(.5, .5, .55), .35)
	people = (load("res://scripts/people.gd") as GDScript).new(); add_child(people)
	hero = Hero.new(); hero.people = people; hero.sim_on = true; add_child(hero); hero.global_position = Vector3(0, 0, 0); hero.start_pos = hero.global_position; hero.look_toward(Vector3(0, 0, -20))
	spawn_soldiers()
	cam = Camera3D.new(); cam.fov = 50; add_child(cam)

func spawn_soldiers() -> void:
	var olive := Color(1, 1, 1); var black := Color(.22, .22, .22)
	var kits := [
		["Male_Adult_02", 3, {"head": "helmet", "vest": olive, "pack": true, "radio": true, "weapon": "ak12", "uniform": "woodland"}],
		["Male_Adult_04", 2, {"head": "balaclava", "vest": black, "weapon": "ak105", "uniform": "black"}],
		["Male_Adult_12", 3, {"head": "helmet", "vest": olive, "pack": true, "weapon": "mp5", "uniform": "olive"}],
	]
	var dirs: Array = people.avatar_dirs()
	sols = []
	for i in kits.size():
		var k: Array = kits[i]; var nm: String = k[0] if dirs.has(k[0]) else String(dirs[(i + 2) % dirs.size()])
		var tn: Array = people.tones_for(nm); var tone: int = int(k[1]) if tn.has(int(k[1])) else (int(tn[0]) if not tn.is_empty() else -1)
		var s := Soldier.create(people, self, nm, tone, k[2])
		if s == null: continue
		s.global_position = Vector3((i - 1) * 3.2, 0, -20 - (i % 2) * 2.0); s.hostile = false; s.play("idle"); sols.append(s)
		s.squad = sols

func frames(n: int) -> void:
	for i in n: await get_tree().process_frame

func snap(name: String) -> void:
	await RenderingServer.frame_post_draw
	get_viewport().get_texture().get_image().save_png("%s/%s.png" % [out_dir, name]); print("saved ", name)

## point the hero's camera ray at p (the camera sits beside and behind the hero, so solve a few times)
func aim_at(p: Vector3) -> void:
	for _i in 4:
		hero.rig.rotation = Vector3(hero.pitch, hero.yaw, 0); var cp := hero.rig.to_global(hero.cam.position); var d := p - cp
		hero.yaw = atan2(-d.x, -d.z); hero.pitch = atan2(d.y, Vector2(d.x, d.z).length())
	hero.rig.rotation = Vector3(hero.pitch, hero.yaw, 0)
	hero.body_yaw = hero.yaw + PI; hero.avatar.rotation.y = hero.body_yaw       # in play the body turns to the aim within a quarter second

func chest(s: Soldier) -> Vector3:
	return s.global_position + Vector3(0, 1.3, 0)

func use_hero_camera() -> void:
	hero.cam.current = true

func use_test_camera(from: Vector3, to: Vector3, fov := 50.0) -> void:
	cam.fov = fov; cam.current = true; cam.global_position = from; cam.look_at(to)

func refill() -> void:
	for n in Weapons.ORDER:
		var w: Dictionary = Weapons.DB[n]; hero.ammo[n] = [int(w.mag), int(w.reserve)]

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="): out_dir = a.substr(6)
		elif a.begins_with("--shots="): shots = a.substr(8).split(",")
		elif a == "--play": play_it = true
	DirAccess.make_dir_recursive_absolute(out_dir)
	sky_and_light(); build(); Fx.still = not play_it
	if play_it:
		hero.sim_on = false; for s in sols: s.hostile = true
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED; return
	await frames(40)
	for name in shots:
		match name:
			"ready":
				hero.sim = Vector2.ZERO; await frames(15); await snap("ready")
				use_test_camera(Vector3(2.6, 1.5, 3.5), hero.global_position + Vector3(0, 1.1, 0), 40.0); await frames(3); await snap("ready_side"); use_hero_camera()
			"aim":
				hero.sim_aim = true; aim_at(chest(sols[1])); await frames(25); await snap("aim")
				use_test_camera(hero.global_position + Vector3(3.2, 1.6, -.5), hero.global_position + Vector3(0, 1.4, -.6), 30.0); await frames(3); await snap("aim_side"); use_hero_camera()
			"fire":
				hero.sim_aim = true; aim_at(chest(sols[1])); await frames(5); refill(); hero.fire(); await frames(1); await snap("fire")
				use_test_camera(hero.global_position + Vector3(3.2, 1.6, -.5), hero.global_position + Vector3(0, 1.4, -.9), 30.0); hero.fire_cd = 0; hero.fire(); await frames(1); await snap("fire_side")
				use_test_camera(hero.global_position + Vector3(0, 7.0, 1.2), hero.global_position + Vector3(0, 1.2, -.6), 35.0); await frames(2); await snap("fire_top"); use_hero_camera()
			"impact":
				hero.sim_aim = true; refill(); aim_at(Vector3(-7, 1.6, -12)); await frames(4)
				for i in 6: hero.fire(); await frames(1)
				aim_at(Vector3(3, 0, -16)); await frames(2); for i in 5: hero.fire(); await frames(1)
				aim_at(Vector3(7, .9, -9)); await frames(2); for i in 3: hero.fire(); await frames(1)
				use_test_camera(Vector3(-2.0, 1.7, -7.5), Vector3(-7, 1.4, -12), 55.0); await frames(2); await snap("impact_wall")
				use_test_camera(Vector3(3.0, 1.6, -4.0), Vector3(7, .9, -9), 55.0); await frames(2); await snap("impact_car"); use_hero_camera()
			"hit":
				hero.sim_aim = true; refill(); aim_at(chest(sols[0])); await frames(4); hero.fire_cd = 0; hero.fire(); await frames(1)
				use_test_camera(sols[0].global_position + Vector3(2.5, 1.7, 3.5), chest(sols[0]), 32.0); await frames(1); await snap("hit")
			"dead":
				hero.sim_aim = true; refill()
				for s in sols:
					var n := 0
					while s.state != "dead" and n < 12: aim_at(chest(s)); await frames(2); hero.fire_cd = 0; hero.fire(); n += 1; await frames(1)
				await frames(25); use_test_camera(Vector3(0, 2.6, -8.0), Vector3(0, .6, -21.0), 50.0); await frames(2); await snap("dead"); use_hero_camera()
			"reload":
				hero.sim_aim = false; hero.start_reload(); hero.reload_left = hero.reload_total * .5; await frames(6); await snap("reload"); hero.reload_left = .0; await frames(2)
			"hostile":
				for s in sols: s.queue_free()
				await frames(2); spawn_soldiers(); hero.sim_aim = false; Fx.still = true
				for s in sols: s.hostile = true; s.global_position.z += 8.0
				(sols[0] as Soldier)._alarm(hero.global_position)
				use_test_camera(Vector3(7.0, 1.8, -5.0), Vector3(0, 1.3, -12.0), 42.0)
				var got := false
				for i in 300:
					await frames(1)
					for s in sols:
						if s.flash != null and s.flash.visible: got = true
					if got: break
				await snap("hostile_soldiers"); use_hero_camera(); await frames(1); await snap("hostile_hero"); print("hero hp ", hero.hp)
			"move":
				hero.sim_aim = false; hero.sim = Vector2(0, 1); await frames(30); await snap("move_walk")
				use_test_camera(hero.global_position + Vector3(4.0, 1.5, 1.0), hero.global_position + Vector3(0, 1.0, -1.0), 38.0); await frames(2); await snap("move_walk_side"); use_hero_camera()
				hero.sim_run = true; await frames(30); await snap("move_run")
				use_test_camera(hero.global_position + Vector3(4.0, 1.5, 1.0), hero.global_position + Vector3(0, 1.0, -1.0), 38.0); await frames(2); await snap("move_run_side"); use_hero_camera()
				hero.sim_run = false; hero.sim = Vector2(1, 0); hero.sim_aim = true; await frames(30); await snap("move_strafe"); hero.sim = Vector2.ZERO; hero.sim_aim = false
			"down":
				hero.sim = Vector2.ZERO; hero.hurt(500.0, hero.global_position + Vector3(0, 1, -10))
				var guard := 0
				while hero.dead and hero.down_t > 3.2 and guard < 200: await frames(1); guard += 1    # wait by the hero's own clock: slow frames run several physics steps each
				use_test_camera(hero.global_position + Vector3(4.0, 2.0, 3.0), hero.global_position + Vector3(0, .3, 0), 45.0); await frames(2); await snap("down_side")
				print("dropped=", hero.dropped, " at ", hero.dropped.global_position if hero.dropped != null else Vector3.ZERO, " hero at ", hero.global_position, " down_t=", hero.down_t)
				if hero.dropped != null:
					for c in hero.dropped.get_children(): print("  child ", c.name, " ", c.get_class(), " ", (c as Node3D).global_position if c is Node3D else "")
				hero.hud.visible = false; await frames(1); await snap("down_clean"); hero.hud.visible = true
				use_hero_camera(); await snap("down_hero")
			"switch":
				hero.sim_aim = false
				for i in [2, 3]:
					hero.switch_left = 0; hero.select(i); hero.switch_left = .12; await frames(4); hero.sim_aim = true; aim_at(Vector3(0, 1.3, -20)); await frames(20); await snap("weapon_%d" % i); hero.sim_aim = false
	get_tree().quit()
