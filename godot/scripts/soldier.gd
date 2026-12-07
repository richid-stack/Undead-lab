class_name Soldier
extends Node3D
## An armed man (a "Halcyon handler", see docs/COMBAT.md). He patrols the roads with his rifle low; when he sees the hero close by, or hears a shot, he stops, shoulders the weapon,
## turns to where the trouble is and fires bursts (so do the rest of his squad). He can be shot: three or four rifle hits, one in the head. Then he falls where the bullet pushed him.
## The Soldier node is the thing that moves along the path (People moves it); the Rocketbox avatar is its child and faces +Z like the node.
const IDLE_FILE := "f_idle_waiting_02.max.fbx"
const ENEMY_DAMAGE := 0.25        # a hit from a soldier does this fraction of the weapon's damage, so a firefight can be survived
signal died(who: Soldier)
var avatar: Node3D
var anim: AnimationPlayer
var arm := {}
var wname := "ak12"
var walker := {}                  # the People.walkers entry that walks the patrol (empty for a soldier who just stands)
var squad: Array = []
var hostile := true
var hp := 100.0
var state := "patrol"             # patrol, alert, dead
var hero                          # the Hero (untyped: Hero is only known by its group, "hero")
var hitboxes: Array = []
var flash: Fx.Flash
var aim_t := 0.0
var kick := 0.0
var react := 0.0                  # reaction time before the first shot
var lost := 0.0                   # seconds since he last saw the hero
var last_known := Vector3.ZERO
var pitch_to := 0.0
var burst_left := 0
var burst_gap := 1.0
var shot_cd := 0.0
var shots_n := 0
var see_t := 0.0
var seen := false
var cur := ""

static func create(people: Node, parent: Node3D, av_name: String, tone: int, kit: Dictionary, walker_ := {}) -> Soldier:
	var s := Soldier.new(); parent.add_child(s)
	var av: Node3D = people.make_avatar(av_name, tone, String(kit.get("uniform", ""))); s.add_child(av)
	var ap := av.find_children("*", "AnimationPlayer", true, false)
	var walk: Animation = people.get_anim("m_walk_neutral_01.max.fbx")
	if ap.is_empty() or walk == null: s.queue_free(); return null
	s.avatar = av; s.anim = ap[0]
	var lib := AnimationLibrary.new(); lib.add_animation("walk", walk)
	var idle: Animation = people.get_anim(IDLE_FILE)
	if idle != null: lib.add_animation("idle", idle)
	s.anim.add_animation_library("people", lib)
	s.arm = Gear.dress(av, kit); s.wname = String(kit.get("weapon", "ak12"))
	if not s.arm.is_empty() and s.arm.muzzle != null: s.flash = Fx.make_flash(s.arm.muzzle)
	s.hitboxes = Hitbox.attach(s, s.take_hit)
	s.walker = walker_; s.add_to_group("soldiers"); s.play("walk")
	return s

func play(name: String, speed := 1.0) -> void:
	var key := "people/" + name
	if not anim.has_animation(key): key = "people/walk"; speed = 0.0
	if cur != key: anim.play(key, .25); cur = key
	anim.speed_scale = speed

func _hold(b: bool) -> void:
	if not walker.is_empty(): walker["hold"] = b

func _process(dt: float) -> void:
	if state == "dead": return
	if hero == null or not is_instance_valid(hero): hero = get_tree().get_first_node_in_group("hero")
	if state == "patrol":
		aim_t = move_toward(aim_t, 0.0, dt * 3.0)
		if hostile and hero != null: _watch(dt)
	else: _alert(dt)
	kick = move_toward(kick, 0.0, dt * 9.0)
	Gear.pose(arm, aim_t, pitch_to * aim_t, kick, 0.0)

func _sees(pos: Vector3) -> bool:
	var q := PhysicsRayQueryParameters3D.create(global_position + Vector3(0, 1.6, 0), pos); q.collision_mask = 1
	return get_world_3d().direct_space_state.intersect_ray(q).is_empty()

func _hero_alive() -> bool:
	return hero != null and is_instance_valid(hero) and not bool(hero.get("dead"))

func _watch(dt: float) -> void:
	see_t -= dt
	if see_t > 0.0 or not _hero_alive(): return
	see_t = .25
	var to: Vector3 = hero.global_position - global_position; to.y = 0
	if to.length() < 26.0 and global_transform.basis.z.angle_to(to) < deg_to_rad(75.0) and _sees(hero.global_position + Vector3(0, 1.3, 0)):
		_alarm(hero.global_position)

## a shot was fired at `pos`, and it was this loud (metres)
func hear(pos: Vector3, loud: float) -> void:
	if not hostile or state == "dead": return
	if global_position.distance_to(pos) > loud: return
	if state == "patrol": _alarm(pos)
	else: last_known = pos if not seen else last_known

func _alarm(pos: Vector3) -> void:
	if state != "patrol": return
	state = "alert"; last_known = pos; lost = 0.0; react = randf_range(.35, .9); burst_gap = .5; _hold(true); play("idle", 1.0)
	for m in squad:
		if m != self and is_instance_valid(m) and m.state == "patrol": (m as Soldier)._alarm(pos)

func _stand_down() -> void:
	state = "patrol"; _hold(false); play("walk", clampf(float(walker.get("speed", 1.3)) / 1.3, .5, 1.5))

func _alert(dt: float) -> void:
	aim_t = move_toward(aim_t, 1.0, dt * 2.8)
	see_t -= dt
	if see_t <= 0.0:
		see_t = .15; seen = _hero_alive() and global_position.distance_to(hero.global_position) < 90.0 and _sees(hero.global_position + Vector3(0, 1.3, 0))
	if seen: last_known = hero.global_position; lost = 0.0
	else: lost += dt
	var to := last_known - global_position; to.y = 0
	if to.length() > .2: rotation.y = lerp_angle(rotation.y, atan2(to.x, to.z), 1.0 - exp(-6.0 * dt))
	if arm.has("muzzle") and arm.muzzle != null:
		var m: Node3D = arm.muzzle; var tp := last_known + Vector3(0, 1.2, 0); var hd := Vector2(tp.x - m.global_position.x, tp.z - m.global_position.z).length()
		pitch_to = clampf(atan2(tp.y - m.global_position.y, maxf(hd, 1.0)), -.6, .6)
	react -= dt
	if seen and react <= 0.0 and aim_t > .85: _shoot(dt)
	if lost > 7.0: _stand_down()

func _shoot(dt: float) -> void:
	var w: Dictionary = Weapons.DB.get(wname, Weapons.DB["ak12"])
	shot_cd -= dt
	if burst_left <= 0:
		burst_gap -= dt
		if burst_gap <= 0.0: burst_left = randi_range(2, 5) if bool(w.auto) else 1; burst_gap = randf_range(1.3, 2.7)
	if burst_left > 0 and shot_cd <= 0.0:
		_fire_one(w); burst_left -= 1; shot_cd = 60.0 / float(w.rpm) * randf_range(1.0, 1.35)

func _fire_one(w: Dictionary) -> void:
	if not arm.has("muzzle") or arm.muzzle == null: return
	var from: Vector3 = (arm.muzzle as Node3D).global_position; var tp: Vector3 = hero.global_position + Vector3(0, 1.25, 0); var dist := from.distance_to(tp)
	var hv = hero.get("velocity"); var moving := 0.0
	if hv is Vector3: moving = clampf(Vector2(hv.x, hv.z).length() / 5.0, 0.0, 1.0)
	var p_hit := clampf(.5 - dist / 100.0, .06, .42) * (1.0 - .45 * moving)
	var end := tp
	if randf() < p_hit:
		var dmg: float = float(w.dmg) * ENEMY_DAMAGE * (float(randi_range(2, 5)) if int(w.pellets) > 1 and dist < 25.0 else 1.0)
		hero.hurt(dmg, from)
		Fx.impact(self, tp, (from - tp).normalized(), "body")
	else:
		var off := Vector3(randf_range(-1, 1), randf_range(-.7, .6), randf_range(-1, 1)) * clampf(dist * .03 + .5, .6, 3.0)
		var d := (tp + off - from).normalized()
		var q := PhysicsRayQueryParameters3D.create(from, from + d * (dist + 30.0)); q.collision_mask = 1
		var r := get_world_3d().direct_space_state.intersect_ray(q)
		if not r.is_empty():
			end = r.position; Fx.impact(self, r.position, r.normal, Combat.surface(r.collider, r.normal))
		else: end = from + d * (dist + 30.0)
	shots_n += 1
	if int(w.tracer) > 0 and shots_n % int(w.tracer) == 0: Fx.tracer(self, from, end)
	if flash != null: flash.show_flash(1.0)
	Fx.sound(self, String(w.shot), from, 0.0, randf_range(.94, 1.06))
	kick = 1.0

## a bullet landed on one of this man's hit boxes
func take_hit(dmg: float, dir: Vector3, pos: Vector3, head: bool) -> void:
	if state == "dead": return
	hp -= dmg * (2.5 if head else 1.0)
	Fx.impact(self, pos, -dir, "body")
	if hp <= 0.0: _die(dir); return
	if state == "patrol" and hostile and hero != null: _alarm(hero.global_position)
	elif state == "patrol": _alarm(global_position - dir * 20.0)
	var tw := avatar.create_tween(); tw.tween_property(avatar, "rotation:x", -.14, .07); tw.tween_property(avatar, "rotation:x", 0.0, .25)

func _die(dir: Vector3) -> void:
	state = "dead"; hp = 0.0; _hold(true); remove_from_group("soldiers")
	anim.pause()
	if arm.has("ik") and arm.ik != null: (arm.ik as Node).set("active", false)
	for h in hitboxes: (h as Hitbox).disable()
	if flash != null: flash.visible = false
	Gear.drop(self, arm); Fx.fall(self, avatar, dir)
	died.emit(self)
