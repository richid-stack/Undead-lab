extends Node3D
## Students walking Legon's paths: Microsoft Rocketbox avatars (MIT) with Rocketbox walk cycles (same skeleton, so they play directly).
const A := "res://assets/rocketbox-avatars/"
const ANIM := "res://assets/rocketbox-animations/all_animations_max_motextr_xy/"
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

func make_avatar(n: String) -> Node3D:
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
			if ResourceLoader.exists(c): mm.albedo_texture = load(c)
			var nr := tdir + "%s_%s_normal.tga" % [pre, key]
			if key != "opacity" and ResourceLoader.exists(nr): mm.normal_enabled = true; mm.normal_texture = load(nr)
			if key == "opacity": mm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; mm.alpha_scissor_threshold = .5; mm.cull_mode = BaseMaterial3D.CULL_DISABLED
			if key == "head": mm.subsurf_scatter_enabled = true; mm.subsurf_scatter_strength = .3
			m.set_surface_override_material(s, mm)
	return root

func get_anim(file: String) -> Animation:
	if anims.has(file): return anims[file]
	var path := ANIM + file
	if not ResourceLoader.exists(path): anims[file] = null; return null
	var sc: Node = (load(path) as PackedScene).instantiate(); var best: Animation = null
	for ap in sc.find_children("*", "AnimationPlayer", true, false):
		for nm in (ap as AnimationPlayer).get_animation_list():
			var a: Animation = (ap as AnimationPlayer).get_animation(nm)
			if best == null or a.get_track_count() > best.get_track_count(): best = a
	if best != null: best = best.duplicate(); best.loop_mode = Animation.LOOP_LINEAR
	sc.free(); anims[file] = best; return best

func spawn(paths: Array, count: int, seed_: int) -> void:
	var dirs := avatar_dirs()
	if dirs.is_empty(): print("people: no avatars"); return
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
		var av := make_avatar(av_name); add_child(av)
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
		var w := {"node": av, "player": player, "pts": pts, "total": total, "s": rng.randf() * total, "dir": 1.0 if rng.randf() < .5 else -1.0, "speed": rng.randf_range(1.0, 1.5) }
		player.play("people/walk"); player.speed_scale = w.speed / 1.3; player.seek(rng.randf() * 1.2)
		walkers.append(w)
	print("people placed: ", walkers.size())

func _process(dt: float) -> void:
	for w in walkers:
		w.s += w.dir * w.speed * dt
		if w.s > w.total: w.s = w.total; w.dir = -1.0
		elif w.s < 0.0: w.s = 0.0; w.dir = 1.0
		var pts: PackedVector3Array = w.pts; var acc := 0.0; var pos: Vector3 = pts[0]; var tg := Vector3.FORWARD
		for k in range(1, pts.size()):
			var seg := pts[k].distance_to(pts[k - 1])
			if acc + seg >= w.s: var t: float = (w.s - acc) / maxf(seg, .001); pos = pts[k - 1].lerp(pts[k], t); tg = (pts[k] - pts[k - 1]) * float(w.dir); break
			acc += seg
		var n: Node3D = w.node; n.global_position = pos
		tg.y = 0.0
		if tg.length() > .01: n.global_rotation.y = atan2(tg.x, tg.z)
