class_name Hitbox
extends StaticBody3D
## What a bullet can hit on a person: a body capsule and a head sphere that follow the character. Layer 2 only, so people and cars are not blocked by them.
## cb is called as cb.call(damage, direction, position, is_head) when a bullet lands.
var cb := Callable()
var head := false

static func attach(parent: Node3D, cb_: Callable, height := 1.75) -> Array:
	var made: Array = []
	for part in 2:
		var h := Hitbox.new(); h.cb = cb_; h.head = (part == 1); h.collision_layer = 2; h.collision_mask = 0; h.name = "hit_head" if part == 1 else "hit_body"
		var cs := CollisionShape3D.new()
		if part == 1:
			var sp := SphereShape3D.new(); sp.radius = .15; cs.shape = sp; cs.position = Vector3(0, height - .13, 0)
		else:
			var cap := CapsuleShape3D.new(); cap.radius = .27; cap.height = height - .36; cs.shape = cap; cs.position = Vector3(0, (height - .36) * .5 + .04, 0)
		h.add_child(cs); parent.add_child(h); made.append(h)
	return made

func disable() -> void:
	collision_layer = 0
