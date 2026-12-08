class_name WeaponFollow
extends SkeletonModifier3D
## Moves `target` with a bone *inside* the skeleton's update (before the arm IK that reads the weapon's grips runs), so the weapon and the hands never disagree by a frame.
## target.transform (skeleton space) = current bone pose * rest pose^-1, i.e. identity in the rest pose: children placed in rest-pose coordinates follow the bone.
## `neutral` (0..1) takes the bone's rotation out again, keeping the position: when the weapon is shouldered it must point where the body points, not where the animated chest happens to be twisted.
var bone := -1
var target: Node3D
var rest_inv := Transform3D()
var neutral := 0.0

func _process_modification() -> void:
	var sk := get_skeleton()
	if sk == null or target == null or bone < 0: return
	var pose := sk.get_bone_global_pose(bone)
	if neutral <= 0.001:
		target.transform = pose * rest_inv; return
	var d := pose * rest_inv
	var b := Basis(d.basis.get_rotation_quaternion().slerp(Quaternion.IDENTITY, clampf(neutral, 0.0, 1.0)))
	target.transform = Transform3D(b, pose.origin - b * rest_inv.affine_inverse().origin)
