"""High-level answers built on the shadow engine: sun windows, spot ranking, drying score."""
import math
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from .solar import sun_position
from .shadow import City, horizon_fn
from .weather import Weather

TZ = ZoneInfo("Asia/Kolkata")
WALK_M_PER_MIN = 75


def local_day(date_str=None):
    d = datetime.now(TZ) if not date_str else datetime.fromisoformat(date_str).replace(tzinfo=TZ)
    return d.replace(hour=0, minute=0, second=0, microsecond=0)


def _fmt(t):
    return t.astimezone(TZ).strftime("%H:%M")


def timeline(city: City, lat, lng, start, end, weather: Weather | None = None, horizon=None, step=5, z=0.0):
    """List of (t, geometric_sun, real_sun, reason) samples between start and end. z = observer height (m)."""
    hz = horizon_fn(horizon) if horizon else None
    terr = city.terrain_horizon(lng, lat, z) if city.dem else None
    inside = city.building_at(lng, lat)
    out, t = [], start
    while t <= end:
        alt, az = sun_position(t, lat, lng)
        geo = city.in_sun(lng, lat, alt, az, hz, z) if alt > 0 else False
        real = geo and (weather.sunny(t) if weather else True)
        why = None
        if alt <= 0:
            why = "night"
        elif not geo:
            if hz and alt <= hz(az):
                why = "obstacle on your horizon"
            elif terr and alt <= City.terrain_alt(terr, az):
                why = "behind the hills"
            else:
                b = city.blocker(lng, lat, alt, az, skip_id=inside.id if inside else None, z=z)
                why = f"shadow of {b[0].name or 'a building'}" if b else "obstacle"
        elif not real:
            why = weather.reason(t)
        out.append((t, geo, real, why))
        t += timedelta(minutes=step)
    return out


def windows(samples, key=2, step=5):
    res, cur = [], None
    for s in samples:
        if s[key]:
            cur = [s[0], s[0]] if cur is None else [cur[0], s[0]]
        elif cur:
            res.append(cur); cur = None
    if cur:
        res.append(cur)
    return [{"start": _fmt(a), "end": _fmt(b + timedelta(minutes=step)), "minutes": int((b - a).total_seconds() / 60) + step}
            for a, b in res]


def sun_report(city, lat, lng, date_str=None, weather=None, horizon=None, z=0.0):
    day = local_day(date_str)
    s = timeline(city, lat, lng, day + timedelta(hours=5), day + timedelta(hours=18, minutes=30), weather, horizon, z=z)
    geo = windows(s, 1); real = windows(s, 2)
    blocked = {}
    for t, g, r, why in s:
        if why and why != "night" and not r:
            blocked[why] = blocked.get(why, 0) + 5
    b = city.building_at(lng, lat)
    return {"date": day.strftime("%Y-%m-%d"), "lat": lat, "lng": lng,
            "inside_building": b.name if b else None,
            "geometric_windows": geo, "sun_windows": real,
            "geometric_minutes": sum(w["minutes"] for w in geo), "sun_minutes": sum(w["minutes"] for w in real),
            "lost_minutes_by_reason": blocked, "weather_used": bool(weather and weather.available),
            "drying": drying_score(s, weather)}


def drying_score(samples, weather: Weather | None):
    """0-100: direct-sun minutes (60%), low humidity (25%), wind (15%) over 9:00-16:00."""
    day = [s for s in samples if 9 <= s[0].astimezone(TZ).hour < 16]
    if not day:
        return {"score": 0, "label": "No daylight"}
    sun = sum(1 for s in day if s[2]) / len(day)
    rh, wind = 75.0, 5.0
    if weather and weather.available:
        rows = [weather.at(s[0]) for s in day]
        rows = [r for r in rows if r]
        if rows:
            rh = sum(r.get("relative_humidity_2m") or 75 for r in rows) / len(rows)
            wind = sum(r.get("wind_speed_10m") or 5 for r in rows) / len(rows)
    score = round(60 * sun + 25 * max(0, min(1, (95 - rh) / 55)) + 15 * min(1, wind / 15))
    label = "Great" if score >= 70 else "Okay" if score >= 45 else "Poor"
    return {"score": score, "label": label, "sun_fraction": round(sun, 2), "humidity": round(rh), "wind_kmh": round(wind, 1)}


def haversine_m(lat1, lng1, lat2, lng2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(a))


def rank_spots(city, spots, lat, lng, start, end, weather=None, max_walk_min=15, limit=5):
    out = []
    for sp in spots:
        if city.building_at(sp["lng"], sp["lat"]):
            continue
        walk = haversine_m(lat, lng, sp["lat"], sp["lng"]) * 1.3 / WALK_M_PER_MIN
        if walk > max_walk_min:
            continue
        s = timeline(city, sp["lat"], sp["lng"], start, end - timedelta(minutes=10), weather, sp.get("horizon"), step=10, z=float(sp.get("z", 0)))
        sun_min = sum(10 for x in s if x[2])
        if sun_min == 0:
            continue
        w = windows(s, 2, step=10)
        out.append({**{k: sp[k] for k in ("id", "name", "lat", "lng")}, "type": sp.get("kind", ""), "walk_min": round(walk, 1),
                    "sun_minutes": sun_min, "windows": w,
                    "score": round(sun_min - 2 * walk, 1)})
    out.sort(key=lambda r: -r["score"])
    return out[:limit]
