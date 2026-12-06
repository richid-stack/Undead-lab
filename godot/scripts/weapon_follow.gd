class_name WeaponFollow
extends SkeletonModifier3D
## Moves `target` with a bone *inside* the skeleton's update (before the arm IK that reads the weapon's grips runs), so the weapon and the hands never disagree by a frame.
## target.transform (skeleton space) = current bone pose * rest pose^-1, i.e. identity in the rest pose: children placed in rest-pose coordinates follow the bone.
var bone := -1
var target: Node3D
var rest_inv := Transform3D()

func _process_modification() -> void:
	var sk := get_skeleton()
	if sk == null or target == null or bone < 0: return
	target.transform = sk.get_bone_global_pose(bone) * rest_inv
