extends CharacterBody3D
## First-person walker: WASD to move, Shift to run, Space to jump, mouse to look, Esc to free the mouse. Capsule body, so it walks on the ground and is stopped by buildings.
const WALK := 3.6
const RUN := 7.0
const JUMP := 5.2
const GRAV := 18.0
var yaw := 0.0
var pitch := 0.0
var cam: Camera3D
var frozen := 20          # physics frames to wait until the ground colliders exist
var sim := Vector2.ZERO   # scripted input for tests: x = strafe, y = forward
var sim_on := false

func _ready() -> void:
	var cs := CollisionShape3D.new(); var cap := CapsuleShape3D.new(); cap.radius = .32; cap.height = 1.75; cs.shape = cap; cs.position.y = .875; add_child(cs)
	cam = Camera3D.new(); cam.position.y = 1.62; cam.fov = 70; cam.far = 3000.0; cam.current = true; add_child(cam)
	cam.attributes = CameraAttributesPractical.new()
	floor_snap_length = .5; floor_max_angle = deg_to_rad(50.0); floor_stop_on_slope = true
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func look_toward(p: Vector3) -> void:
	var d := p - global_position; yaw = atan2(-d.x, -d.z); pitch = 0.0; rotation.y = yaw; cam.rotation.x = pitch

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		yaw -= e.relative.x * .0022; pitch = clampf(pitch - e.relative.y * .0022, -1.45, 1.45)
		rotation.y = yaw; cam.rotation.x = pitch
	elif e is InputEventKey and e.pressed and e.keycode == KEY_ESCAPE:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED else Input.MOUSE_MODE_CAPTURED
	elif e is InputEventMouseButton and e.pressed: Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func _physics_process(d: float) -> void:
	if frozen > 0: frozen -= 1; return
	var i := sim if sim_on else Vector2(float(Input.is_physical_key_pressed(KEY_D)) - float(Input.is_physical_key_pressed(KEY_A)), float(Input.is_physical_key_pressed(KEY_W)) - float(Input.is_physical_key_pressed(KEY_S)))
	var sp := RUN if Input.is_physical_key_pressed(KEY_SHIFT) else WALK
	var dir := (transform.basis * Vector3(i.x, 0, -i.y)).normalized() * sp
	velocity.x = move_toward(velocity.x, dir.x, 40.0 * d); velocity.z = move_toward(velocity.z, dir.z, 40.0 * d)
	if is_on_floor():
		if Input.is_physical_key_pressed(KEY_SPACE): velocity.y = JUMP
		else: velocity.y = -1.0
	else: velocity.y -= GRAV * d
	move_and_slide()
