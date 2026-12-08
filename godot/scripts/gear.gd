class_name Gear
extends RefCounted
## Dresses a Rocketbox avatar for the field: helmet or balaclava, plate carrier, backpack, radio, and a weapon held with both hands (arm IK to the grips of the weapon).
## The gear models (godot/gear/*.glb, made by tools/blender/prep_gear.py) face -Z like every Godot model, the avatars face +Z, so each piece is turned half a circle.
## Pieces are placed in the avatar's rest pose (skeleton space, metres) and glued to a bone with a BoneAttachment3D, so they follow the animation.
const DIR := "res://gear/"
const TURN := Basis(Vector3.UP, PI)

# helmet / balaclava / vest / pack / radio:  bone, offset from that bone's rest position (measured on Male_Adult_01), extra pitch (degrees)
# Avatars differ in size, so offsets and the gear itself are scaled by shoulder width (Male_Adult_01: 0.42 m between the shoulder joints).
const SLOTS := {
	"helmet":    ["Bip01 Head", Vector3(0, 0.050, 0.014), 0.0],
	"balaclava": ["Bip01 Head", Vector3(0, -0.027, 0.012), 0.0],
	"vest":      ["Bip01 Spine2", Vector3(0, -0.036, 0.012), 0.0],
	"pack":      ["Bip01 Spine2", Vector3(0, -0.021, -0.215), 0.0],
	"radio":     ["Bip01 Spine2", Vector3(0.155, 0.009, 0.155), 0.0],
}
# how each kind of weapon is carried: grip hand position (skeleton space), pitch down (degrees), turn to the left (degrees), two hands?
# (offsets are from the Spine2 joint's rest position)
const CARRY := {
	"rifle":   [Vector3(-0.12, -0.17, 0.24), 26.0, 2.0, true],
	"smg":     [Vector3(-0.12, -0.17, 0.24), 24.0, 2.0, true],
	"shotgun": [Vector3(-0.12, -0.17, 0.24), 28.0, 2.0, true],
	"pistol":  [Vector3(-0.20, -0.27, 0.30), 8.0, 0.0, false],
}
# the same grip hand position when the weapon is shouldered to fire (offset from the Spine2 joint's rest position); the weapon then points straight ahead
const AIM := {
	"rifle":   Vector3(-0.10, 0.13, 0.36),
	"smg":     Vector3(-0.10, 0.13, 0.36),
	"shotgun": Vector3(-0.10, 0.13, 0.36),
	"pistol":  Vector3(-0.08, 0.15, 0.55),
}
const SHOULDER := Vector3(-0.17, 0.14, 0.0)      # the right shoulder joint, from Spine2: the weapon pitches up and down about it
# uniforms: four colours that the camouflage blends (a plain uniform repeats one colour), and the scale of the pattern
const UNIFORMS := {
	"woodland": {"c": [Color(.17, .20, .11), Color(.27, .31, .17), Color(.40, .34, .20), Color(.09, .09, .06)], "scale": 9.0},
	"black":    {"c": [Color(.06, .06, .065), Color(.075, .075, .08), Color(.05, .05, .055), Color(.09, .09, .09)], "scale": 3.0},
	"olive":    {"c": [Color(.20, .23, .13), Color(.22, .25, .14), Color(.18, .21, .12), Color(.24, .27, .15)], "scale": 3.0},
	"desert":   {"c": [Color(.50, .42, .29), Color(.44, .36, .24), Color(.56, .47, .33), Color(.38, .31, .20)], "scale": 8.0},
}
const KINDS := {"ak12": "rifle", "ak105": "rifle", "mp5": "smg", "shotgun": "shotgun", "pistol": "pistol", "makarov": "pistol"}

static func fit(sk: Skeleton3D) -> float:
	var l := sk.find_bone("Bip01 L UpperArm"); var r := sk.find_bone("Bip01 R UpperArm")
	if l < 0 or r < 0: return 1.0
	return clampf(absf(sk.get_bone_global_rest(l).origin.x - sk.get_bone_global_rest(r).origin.x) / 0.42, .8, 1.2)

static func skeleton_of(av: Node) -> Skeleton3D:
	var l := av.find_children("*", "Skeleton3D", true, false)
	return l[0] as Skeleton3D if not l.is_empty() else null

static func load_gear(name: String, tint := Color.WHITE) -> Node3D:
	var path := DIR + name + ".glb"
	if not ResourceLoader.exists(path): push_warning("gear: missing " + path); return null
	var n: Node3D = (load(path) as PackedScene).instantiate()
	if tint != Color.WHITE:
		for mi in n.find_children("*", "MeshInstance3D", true, false):
			var m := mi as MeshInstance3D
			for s in m.mesh.get_surface_count():
				var sm: Material = m.get_active_material(s)
				if sm is StandardMaterial3D:
					var d := (sm as StandardMaterial3D).duplicate() as StandardMaterial3D; d.albedo_color = tint; m.set_surface_override_material(s, d)
	return n

## Glue `node` to `bone`: it stands at `at` (skeleton space, rest pose) with `basis`, and moves with the bone from then on.
static func glue(sk: Skeleton3D, bone: String, node: Node3D, at: Vector3, basis := TURN) -> BoneAttachment3D:
	var bi := sk.find_bone(bone)
	if bi < 0: push_warning("gear: no bone " + bone); return null
	var ba := BoneAttachment3D.new(); ba.name = "att_" + node.name; ba.bone_name = bone; sk.add_child(ba)
	node.transform = sk.get_bone_global_rest(bi).affine_inverse() * Transform3D(basis, at)
	ba.add_child(node); return ba

static func wear(sk: Skeleton3D, slot: String, model: String, tint := Color.WHITE) -> Node3D:
	var n := load_gear(model, tint); if n == null: return null
	var s: Array = SLOTS[slot]; n.name = slot; var k := fit(sk); var bi := sk.find_bone(s[0]); if bi < 0: n.free(); return null
	var at: Vector3 = sk.get_bone_global_rest(bi).origin + (s[1] as Vector3) * k
	var ba := glue(sk, s[0], n, at, TURN * Basis(Vector3.RIGHT, deg_to_rad(float(s[2]))))
	if ba != null: n.transform.basis = n.transform.basis.scaled(Vector3.ONE * k)
	return n

## A weapon on the chest in the "low ready" carry; both hands (right on the pistol grip, left under the handguard) follow it by IK, so it works with any animation.
## The weapon hangs on a carrier that WeaponFollow moves with the chest bone inside the skeleton update, ahead of the IK.
static func arm(sk: Skeleton3D, model: String) -> Dictionary:
	var n := load_gear(model); if n == null: return {}
	var kind: String = KINDS.get(model, "rifle"); var c: Array = CARRY[kind]
	n.name = "weapon"
	var b := Basis(Vector3.RIGHT, deg_to_rad(float(c[1]))) * Basis(Vector3.UP, deg_to_rad(float(c[2]))) * TURN
	var k := fit(sk); var bi := sk.find_bone("Bip01 Spine2"); var rest := sk.get_bone_global_rest(bi); var sp := rest.origin
	var carrier := Node3D.new(); carrier.name = "carrier"; sk.add_child(carrier)
	var fol := WeaponFollow.new(); fol.name = "carry_follow"; fol.bone = bi; fol.target = carrier; fol.rest_inv = rest.affine_inverse(); sk.add_child(fol)
	n.transform = Transform3D(b, sp + (c[0] as Vector3) * k); carrier.add_child(n)
	var out := {"node": n, "kind": kind, "muzzle": n.find_child("muzzle", true, false), "grip_l": n.find_child("grip_l", true, false), "grip_r": n.find_child("grip_r", true, false)}
	var two: bool = c[3]
	var ik := TwoBoneIK3D.new(); ik.name = "arms_ik"; sk.add_child(ik); ik.setting_count = 2 if two else 1
	var arms := [["R", out.grip_r, Vector3(-0.42, -0.37, -0.10) * k], ["L", out.grip_l, Vector3(0.40, -0.34, -0.10) * k]]
	for i in ik.setting_count:
		var side: String = arms[i][0]
		ik.set_root_bone_name(i, "Bip01 %s UpperArm" % side); ik.set_middle_bone_name(i, "Bip01 %s Forearm" % side); ik.set_end_bone_name(i, "Bip01 %s Hand" % side)
		ik.set_target_node(i, ik.get_path_to(arms[i][1]))
		var pole := Node3D.new(); pole.name = "pole_" + side; carrier.add_child(pole); pole.transform = Transform3D(Basis(), sp + (arms[i][2] as Vector3))
		ik.set_pole_node(i, ik.get_path_to(pole))
	out["ik"] = ik; out["carrier"] = carrier; out["follow"] = fol
	out["low_basis"] = b; out["low_pos"] = sp + (c[0] as Vector3) * k; out["sp"] = sp; out["k"] = k
	return out

## Takes the weapon away again (to put another one in the hands).
static func disarm(sk: Skeleton3D, arm_: Dictionary) -> void:
	for key in ["ik", "follow", "carrier"]:
		var n = arm_.get(key)
		if n != null and is_instance_valid(n):
			(n as Node).name = "gone_" + key; (n as Node).queue_free()

## Puts the weapon where it belongs this frame. aim 0 = low ready, 1 = shouldered; pitch_up (radians) tilts it with the camera; kick (0..1) is the recoil pushing it back;
## dip (0..1) lowers it for the reload. Hands follow by IK.
static func pose(arm_: Dictionary, aim: float, pitch_up: float, kick: float, dip: float) -> void:
	if arm_.is_empty() or arm_.get("dropped", false): return          # a dropped weapon belongs to the ground now
	var n: Node3D = arm_.node; var k: float = arm_.k; var sp: Vector3 = arm_.sp; var kind: String = arm_.kind
	var q := (arm_.low_basis as Basis).get_rotation_quaternion().slerp(TURN.get_rotation_quaternion(), aim)
	var p: Vector3 = (arm_.low_pos as Vector3).lerp(sp + (AIM[kind] as Vector3) * k, aim)
	var b := Basis(q)
	var pv := sp + SHOULDER * k; var rot := Basis(Vector3.RIGHT, -pitch_up * aim)
	p = pv + rot * (p - pv); b = rot * b
	var fwd := b * Vector3(0, 0, -1)
	p -= fwd * 0.045 * kick; b = Basis(Vector3.RIGHT, deg_to_rad(-3.0) * kick) * b
	p += Vector3(0, -0.16, -0.05) * dip; b = Basis(Vector3.RIGHT, deg_to_rad(38.0) * dip) * b
	n.transform = Transform3D(b, p)
	var fol = arm_.get("follow")
	if fol != null and is_instance_valid(fol): fol.neutral = aim

## kit = {"head": "helmet"|"balaclava"|"", "vest": tint colour or null, "pack": bool, "radio": bool, "weapon": model name or ""}
static func dress(av: Node3D, kit: Dictionary) -> Dictionary:
	var sk := skeleton_of(av); if sk == null: return {}
	var res := {}
	var head: String = kit.get("head", "")
	if head == "helmet": wear(sk, "helmet", "helmet")
	elif head == "balaclava": wear(sk, "balaclava", "balaclava")
	if kit.has("vest"): wear(sk, "vest", "vest_olive", kit["vest"])
	if kit.get("pack", false): wear(sk, "pack", "pack")
	if kit.get("radio", false): wear(sk, "radio", "radio")
	if kit.get("weapon", "") != "": res = arm(sk, kit["weapon"])
	return res

## The weapon falls from the hands (when its owner is hit) and lies on the ground where it lands, flat, pointing the way it was pointing.
static func drop(ctx: Node3D, arm_: Dictionary) -> Node3D:
	var n: Node3D = arm_.get("node")
	if n == null or not is_instance_valid(n) or n.get_parent() == null: return null
	arm_["dropped"] = true
	var gt := n.global_transform
	n.get_parent().remove_child(n); Fx.scene_root(ctx).add_child(n); n.global_transform = gt
	var q := PhysicsRayQueryParameters3D.create(gt.origin + Vector3(0, .5, 0), gt.origin + Vector3(0, -3, 0)); q.collision_mask = 1
	var r := ctx.get_world_3d().direct_space_state.intersect_ray(q)
	var gy: float = (r.position.y + .04) if not r.is_empty() else (ctx.global_position.y + .04)
	var f := -gt.basis.z; f.y = 0.0; f = f.normalized() if f.length() > .01 else Vector3.FORWARD
	var dest := Transform3D(Basis(Vector3.UP, atan2(-f.x, -f.z)), Vector3(gt.origin.x + f.x * .3, gy, gt.origin.z + f.z * .3))
	var tw := n.create_tween(); tw.set_trans(Tween.TRANS_QUAD); tw.set_ease(Tween.EASE_IN); tw.tween_property(n, "global_transform", dest, .5)
	return n
