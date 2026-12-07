class_name Hero
extends CharacterBody3D
## The playable hero, seen over the shoulder: a Rocketbox avatar in helmet, plate carrier, pack and radio with a weapon in both hands (see gear.gd).
## WASD move, Shift run, Space jump, mouse look, left click fire, right click aim, R reload, 1-4 weapons (or the wheel), Tab switches between the man and the woman, Esc frees the mouse.
## Bullets are cast from the camera through the crosshair inside a cone (the weapon's spread); tracers are drawn from the muzzle to wherever the bullet landed.
const WALK := 2.3
const RUN := 5.0
const AIM_WALK := 1.5
const JUMP := 5.0
const GRAV := 18.0
const SENS := .0022
var yaw := 0.0
var pitch := 0.0
var rig: Node3D
var cam: Camera3D
var avatar: Node3D
var body_yaw := 0.0
var anim: AnimationPlayer
var cur_anim := ""
var people: Node                     # a People node (people.gd): makes the avatars and loads the animations
var female := false
var arm := {}
var flash: Fx.Flash
var weapon_i := 0
var ammo := {}                       # weapon -> [rounds in the magazine, rounds carried]
var ads := false
var ads_t := 0.0
var aim_t := 0.0
var kick := 0.0
var recoil_pending := 0.0
var bloom := 0.0
var fire_cd := 0.0
var fire_prev := false
var firing_t := 99.0                 # seconds since the last shot
var shot_n := 0
var reload_left := 0.0
var reload_total := 1.0
var switch_left := 0.0
var switch_to := -1
var hp := 100.0
var dead := false
var down_t := 0.0
var since_hurt := 99.0
var frozen := 20                     # physics frames to wait until the ground colliders exist
var start_pos := Vector3.ZERO
var hud: Hud
var sim := Vector2.ZERO              # scripted input for tests: x = strafe, y = forward
var sim_on := false
var sim_aim := false
var sim_fire := false
var sim_run := false
var dropped: Node3D                  # the weapon lying on the ground after the hero went down

func _ready() -> void:
	add_to_group("hero"); collision_layer = 4; collision_mask = 1
	var cs := CollisionShape3D.new(); var cap := CapsuleShape3D.new(); cap.radius = .32; cap.height = 1.75; cs.shape = cap; cs.position.y = .875; add_child(cs)
	rig = Node3D.new(); rig.position = Vector3(0, 1.55, 0); add_child(rig)
	cam = Camera3D.new(); cam.fov = 68; cam.far = 3000.0; cam.near = .08; cam.position = Vector3(.55, .12, 2.7); rig.add_child(cam); cam.current = true; cam.attributes = CameraAttributesPractical.new()
	floor_snap_length = .5; floor_max_angle = deg_to_rad(50.0); floor_stop_on_slope = true
	for n in Weapons.ORDER:
		var w: Dictionary = Weapons.DB[n]; ammo[n] = [int(w.mag), int(w.reserve)]
	if people == null: people = (load("res://scripts/people.gd") as GDScript).new(); add_child(people)
	build_avatar(female)
	var layer := CanvasLayer.new(); layer.layer = 5; add_child(layer); hud = Hud.new(); layer.add_child(hud)
	var names: Array = []
	for n in Weapons.ORDER: names.append(String((Weapons.DB[n] as Dictionary).name).split(" ")[0])
	hud.weapons = names
	if not sim_on: Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func look_toward(p: Vector3) -> void:
	var d := p - global_position; yaw = atan2(-d.x, -d.z); pitch = 0.0; body_yaw = yaw + PI

## The man or the woman, dressed for the field, holding the weapon in hand now.
func build_avatar(fem: bool) -> void:
	female = fem
	if avatar != null: avatar.name = "old_avatar"; avatar.queue_free()
	var dirs: Array = people.avatar_dirs(); var nm := ""
	for want in (["Female_Adult_01", "Female_Adult_02"] if fem else ["Male_Adult_01", "Male_Adult_02"]):
		if dirs.has(want): nm = want; break
	if nm == "":
		for dn in dirs:
			if String(dn).begins_with("Female" if fem else "Male"): nm = dn; break
	if nm == "": push_warning("hero: no avatar found"); return
	var tn: Array = people.tones_for(nm); var tone := -1
	if not tn.is_empty(): tone = int(tn[mini(2, tn.size() - 1)])
	avatar = people.make_avatar(nm, tone, "olive" if people.has_uniform(nm) else ""); add_child(avatar); avatar.rotation.y = body_yaw
	var ap := avatar.find_children("*", "AnimationPlayer", true, false)
	if ap.is_empty(): return
	anim = ap[0]; var lib := AnimationLibrary.new(); var pre := "f_" if fem else "m_"
	for pair in [["walk", pre + "walk_neutral_01.max.fbx"], ["run", pre + "run_neutral_01.max.fbx"], ["idle", Soldier.IDLE_FILE]]:
		var a: Animation = people.get_anim(pair[1])
		if a != null: lib.add_animation(pair[0], a)
	anim.add_animation_library("people", lib); cur_anim = ""
	arm = Gear.dress(avatar, {"head": "helmet", "vest": Color(1, 1, 1), "pack": true, "radio": true, "weapon": Weapons.ORDER[weapon_i]})
	flash = Fx.make_flash(arm.muzzle) if arm.has("muzzle") and arm.muzzle != null else null

func _equip_model() -> void:
	var sk := Gear.skeleton_of(avatar)
	Gear.disarm(sk, arm)
	arm = Gear.arm(sk, Weapons.ORDER[weapon_i])
	flash = Fx.make_flash(arm.muzzle) if arm.has("muzzle") and arm.muzzle != null else null

func play(name: String, speed := 1.0) -> void:
	if anim == null: return
	var key := "people/" + name
	if not anim.has_animation(key): return
	if cur_anim != key: anim.play(key, .2); cur_anim = key
	anim.speed_scale = speed

# ---------------------------------------------------------------- input
func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		var s := SENS * (.6 if ads else 1.0)
		yaw -= e.relative.x * s; pitch = clampf(pitch - e.relative.y * s, -1.2, 1.3)
	elif e is InputEventKey and e.pressed and not e.echo:
		match e.keycode:
			KEY_ESCAPE: Input.mouse_mode = Input.MOUSE_MODE_VISIBLE if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED else Input.MOUSE_MODE_CAPTURED
			KEY_R: start_reload()
			KEY_1: select(0)
			KEY_2: select(1)
			KEY_3: select(2)
			KEY_4: select(3)
			KEY_TAB: if not dead: build_avatar(not female)
	elif e is InputEventMouseButton and e.pressed:
		if Input.mouse_mode != Input.MOUSE_MODE_CAPTURED: Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		elif e.button_index == MOUSE_BUTTON_WHEEL_UP: select((weapon_i + Weapons.ORDER.size() - 1) % Weapons.ORDER.size())
		elif e.button_index == MOUSE_BUTTON_WHEEL_DOWN: select((weapon_i + 1) % Weapons.ORDER.size())

func _captured() -> bool:
	return sim_on or Input.mouse_mode == Input.MOUSE_MODE_CAPTURED

# ---------------------------------------------------------------- weapons
func wname() -> String:
	return Weapons.ORDER[weapon_i]

func select(i: int) -> void:
	if i == weapon_i or i < 0 or i >= Weapons.ORDER.size() or switch_left > 0.0 or dead: return
	reload_left = 0.0; switch_to = i; switch_left = .5

func start_reload() -> void:
	var w: Dictionary = Weapons.DB[wname()]; var a: Array = ammo[wname()]
	if dead or reload_left > 0.0 or switch_left > 0.0 or a[0] >= int(w.mag) or a[1] <= 0: return
	reload_left = float(w.reload); reload_total = reload_left
	Fx.sound(self, String(w.reload_snd), global_position + Vector3(0, 1.2, 0), -2.0)

func _finish_reload() -> void:
	var w: Dictionary = Weapons.DB[wname()]; var a: Array = ammo[wname()]
	var take := mini(int(w.mag) - int(a[0]), int(a[1])); a[0] = int(a[0]) + take; a[1] = int(a[1]) - take

func spread_deg(w: Dictionary) -> float:
	var s: float = float(w.aim) if ads else float(w.hip)
	s += bloom + Vector2(velocity.x, velocity.z).length() * .16
	if not is_on_floor(): s += 2.0
	return s

func fire() -> void:
	var wn := wname(); var w: Dictionary = Weapons.DB[wn]; var a: Array = ammo[wn]
	a[0] = int(a[0]) - 1; fire_cd = 60.0 / float(w.rpm); shot_n += 1; firing_t = 0.0
	var fwd := -cam.global_transform.basis.z; var cx := cam.global_transform.basis.x; var cy := cam.global_transform.basis.y
	var start := cam.global_position + fwd * cam.position.length()          # nothing behind the hero can stop the bullet
	var sp := spread_deg(w); var space := get_world_3d().direct_space_state
	var muzzle: Node3D = arm.muzzle if arm.has("muzzle") else null
	var from_m := muzzle.global_position if muzzle != null else start
	var rng := float(w.range)
	for i in int(w.pellets):
		var ang := randf() * TAU; var rad := tan(deg_to_rad(sp)) * sqrt(randf())
		var dir := (fwd + (cx * cos(ang) + cy * sin(ang)) * rad).normalized()
		var q := PhysicsRayQueryParameters3D.create(start, start + dir * rng); q.exclude = [get_rid()]; q.collision_mask = 3
		var r := space.intersect_ray(q); var end := start + dir * rng
		if not r.is_empty():
			end = r.position; var col: Object = r.collider
			var fall := 1.0 - .6 * clampf(start.distance_to(end) / rng, 0.0, 1.0)
			if col is Hitbox:
				var hb := col as Hitbox
				if hb.cb.is_valid(): hb.cb.call(float(w.dmg) * fall, dir, r.position, hb.head)
				hud.hit_t = .25; hud.hit_head = hb.head
			else: Fx.impact(self, r.position, r.normal, Combat.surface(col, r.normal))
		if i == 0 and int(w.tracer) > 0 and shot_n % int(w.tracer) == 0: Fx.tracer(self, from_m, end)
	if flash != null: flash.show_flash(1.6 if wn == "shotgun" else 1.0)
	Fx.sound(self, String(w.shot), from_m, 3.0, randf_range(.97, 1.03))
	get_tree().call_group("soldiers", "hear", global_position, float(w.loud))
	kick = 1.0; bloom = minf(bloom + float(w.bloom), 3.5)
	var up := deg_to_rad(float(w.kick)) * randf_range(.8, 1.2); pitch = clampf(pitch + up, -1.2, 1.3); recoil_pending += up
	yaw += deg_to_rad(randf_range(-.3, .3)) * float(w.kick)

func hurt(dmg: float, from: Vector3) -> void:
	if dead: return
	hp -= dmg; since_hurt = 0.0
	if hud != null: hud.vignette.modulate.a = clampf(.5 + dmg / 25.0, 0.0, 1.0)
	if hp <= 0.0: _go_down(global_position - from)

func _go_down(dir: Vector3) -> void:
	dead = true; hp = 0.0; down_t = 4.5; reload_left = 0.0; switch_left = 0.0
	if anim != null: anim.pause()
	if arm.has("ik") and arm.ik != null: (arm.ik as Node).set("active", false)
	if flash != null: flash.visible = false
	dropped = Gear.drop(self, arm); Fx.fall(self, avatar, dir)
	if hud != null: hud.message = "YOU WERE HIT"; hud.message_t = 4.0

func _respawn() -> void:
	dead = false; hp = 100.0; since_hurt = 99.0; global_position = start_pos; velocity = Vector3.ZERO; reload_left = 0.0
	for n in Weapons.ORDER:
		var w: Dictionary = Weapons.DB[n]; ammo[n] = [int(w.mag), int(w.reserve)]
	if dropped != null and is_instance_valid(dropped): dropped.queue_free()
	dropped = null
	build_avatar(female); if hud != null: hud.message_t = 0.0

# ---------------------------------------------------------------- per frame
func _physics_process(d: float) -> void:
	if frozen > 0: frozen -= 1; return
	since_hurt += d; firing_t += d; fire_cd -= d
	if dead:
		down_t -= d; velocity.x = 0.0; velocity.z = 0.0; velocity.y -= GRAV * d; move_and_slide()
		if down_t <= 0.0: _respawn()
		return
	if since_hurt > 6.0: hp = minf(hp + 7.0 * d, 100.0)
	var cap := _captured()
	ads = cap and (Input.is_mouse_button_pressed(MOUSE_BUTTON_RIGHT) or sim_aim)
	var i := sim if sim_on else Vector2(float(Input.is_physical_key_pressed(KEY_D)) - float(Input.is_physical_key_pressed(KEY_A)), float(Input.is_physical_key_pressed(KEY_W)) - float(Input.is_physical_key_pressed(KEY_S)))
	if not cap: i = Vector2.ZERO
	var running := (Input.is_physical_key_pressed(KEY_SHIFT) or sim_run) and not ads and i.y > -.5
	var sp := AIM_WALK if ads else (RUN if running else WALK)
	if reload_left > 0.0: sp *= .85
	var dir := Vector3.ZERO
	if i.length() > .01: dir = (Basis(Vector3.UP, yaw) * Vector3(i.x, 0, -i.y)).normalized()
	velocity.x = move_toward(velocity.x, dir.x * sp, 30.0 * d); velocity.z = move_toward(velocity.z, dir.z * sp, 30.0 * d)
	if is_on_floor():
		if cap and Input.is_physical_key_pressed(KEY_SPACE) and not sim_on: velocity.y = JUMP
		else: velocity.y = -1.0
	else: velocity.y -= GRAV * d
	move_and_slide()
	# the body turns to where the camera looks while aiming or just after firing, and to the way it runs otherwise
	var tgt := body_yaw
	if ads or firing_t < 1.4 or sim_aim: tgt = yaw + PI
	elif dir.length() > .1: tgt = atan2(dir.x, dir.z)
	body_yaw = lerp_angle(body_yaw, tgt, 1.0 - exp(-12.0 * d))
	if avatar != null: avatar.rotation.y = body_yaw
	var hs := Vector2(velocity.x, velocity.z).length()
	if hs > .4:
		var back := Vector3(velocity.x, 0, velocity.z).normalized().dot(Vector3(sin(body_yaw), 0, cos(body_yaw))) < -.3
		var sgn := -1.0 if back else 1.0
		if running and hs > 3.0: play("run", sgn * hs / 3.3)
		else: play("walk", sgn * hs / 1.3)
	else: play("idle", 1.0)
	# weapon: switch, reload, fire
	var w: Dictionary = Weapons.DB[wname()]
	var want := cap and (Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT) or sim_fire)
	var edge := want and not fire_prev; fire_prev = want
	if switch_left > 0.0:
		switch_left -= d
		if switch_to >= 0 and switch_left < .25: weapon_i = switch_to; switch_to = -1; _equip_model()
		if switch_left <= 0.0: switch_left = 0.0
	elif reload_left > 0.0:
		reload_left -= d
		if reload_left <= 0.0: reload_left = 0.0; _finish_reload()
	elif want and fire_cd <= 0.0 and (bool(w.auto) or edge):
		var a: Array = ammo[wname()]
		if int(a[0]) > 0: fire()
		else:
			if edge: Fx.sound(self, "dry", global_position + Vector3(0, 1.3, 0), 0.0)
			fire_cd = .25; start_reload()

func _process(d: float) -> void:
	if avatar == null or rig == null: return
	var w: Dictionary = Weapons.DB[wname()]
	kick = move_toward(kick, 0.0, d * 9.0)
	if firing_t > .12: bloom = move_toward(bloom, 0.0, d * 2.4)
	if firing_t > .22 and recoil_pending > 0.0:                      # the muzzle settles back part of the way
		var take := minf(recoil_pending, d * .3); pitch -= take * .55; recoil_pending -= take
	aim_t = move_toward(aim_t, 1.0 if (ads or firing_t < 1.0 or sim_aim) else 0.0, d * 5.5)
	ads_t = move_toward(ads_t, 1.0 if ads else 0.0, d * 7.0)
	var dip := 0.0
	if reload_left > 0.0: dip = clampf(sin((1.0 - reload_left / reload_total) * PI) * 1.5, 0.0, 1.0)
	elif switch_left > 0.0: dip = clampf(sin((1.0 - switch_left / .5) * PI) * 1.5, 0.0, 1.0)
	Gear.pose(arm, aim_t, clampf(pitch, -.9, .9), kick, dip)
	# camera over the right shoulder; it pulls in when something is in the way
	rig.rotation = Vector3(pitch, yaw, 0)
	var off := Vector3(lerpf(.55, .4, ads_t), lerpf(.12, .05, ads_t), lerpf(2.7, 1.5, ads_t))
	cam.fov = lerpf(68.0, 54.0, ads_t)
	var from := rig.global_position; var to := rig.to_global(off)
	var q := PhysicsRayQueryParameters3D.create(from, to); q.exclude = [get_rid()]; q.collision_mask = 1
	var r := get_world_3d().direct_space_state.intersect_ray(q)
	cam.global_position = to if r.is_empty() else (r.position as Vector3) + (from - to).normalized() * .2
	if hud != null:
		var a: Array = ammo[wname()]
		hud.spread_px = spread_deg(w) * get_viewport().get_visible_rect().size.y / cam.fov
		hud.hp = hp; hud.ammo_mag = int(a[0]); hud.ammo_reserve = int(a[1]); hud.weapon_name = String(w.name); hud.selected = weapon_i
		hud.reload_frac = (1.0 - reload_left / reload_total) if reload_left > 0.0 else -1.0
		hud.vignette.modulate.a = move_toward(hud.vignette.modulate.a, clampf((1.0 - hp / 100.0) * .55, 0.0, .6) if not dead else .85, d * .8)
