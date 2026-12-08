class_name Fx
extends RefCounted
## Effects for shooting: sounds (real recordings in audio/sfx), muzzle flash, tracers, impact dust and sparks, bullet-hole decals, a body that falls.
## Everything is made in code from three small procedural textures, so there is nothing to import except the sounds.
static var still := false          # test pictures: tracers stand still for three frames instead of flying
static var _tex := {}
static var _snd := {}
static var _decals: Array = []

static func scene_root(ctx: Node) -> Node:
	var t := ctx.get_tree()
	return t.current_scene if t.current_scene != null else t.root

# ---------------------------------------------------------------- sound
static func stream(name: String) -> AudioStream:
	if _snd.has(name): return _snd[name]
	var p := "res://audio/sfx/%s.ogg" % name
	var s: AudioStream = load(p) if ResourceLoader.exists(p) else null
	_snd[name] = s
	return s

static func sound(ctx: Node, name: String, pos: Vector3, db := 0.0, pitch := 1.0, max_d := 800.0) -> void:
	var s := stream(name)
	if s == null: return
	var p := AudioStreamPlayer3D.new(); p.stream = s; p.volume_db = db; p.pitch_scale = pitch; p.max_distance = max_d; p.unit_size = 12.0
	scene_root(ctx).add_child(p); p.global_position = pos; p.play(); p.finished.connect(p.queue_free)

# ---------------------------------------------------------------- textures
static func star_texture() -> Texture2D:
	if _tex.has("star"): return _tex["star"]
	var n := 128; var img := Image.create(n, n, false, Image.FORMAT_RGBA8)
	for y in n:
		for x in n:
			var dx := (float(x) + .5) / n * 2.0 - 1.0; var dy := (float(y) + .5) / n * 2.0 - 1.0; var r := sqrt(dx * dx + dy * dy)
			var a := exp(-r * r * 7.0)
			for k in 5:                                                       # five spikes, the way a muzzle blast looks from the side
				var ang := float(k) * TAU / 5.0 + .3; var perp := absf(-sin(ang) * dx + cos(ang) * dy); var along := absf(cos(ang) * dx + sin(ang) * dy)
				a = maxf(a, exp(-perp * perp * 520.0) * clampf(1.0 - along * 1.05, 0.0, 1.0))
			img.set_pixel(x, y, Color(1.0, .86 - r * .25, .52 - r * .3, clampf(a, 0.0, 1.0)))
	var t := ImageTexture.create_from_image(img); _tex["star"] = t; return t

static func puff_texture() -> Texture2D:
	if _tex.has("puff"): return _tex["puff"]
	var n := 64; var img := Image.create(n, n, false, Image.FORMAT_RGBA8); var rng := RandomNumberGenerator.new(); rng.seed = 3
	for y in n:
		for x in n:
			var dx := (float(x) + .5) / n * 2.0 - 1.0; var dy := (float(y) + .5) / n * 2.0 - 1.0; var r := sqrt(dx * dx + dy * dy)
			var a := clampf(1.0 - r, 0.0, 1.0); a = a * a * (3.0 - 2.0 * a) * (.8 + rng.randf() * .2)
			img.set_pixel(x, y, Color(1, 1, 1, a))
	var t := ImageTexture.create_from_image(img); _tex["puff"] = t; return t

static func hole_texture() -> Texture2D:
	if _tex.has("hole"): return _tex["hole"]
	var n := 64; var img := Image.create(n, n, false, Image.FORMAT_RGBA8); var rng := RandomNumberGenerator.new(); rng.seed = 9
	var wob: Array = []
	for i in 12: wob.append(rng.randf_range(.75, 1.15))
	for y in n:
		for x in n:
			var dx := (float(x) + .5) / n * 2.0 - 1.0; var dy := (float(y) + .5) / n * 2.0 - 1.0; var r := sqrt(dx * dx + dy * dy)
			var ang := fposmod(atan2(dy, dx), TAU) / TAU * 12.0; var w: float = lerpf(wob[int(ang) % 12], wob[(int(ang) + 1) % 12], ang - floorf(ang))
			var rr := r / w
			var core := 1.0 - smoothstep(.16, .26, rr)                         # dark hole
			var chip := (1.0 - smoothstep(.4, .95, rr)) * .55                  # lighter scuffed ring
			var c := Color(.02, .02, .02, core) if core > .5 else Color(.62, .6, .56, chip)
			img.set_pixel(x, y, c)
	var t := ImageTexture.create_from_image(img); _tex["hole"] = t; return t

# ---------------------------------------------------------------- muzzle flash
## A flash that sits on a muzzle: a glowing star facing the camera and a short warm light. show_flash() lights it for a few frames.
class Flash:
	extends Node3D
	var quad: MeshInstance3D
	var lamp: OmniLight3D
	var frames_left := 0
	func _process(_dt: float) -> void:
		if frames_left > 0:
			frames_left -= 1
			if frames_left == 0: visible = false
	func show_flash(scale_: float = 1.0) -> void:
		visible = true; frames_left = 3
		quad.scale = Vector3.ONE * scale_ * randf_range(.8, 1.25); quad.rotation.z = randf() * TAU
		lamp.light_energy = randf_range(3.5, 5.5) * scale_

static func make_flash(muzzle: Node3D) -> Flash:
	var f := Flash.new(); f.name = "flash"; f.visible = false
	var q := MeshInstance3D.new(); var qm := QuadMesh.new(); qm.size = Vector2(.42, .42); q.mesh = qm
	var m := StandardMaterial3D.new(); m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; m.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	m.albedo_texture = star_texture(); m.albedo_color = Color(2.6, 2.0, 1.2); m.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED; m.billboard_keep_scale = true; m.cull_mode = BaseMaterial3D.CULL_DISABLED
	q.material_override = m; q.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF; f.add_child(q); f.quad = q
	var l := OmniLight3D.new(); l.light_color = Color(1.0, .72, .38); l.omni_range = 8.0; l.light_energy = 4.0; l.light_specular = .4; l.shadow_enabled = false; f.add_child(l); f.lamp = l
	muzzle.add_child(f); return f

# ---------------------------------------------------------------- tracers
class Streak:
	extends Node3D
	var start := Vector3.ZERO
	var dir := Vector3.FORWARD
	var dist := 1.0
	var traveled := 0.0
	var speed := 520.0
	var seg := 2.2
	var frames := 0
	var hold := false
	var mi: MeshInstance3D
	func _process(dt: float) -> void:
		frames += 1
		var a := 0.0; var b := dist
		if hold:
			if frames > 3: queue_free(); return
		else:
			traveled += speed * dt
			if traveled - seg >= dist: queue_free(); return
			a = clampf(traveled - seg, 0.0, dist); b = clampf(traveled, 0.0, dist)
		var up := Vector3.UP if absf(dir.y) < .95 else Vector3.RIGHT
		global_transform = Transform3D(Basis.looking_at(dir, up).scaled(Vector3(1, 1, maxf(b - a, .02))), start + dir * (a + b) * .5)

static func tracer(ctx: Node, from: Vector3, to: Vector3) -> void:
	var d := to - from; var dist := d.length()
	if dist < 1.0: return
	var s := Streak.new(); s.start = from; s.dir = d / dist; s.dist = dist; s.hold = still
	var mi := MeshInstance3D.new(); var bm := BoxMesh.new(); bm.size = Vector3(.016, .016, 1.0); mi.mesh = bm; mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var m := StandardMaterial3D.new(); m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; m.albedo_color = Color(3.2, 2.3, 1.1); mi.material_override = m
	s.add_child(mi); scene_root(ctx).add_child(s)

# ---------------------------------------------------------------- impacts
static func _puff(ctx: Node, pos: Vector3, nrm: Vector3, col: Color, amount: int, size: float, life: float, speed: float) -> void:
	var p := CPUParticles3D.new(); p.one_shot = true; p.amount = amount; p.lifetime = life; p.explosiveness = 1.0; p.local_coords = false
	p.direction = nrm; p.spread = 48.0; p.initial_velocity_min = speed * .35; p.initial_velocity_max = speed; p.gravity = Vector3(0, -1.4, 0); p.damping_min = 2.0; p.damping_max = 4.0
	var qm := QuadMesh.new(); qm.size = Vector2(size, size); p.mesh = qm
	var m := StandardMaterial3D.new(); m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; m.albedo_texture = puff_texture()
	m.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES; m.particles_anim_h_frames = 1; m.particles_anim_v_frames = 1; m.vertex_color_use_as_albedo = true; m.cull_mode = BaseMaterial3D.CULL_DISABLED
	p.material_override = m
	var g := Gradient.new(); g.set_color(0, Color(col.r, col.g, col.b, .75)); g.set_color(1, Color(col.r, col.g, col.b, 0.0)); p.color_ramp = g
	var c := Curve.new(); c.add_point(Vector2(0, .35)); c.add_point(Vector2(1, 1.6)); p.scale_amount_curve = c
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	scene_root(ctx).add_child(p); p.global_position = pos; p.emitting = true
	ctx.get_tree().create_timer(life + .3).timeout.connect(p.queue_free)

static func _sparks(ctx: Node, pos: Vector3, nrm: Vector3, amount: int) -> void:
	var p := CPUParticles3D.new(); p.one_shot = true; p.amount = amount; p.lifetime = .45; p.explosiveness = 1.0; p.local_coords = false
	p.direction = nrm; p.spread = 55.0; p.initial_velocity_min = 3.0; p.initial_velocity_max = 9.0; p.gravity = Vector3(0, -9.8, 0)
	var sm := SphereMesh.new(); sm.radius = .012; sm.height = .024; sm.radial_segments = 6; sm.rings = 3; p.mesh = sm
	var m := StandardMaterial3D.new(); m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; m.albedo_color = Color(3.0, 2.0, .8); p.material_override = m
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	scene_root(ctx).add_child(p); p.global_position = pos; p.emitting = true
	ctx.get_tree().create_timer(.8).timeout.connect(p.queue_free)

static func _hole(ctx: Node, pos: Vector3, nrm: Vector3) -> void:
	var d := Decal.new(); d.texture_albedo = hole_texture(); d.size = Vector3(.16, .3, .16); d.upper_fade = 1.0; d.lower_fade = 1.0; d.cull_mask = 1
	var up := nrm.normalized(); var side := up.cross(Vector3.UP if absf(up.y) < .95 else Vector3.RIGHT).normalized(); var fwd := side.cross(up).normalized()
	var b := Basis(side, up, fwd).rotated(up, randf() * TAU)
	scene_root(ctx).add_child(d); d.global_transform = Transform3D(b, pos)
	_decals.append(d)
	if _decals.size() > 90:
		var old: Decal = _decals.pop_front()
		if is_instance_valid(old): old.queue_free()

## kind: "ground", "concrete", "metal", "body" (clothing dust only, no wound effects), "plain"
static func impact(ctx: Node, pos: Vector3, nrm: Vector3, kind: String) -> void:
	match kind:
		"ground":
			_puff(ctx, pos, nrm, Color(.62, .5, .38), 9, .55, .8, 2.6); _hole(ctx, pos, nrm)
		"concrete":
			_puff(ctx, pos, nrm, Color(.74, .73, .7), 8, .4, .6, 2.2); _sparks(ctx, pos, nrm, 5); _hole(ctx, pos, nrm); sound(ctx, "hit_impact", pos, -6.0, randf_range(.9, 1.15), 200.0)
		"metal":
			_sparks(ctx, pos, nrm, 14); _puff(ctx, pos, nrm, Color(.5, .5, .5), 3, .25, .4, 1.4); _hole(ctx, pos, nrm); sound(ctx, "ricochet", pos, -3.0, randf_range(.9, 1.2), 250.0)
		"dust":
			_puff(ctx, pos, nrm, Color(.5, .45, .4), 5, .3, .5, 1.6)
		"body":
			_puff(ctx, pos, nrm, Color(.5, .45, .4), 6, .3, .5, 1.8); sound(ctx, "hit_body", pos, -2.0, randf_range(.9, 1.1), 150.0)
		_:
			_puff(ctx, pos, nrm, Color(.65, .62, .58), 6, .4, .6, 2.0); _hole(ctx, pos, nrm)

# ---------------------------------------------------------------- falling
## Tips `avatar` over, pivoting at its feet, so its top moves along `dir` (the way the shot was going), then it lies there.
static func fall(ctx: Node, avatar: Node3D, dir: Vector3, dur := .75) -> void:
	var d := Vector3(dir.x, 0, dir.z)
	if d.length() < .01: d = Vector3(0, 0, 1)
	d = d.normalized(); var axis := Vector3.UP.cross(d).normalized(); var base := avatar.transform.basis
	var tw := avatar.create_tween(); tw.set_trans(Tween.TRANS_QUAD); tw.set_ease(Tween.EASE_IN)
	tw.tween_method(func(t: float) -> void: avatar.transform.basis = Basis(axis, deg_to_rad(88.0) * t) * base, 0.0, 1.0, dur)
	tw.tween_callback(func() -> void: sound(ctx, ["fall_a", "fall_b", "fall_c"][randi() % 3], avatar.global_position, -2.0, randf_range(.92, 1.05), 200.0))
