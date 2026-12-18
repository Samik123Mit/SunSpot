"""Self-correcting heights: a 'sunny now' / 'shady now' report nudges the responsible building's height.

- Predicted shade, observed sun  -> blocking building must be lower than the ray at its wall.
- Predicted sun, observed shade  -> the first building the sun ray crosses must be taller than the ray;
                                    if the ray crosses no building, the obstacle is unmodelled (tree/hill).
Update: h <- h + lr * (target - h), lr = 1.0 for estimated heights, 0.5 for OSM-tagged; clamped to [3, 120] m.
"""
import math
from .solar import sun_position
from .shadow import City

LR = 0.5            # heights backed by OSM levels move cautiously
LR_ESTIMATED = 1.0  # guessed heights jump straight to the observation
MARGIN = 1.0
PLAUSIBLE_RAISE = 1.8


def ray_crossings(city: City, lon, lat, az, skip_id=None):
    x, y = city.to_xy(lon, lat)
    ux, uy = math.sin(math.radians(az)), math.cos(math.radians(az))
    hits = []
    for b in city.buildings:
        if b.id == skip_id:
            continue
        t = City._first_hit(x, y, ux, uy, b.ring)
        if t is not None and t < 600:
            hits.append((t, b))
    hits.sort(key=lambda h: h[0])
    return hits


def apply_report(city: City, lon, lat, when, observed: str, z: float = 0.0):
    alt, az = sun_position(when, lat, lon)
    inside = city.building_at(lon, lat)
    skip = inside.id if inside else None
    predicted_sun = city.in_sun(lon, lat, alt, az, z=z)
    obs_sun = observed == "sunny"
    res = {"sun_alt": round(alt, 1), "sun_az": round(az, 1), "predicted": "sunny" if predicted_sun else "shady",
           "observed": observed, "agree": predicted_sun == obs_sun, "change": None}
    if res["agree"] or alt <= 0:
        return res
    tan_alt = math.tan(math.radians(alt))
    if obs_sun:
        hit = city.blocker(lon, lat, alt, az, skip_id=skip, z=z)
        if hit is None:
            res["change"] = {"type": "unmodelled", "note": "Model blamed the hills (terrain). Logged for review; terrain is not auto-edited."}
            return res
        b, t = hit[0], hit[1]
        target = max(3.0, b.height * 0.5, t * tan_alt + z - MARGIN)
    else:
        b = None
        for t, cand in ray_crossings(city, lon, lat, az, skip):
            need = t * tan_alt + z + MARGIN
            if need <= cand.height * PLAUSIBLE_RAISE + 6:   # a believable height error, not a 3x jump
                b, target = cand, min(120.0, need)
                break
        if b is None:
            res["change"] = {"type": "unmodelled", "note": "No mapped building can plausibly cast this shade: likely a tree, hill or new structure. Use Scan to record this horizon."}
            return res
    old = b.height
    lr = LR_ESTIMATED if b.height_source == "estimated" else LR
    b.height = round(max(3.0, min(120.0, old + lr * (target - old))), 1)
    res["change"] = {"type": "height", "building_id": b.id, "building": b.name or "Unnamed building",
                     "old_height": old, "new_height": b.height, "target_height": round(target, 1)}
    return res
