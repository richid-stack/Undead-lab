class_name Combat
extends RefCounted
## Small shared helpers for shooting.

## What kind of surface a bullet hit, for the impact effect and sound.
static func surface(c: Object, n: Vector3) -> String:
	if c is Hitbox: return "body"
	if c is Node and (c as Node).name == "car_colliders": return "metal"
	return "ground" if n.y > .7 else "concrete"
