class_name Weapons
extends RefCounted
## Handling numbers for the weapons (game values in the range of the real arms). Models and grips come from gear.gd, sounds from audio/sfx (docs/AUDIO_CREDITS.md).
##   rpm: rounds per minute   auto: hold to keep firing   mag / reserve: rounds in the magazine / carried   dmg: per bullet, 100 = a soldier   pellets: bullets per shot
##   hip / aim: spread in degrees from the hip / aiming   bloom: spread added per shot (degrees)   kick: muzzle climb per shot (degrees)   reload: seconds   range: metres
##   loud: how far the shot is heard by soldiers (metres)   tracer: every n-th round shows a tracer (0 = none)
const ORDER := ["ak12", "mp5", "shotgun", "pistol"]
const DB := {
	"ak12":    {"name": "AK-12",        "rpm": 650.0, "auto": true,  "mag": 30, "reserve": 120, "dmg": 34.0, "pellets": 1, "hip": 2.8, "aim": 0.30, "bloom": 0.22, "kick": 0.85, "reload": 2.7, "range": 450.0, "loud": 170.0, "tracer": 2, "shot": "shot_ak12", "reload_snd": "reload_ak"},
	"ak105":   {"name": "AK-105",       "rpm": 600.0, "auto": true,  "mag": 30, "reserve": 120, "dmg": 33.0, "pellets": 1, "hip": 3.0, "aim": 0.35, "bloom": 0.25, "kick": 0.90, "reload": 2.7, "range": 450.0, "loud": 170.0, "tracer": 2, "shot": "shot_ak105", "reload_snd": "reload_ak"},
	"mp5":     {"name": "MP5",          "rpm": 800.0, "auto": true,  "mag": 30, "reserve": 150, "dmg": 22.0, "pellets": 1, "hip": 2.4, "aim": 0.45, "bloom": 0.16, "kick": 0.45, "reload": 2.3, "range": 160.0, "loud": 110.0, "tracer": 3, "shot": "shot_mp5", "reload_snd": "reload_rifle"},
	"shotgun": {"name": "Remington 870", "rpm": 70.0,  "auto": false, "mag": 6,  "reserve": 24,  "dmg": 13.0, "pellets": 9, "hip": 4.2, "aim": 3.0,  "bloom": 0.0,  "kick": 3.4,  "reload": 3.4, "range": 70.0,  "loud": 190.0, "tracer": 0, "shot": "shot_shotgun", "reload_snd": "reload_shotgun"},
	"pistol":  {"name": "XD pistol",    "rpm": 380.0, "auto": false, "mag": 12, "reserve": 48,  "dmg": 27.0, "pellets": 1, "hip": 2.2, "aim": 0.40, "bloom": 0.35, "kick": 1.1,  "reload": 1.9, "range": 120.0, "loud": 100.0, "tracer": 0, "shot": "shot_pistol", "reload_snd": "reload_pistol"},
	"makarov": {"name": "Makarov",      "rpm": 380.0, "auto": false, "mag": 8,  "reserve": 32,  "dmg": 26.0, "pellets": 1, "hip": 2.4, "aim": 0.45, "bloom": 0.35, "kick": 1.2,  "reload": 1.9, "range": 100.0, "loud": 100.0, "tracer": 0, "shot": "shot_pistol", "reload_snd": "reload_pistol"},
}
