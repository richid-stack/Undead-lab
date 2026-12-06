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
	out["ik"] = ik; out["carrier"] = carrier
	return out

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
