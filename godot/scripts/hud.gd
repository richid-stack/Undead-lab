class_name Hud
extends Control
## Crosshair (it opens with the weapon's spread), hit marker, health, ammunition, weapon list, reload bar, a red edge when hurt, a few lines of help.
var spread_px := 6.0
var hit_t := 0.0
var hit_head := false
var hp := 100.0
var ammo_mag := 0
var ammo_reserve := 0
var weapon_name := ""
var weapons: Array = []
var selected := 0
var reload_frac := -1.0
var message := ""
var message_t := 0.0
var hint_t := 14.0
var vignette: TextureRect
var ads := false

func _ready() -> void:
	set_anchors_preset(Control.PRESET_FULL_RECT); mouse_filter = Control.MOUSE_FILTER_IGNORE
	vignette = TextureRect.new(); vignette.mouse_filter = Control.MOUSE_FILTER_IGNORE; vignette.set_anchors_preset(Control.PRESET_FULL_RECT); vignette.stretch_mode = TextureRect.STRETCH_SCALE
	var gt := GradientTexture2D.new(); gt.fill = GradientTexture2D.FILL_RADIAL; gt.fill_from = Vector2(.5, .5); gt.fill_to = Vector2(1.05, .5); gt.width = 256; gt.height = 256
	var g := Gradient.new(); g.set_color(0, Color(.55, 0, 0, 0.0)); g.add_point(.6, Color(.55, 0, 0, 0.0)); g.set_color(g.get_point_count() - 1, Color(.6, 0, 0, .85)); gt.gradient = g
	vignette.texture = gt; vignette.modulate.a = 0.0; add_child(vignette)

func _process(dt: float) -> void:
	position = Vector2.ZERO; size = get_viewport().get_visible_rect().size
	hit_t = maxf(hit_t - dt, 0.0); message_t = maxf(message_t - dt, 0.0); hint_t = maxf(hint_t - dt, 0.0)
	queue_redraw()

func _text(p: Vector2, t: String, sz: int, col: Color, align := HORIZONTAL_ALIGNMENT_LEFT, w := -1.0) -> void:
	var f := ThemeDB.fallback_font
	draw_string(f, p + Vector2(1.5, 1.5), t, align, w, sz, Color(0, 0, 0, .85)); draw_string(f, p, t, align, w, sz, col)

func _draw() -> void:
	var c := size * .5; var white := Color(1, 1, 1, .92); var shade := Color(0, 0, 0, .7)
	var gap := spread_px + 3.0
	for dir in [Vector2.LEFT, Vector2.RIGHT, Vector2.UP, Vector2.DOWN]:
		draw_line(c + dir * gap + Vector2(1, 1), c + dir * (gap + 9.0) + Vector2(1, 1), shade, 3.0)
		draw_line(c + dir * gap, c + dir * (gap + 9.0), white, 2.0)
	draw_circle(c, 1.6, white)
	if hit_t > 0.0:
		var hc := Color(1, .25, .2, clampf(hit_t * 5.0, 0, 1)) if hit_head else Color(1, 1, 1, clampf(hit_t * 5.0, 0, 1))
		for d in [Vector2(1, 1), Vector2(-1, 1), Vector2(1, -1), Vector2(-1, -1)]:
			draw_line(c + d * 8.0, c + d * 16.0, hc, 2.5)
	if reload_frac >= 0.0:
		draw_rect(Rect2(c + Vector2(-40, 40), Vector2(80, 5)), Color(0, 0, 0, .6)); draw_rect(Rect2(c + Vector2(-40, 40), Vector2(80.0 * reload_frac, 5)), Color(1, 1, 1, .9))
		_text(c + Vector2(-60, 62), "RELOADING", 14, white, HORIZONTAL_ALIGNMENT_CENTER, 120.0)
	var m := 28.0
	var by := size.y - m
	draw_rect(Rect2(m, by - 12, 230, 12), Color(0, 0, 0, .55)); draw_rect(Rect2(m + 1, by - 11, 228.0 * clampf(hp / 100.0, 0, 1), 10), Color(.85, .2, .15) if hp < 35.0 else Color(.9, .92, .86, .95))
	_text(Vector2(m, by - 18), "HEALTH", 13, Color(1, 1, 1, .7))
	_text(Vector2(size.x - m - 260, by - 18), "%d" % ammo_mag, 46, Color(1, .95, .8), HORIZONTAL_ALIGNMENT_RIGHT, 150.0)
	_text(Vector2(size.x - m - 100, by - 18), "/ %d" % ammo_reserve, 24, Color(1, 1, 1, .75), HORIZONTAL_ALIGNMENT_LEFT, 100.0)
	_text(Vector2(size.x - m - 260, by - 62), weapon_name.to_upper(), 15, Color(1, 1, 1, .9), HORIZONTAL_ALIGNMENT_RIGHT, 260.0)
	for i in weapons.size():
		var col := Color(1, .95, .7, 1) if i == selected else Color(1, 1, 1, .45)
		_text(Vector2(size.x - m - 340 + 86.0 * i, by - 84), "%d %s" % [i + 1, String(weapons[i])], 12, col)
	if message_t > 0.0: _text(Vector2(0, size.y * .3), message, 30, Color(1, .9, .85, clampf(message_t, 0, 1)), HORIZONTAL_ALIGNMENT_CENTER, size.x)
	if hint_t > 0.0:
		_text(Vector2(18, 26), "WASD move   Shift run   Space jump   Mouse look   Left click fire   Right click aim   R reload", 14, Color(1, 1, 1, clampf(hint_t, 0, .85)))
		_text(Vector2(18, 46), "1-4 weapons   Tab switch hero   Esc free the mouse", 14, Color(1, 1, 1, clampf(hint_t, 0, .85)))
