extends Node3D
## Students walking Legon's paths: Microsoft Rocketbox avatars (MIT) with Rocketbox walk cycles (same skeleton, so they play directly).
const A := "res://assets/rocketbox-avatars/"
const ANIM := "res://assets/rocketbox-animations/all_animations_max_motextr_xy/"
const ANIM_XYZ := "res://assets/rocketbox-animations/all_animations_max_motextr_xyz/"
var anims := {}          # file -> Animation
var walkers: Array = []

func avatar_dirs() -> Array:
	var out: Array = []
	var d := DirAccess.open(A)
	if d == null: return out
	for n in d.get_directories():
		if (n.begins_with("Male_Adult") or n.begins_with("Female_Adult")) and ResourceLoader.exists(A + "%s/Export/%s.fbx" % [n, n]): out.append(n)
	out.sort(); return out

func tex_prefix(n: String) -> String:
	var d := DirAccess.open(A + n + "/Textures/")
	if d == null: return ""
	for f in d.get_files():
		if f.ends_with("_body_color.tga"): return f.replace("_body_color.tga", "")
	return ""

func tones_for(n: String) -> Array:
	# skin-tone variants made by tools/skintone.py (t0 medium brown ... t3 deep brown); avatars that are already dark may also be used as they are (-1)
	var pre := tex_prefix(n); var out: Array = []
	for i in 4:
		if ResourceLoader.exists(A + "%s/Textures/%s_head_color_t%d.jpg" % [n, pre, i]): out.append(i)
	if out.size() < 4: out.append(-1)
	return out

## uniform: a name from Gear.UNIFORMS ("woodland", "black", ...) or "" for the clothes the avatar came in (needs the cloth mask made by tools/cloth_mask.py)
func has_uniform(n: String) -> bool:
	var pre := tex_prefix(n)
	return pre != "" and ResourceLoader.exists(A + "%s/Textures/%s_body_cloth.png" % [n, pre])

func make_avatar(n: String, tone := -1, uniform := "") -> Node3D:
	var root: Node3D = (load(A + "%s/Export/%s.fbx" % [n, n]) as PackedScene).instantiate()
	var tdir := A + n + "/Textures/"; var pre := tex_prefix(n)
	for mi in root.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		for s in m.mesh.get_surface_count():
			var sm: Material = m.mesh.surface_get_material(s); var nm := (sm.resource_name if sm else "")
			var key := "body" if nm.contains("body") else ("head" if nm.contains("head") else ("opacity" if nm.contains("opacity") else ""))
			if key == "" or pre == "": continue
			var mm := StandardMaterial3D.new(); mm.roughness = .72
			var c := tdir + "%s_%s_color.tga" % [pre, key]
			var ct := tdir + "%s_%s_color_t%d.jpg" % [pre, key, tone]
			if tone >= 0 and ResourceLoader.exists(ct): mm.albedo_texture = load(ct)
			elif ResourceLoader.exists(c): mm.albedo_texture = load(c)
			var nr := tdir + "%s_%s_normal.tga" % [pre, key]
			if key != "opacity" and ResourceLoader.exists(nr): mm.normal_enabled = true; mm.normal_texture = load(nr)
			if key == "opacity": mm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; mm.alpha_scissor_threshold = .5; mm.cull_mode = BaseMaterial3D.CULL_DISABLED
			if key == "head": mm.subsurf_scatter_enabled = true; mm.subsurf_scatter_strength = .3
			if key == "body" and uniform != "" and Gear.UNIFORMS.has(uniform) and ResourceLoader.exists(tdir + "%s_body_cloth.png" % pre):
				var sh := ShaderMaterial.new(); sh.shader = load("res://shaders/uniform.gdshader")
				sh.set_shader_parameter("albedo_tex", mm.albedo_texture); sh.set_shader_parameter("normal_tex", mm.normal_texture); sh.set_shader_parameter("cloth_mask", load(tdir + "%s_body_cloth.png" % pre))
				var u: Dictionary = Gear.UNIFORMS[uniform]; var cols: Array = u.c
				for i in 4: sh.set_shader_parameter("c%d" % i, cols[i])
				sh.set_shader_parameter("camo_scale", float(u.scale)); sh.set_shader_parameter("seed", float(hash(n) % 97))
				m.set_surface_override_material(s, sh); continue
			m.set_surface_override_material(s, mm)
	return root

func get_anim(file: String) -> Animation:
	if anims.has(file): return anims[file]
	var path := ANIM + file
	if not ResourceLoader.exists(path): path = ANIM_XYZ + file
	if not ResourceLoader.exists(path): anims[file] = null; return null
	var sc: Node = (load(path) as PackedScene).instantiate(); var best: Animation = null
	for ap in sc.find_children("*", "AnimationPlayer", true, false):
		for nm in (ap as AnimationPlayer).get_animation_list():
			var a: Animation = (ap as AnimationPlayer).get_animation(nm)
			if best == null or a.get_track_count() > best.get_track_count(): best = a
	if best != null: best = best.duplicate(); best.loop_mode = Animation.LOOP_LINEAR
	sc.free(); anims[file] = best; return best

var max_kinds := 99          # test pictures on a machine without a GPU keep every texture decompressed in RAM, so they can cap how many different avatars are loaded

func spawn(paths: Array, count: int, seed_: int) -> void:
	var dirs := avatar_dirs()
	if dirs.is_empty(): print("people: no avatars"); return
	if dirs.size() > max_kinds:
		var keep: Array = []; var i2 := 0
		var step := float(dirs.size()) / float(max_kinds)
		while keep.size() < max_kinds: keep.append(dirs[int(float(i2) * step) % dirs.size()]); i2 += 1
		dirs = keep
	var good: Array = []
	for p in paths:
		if p.pts.size() >= 6 and p.hw != "trunk": good.append(p)
	if good.is_empty(): return
	var rng := RandomNumberGenerator.new(); rng.seed = seed_
	for i in count:
		var p: Dictionary = good[rng.randi() % good.size()]
		var av_name: String = dirs[rng.randi() % dirs.size()]
		var female := av_name.begins_with("Female")
		var file: String = ("f_" if female else "m_") + String(["walk_neutral_01", "walk_stroll_01"][rng.randi() % 2]) + ".max.fbx"
		var anim := get_anim(file)
		if anim == null: continue
		var tn := tones_for(av_name); var tone: int = -1
		if not tn.is_empty():                                  # a spread of brown skin tones, weighted towards the middle
			var wts := {0: .22, 1: .34, 2: .3, 3: .14, -1: .5}; var tot := 0.0
			for t in tn: tot += float(wts[t])
			var r := rng.randf() * tot
			for t in tn:
				r -= float(wts[t])
				if r <= 0.0: tone = t; break
		var av := make_avatar(av_name, tone); add_child(av)
		var ap := av.find_children("*", "AnimationPlayer", true, false)
		if ap.is_empty(): av.queue_free(); continue
		var player: AnimationPlayer = ap[0]; var lib := AnimationLibrary.new(); lib.add_animation("walk", anim); player.add_animation_library("people", lib)
		var pts: PackedVector3Array = PackedVector3Array()
		var lane := 0.0
		if p.hw in ["footway", "path", "pedestrian", "cycleway", "track"]: lane = rng.randf_range(-.4, .4)
		else: lane = (1 if rng.randf() < .5 else -1) * (p.w * .5 + rng.randf_range(.7, 1.4))
		for k in p.pts.size():
			var a: Array = p.pts[k]; var b: Array = p.pts[min(k + 1, p.pts.size() - 1)]; var c: Array = p.pts[max(k - 1, 0)]
			var d := Vector3(b[0] - c[0], 0, b[2] - c[2]).normalized(); var right := Vector3(-d.z, 0, d.x)
			pts.append(Vector3(a[0], a[1], a[2]) + right * lane)
		var total: float = 0.0
		for k in range(1, pts.size()): total += pts[k].distance_to(pts[k - 1])
		var w := {"node": av, "player": player, "pts": pts, "total": total, "s": rng.randf() * total, "dir": 1.0 if rng.randf() < .5 else -1.0, "speed": rng.randf_range(1.0, 1.5), "female": female}
		w["base_speed"] = w.speed
		player.play("people/walk"); player.speed_scale = w.speed / 1.3; player.seek(rng.randf() * 1.2)
		Hitbox.attach(av, Callable(self, "civ_hit").bind(w))
		walkers.append(w)
	print("people placed: ", walkers.size())

## Armed patrols: squads of three or four soldiers in file along the roads, in helmets or balaclavas, plate carriers and packs, rifles held low-ready in both hands (see gear.gd).
func kit_for(rng: RandomNumberGenerator) -> Dictionary:
	var olive := Color(1, 1, 1); var black := Color(.24, .24, .24); var sand := Color(1.5, 1.28, .9)
	var v := rng.randi() % 4
	var kit := {"weapon": ["ak12", "ak105", "ak12", "mp5", "shotgun"][rng.randi() % 5], "vest": [olive, olive, black, sand][v]}
	kit["uniform"] = ["woodland" if rng.randf() < .65 else "olive", "woodland", "black", "desert"][v]          # black vests go with black clothes (the handlers), sand with desert
	var h := rng.randf()
	if h < .65: kit["head"] = "helmet"
	elif h < .85: kit["head"] = "balaclava"
	if rng.randf() < .55: kit["pack"] = true
	if rng.randf() < .5: kit["radio"] = true
	return kit

func spawn_armed(paths: Array, squads: int, seed_: int) -> void:
	var dirs := avatar_dirs(); if dirs.is_empty(): return
	var males: Array = []
	for n in dirs:
		if String(n).begins_with("Male") and has_uniform(n): males.append(n)
	if males.is_empty(): males = dirs
	if males.size() > max_kinds: males = males.slice(0, max_kinds)
	var good: Array = []
	for p in paths:
		if p.pts.size() >= 8 and not (p.hw in ["trunk", "service"]):      # not the car-park aisles: the parked cars stand right on them
			var tot := 0.0
			for k in range(1, p.pts.size()): tot += Vector3(p.pts[k][0], p.pts[k][1], p.pts[k][2]).distance_to(Vector3(p.pts[k - 1][0], p.pts[k - 1][1], p.pts[k - 1][2]))
			if tot > 70.0: good.append(p)
	if good.is_empty(): return
	var rng := RandomNumberGenerator.new(); rng.seed = seed_
	var made := 0
	for sq in squads:
		var p: Dictionary = good[rng.randi() % good.size()]
		var pts := PackedVector3Array(); var total := 0.0
		for k in p.pts.size():
			var a: Array = p.pts[k]; var b: Array = p.pts[min(k + 1, p.pts.size() - 1)]; var c: Array = p.pts[max(k - 1, 0)]
			var d := Vector3(b[0] - c[0], 0, b[2] - c[2]).normalized(); var right := Vector3(-d.z, 0, d.x)
			pts.append(Vector3(a[0], a[1], a[2]))      # the middle of the road: cars are parked along its edges
		for k in range(1, pts.size()): total += pts[k].distance_to(pts[k - 1])
		var s0 := rng.randf() * total; var dir := 1.0 if rng.randf() < .5 else -1.0; var speed := rng.randf_range(1.2, 1.5); var squad: Array = []
		for i in rng.randi_range(3, 4):
			var av_name: String = males[rng.randi() % males.size()]
			var tn := tones_for(av_name); var tone: int = -1
			if not tn.is_empty(): tone = int(tn[rng.randi() % tn.size()])
			var w := {"pts": pts, "total": total, "s": clampf(s0 - dir * float(i) * 2.4, 0.0, total), "dir": dir, "speed": speed, "armed": true}
			var sol := Soldier.create(self, self, av_name, tone, kit_for(rng), w)
			if sol == null: continue
			w["node"] = sol; w["player"] = sol.anim; sol.anim.speed_scale = speed / 1.3; sol.anim.seek(rng.randf() * 1.2)
			squad.append(sol); walkers.append(w); made += 1
		for m in squad: (m as Soldier).squad = squad
	print("soldiers placed: ", made)

## position and travelling direction at distance s along a walker's path
func pos_on(w: Dictionary, s: float) -> Array:
	var pts: PackedVector3Array = w.pts; var acc := 0.0; var pos: Vector3 = pts[0]; var tg := Vector3.FORWARD
	for k in range(1, pts.size()):
		var seg := pts[k].distance_to(pts[k - 1])
		if acc + seg >= s: var t: float = (s - acc) / maxf(seg, .001); pos = pts[k - 1].lerp(pts[k], t); tg = pts[k] - pts[k - 1]; break
		acc += seg
	return [pos, tg]

## A bullet lands on a student: they are not hurt (the story keeps the campus alive) but they bolt away from the shooter for a while.
func civ_hit(_dmg: float, dir: Vector3, pos: Vector3, _head: bool, w: Dictionary) -> void:
	Fx.impact(self, pos, -dir, "dust")
	if w.get("panic", 0.0) > 0.0 or not is_instance_valid(w.node): return
	w["panic"] = 12.0; w["speed"] = 3.6
	var hero := get_tree().get_first_node_in_group("hero") as Node3D
	if hero != null:
		var here: Vector3 = (w.node as Node3D).global_position; var ahead: Vector3 = pos_on(w, w.s + 4.0 * float(w.dir))[0]
		if ahead.distance_to(hero.global_position) < here.distance_to(hero.global_position): w.dir = -float(w.dir)
	var run := get_anim(("f_" if w.get("female", false) else "m_") + "run_neutral_01.max.fbx"); var pl: AnimationPlayer = w.player
	if run != null:
		if not pl.has_animation("people/run"): (pl.get_animation_library("people") as AnimationLibrary).add_animation("run", run)
		pl.play("people/run", .2); pl.speed_scale = 1.0

func _process(dt: float) -> void:
	for w in walkers:
		if w.get("hold", false) or not is_instance_valid(w.node): continue
		if w.get("panic", 0.0) > 0.0:
			w.panic -= dt
			if w.panic <= 0.0: w.speed = w.get("base_speed", 1.2); (w.player as AnimationPlayer).play("people/walk", .3); (w.player as AnimationPlayer).speed_scale = w.speed / 1.3
		w.s += w.dir * w.speed * dt
		if w.s > w.total: w.s = w.total; w.dir = -1.0
		elif w.s < 0.0: w.s = 0.0; w.dir = 1.0
		var pt := pos_on(w, w.s); var tg: Vector3 = (pt[1] as Vector3) * float(w.dir)
		var n: Node3D = w.node; n.global_position = pt[0]
		tg.y = 0.0
		if tg.length() > .01: n.global_rotation.y = atan2(tg.x, tg.z)
