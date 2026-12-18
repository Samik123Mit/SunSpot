"""Agent tools as plain functions (wrapped by Strands in the agent Lambda, reused by the rule-based fallback)."""
import json, os, re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from .shadow import City
from .weather import Weather, fetch as fetch_weather
from .planner import sun_report, rank_spots, local_day, haversine_m
from . import store

TZ = ZoneInfo("Asia/Kolkata")
DATA = os.path.join(os.path.dirname(__file__), "data")
CAMPUS_SPOTS = json.load(open(os.path.join(DATA, "spots.json")))


class Ctx:
    def __init__(self, device="demo", lat=26.1925, lng=91.6965, now=None):
        self.device, self.lat, self.lng = device, lat, lng
        self.now = now or datetime.now(TZ)
        self.city = City.load(store.overrides())
        self.trace, self.actions, self.places = [], [], []

    def weather(self):
        return Weather(fetch_weather(self.lat, self.lng))

    def log(self, name, args, result):
        self.trace.append({"tool": name, "input": args, "output": result})
        return result


def _date(ctx, date):
    if not date or date in ("today",):
        return ctx.now.strftime("%Y-%m-%d")
    if date == "tomorrow":
        return (ctx.now + timedelta(days=1)).strftime("%Y-%m-%d")
    return date


def _resolve(ctx, place):
    """Map 'me' / saved spot / hostel balcony / campus place to (name, lat, lng, horizon, z)."""
    if not place or place.lower() in ("me", "here", "my location", "current location"):
        return "your location", ctx.lat, ctx.lng, None, 0.0
    p = place.lower()
    for s in store.list_spots(ctx.device):
        if p in s.get("name", "").lower() or s.get("name", "").lower() in p:
            return s["name"], float(s["lat"]), float(s["lng"]), s.get("horizon"), float(s.get("z", 0))
    if "balcony" in p:
        side = "north" if "north" in p else "south"
        fl = next((n for n in ("1", "2", "3") if f"floor {n}" in p or f"{n}st" in p or f"{n}nd" in p or f"{n}rd" in p), "2")
        for s in CAMPUS_SPOTS:
            if s.get("kind") == "balcony" and s["near"].lower().replace(" hostel", "") in p and f"{side} side, floor {fl}" in s["name"]:
                return s["name"], s["lat"], s["lng"], None, s["z"]
    for s in CAMPUS_SPOTS:
        if p in s["name"].lower() or s["near"].lower() in p:
            return s["name"], s["lat"], s["lng"], None, float(s.get("z", 0))
    return "your location", ctx.lat, ctx.lng, None, 0.0


def get_sun_windows(ctx, place="me", date="today"):
    name, lat, lng, hz, z = _resolve(ctx, place)
    rep = sun_report(ctx.city, lat, lng, _date(ctx, date), ctx.weather(), hz, z)
    rep["place"] = name
    ctx.places.append({"name": name, "lat": lat, "lng": lng})
    slim = {k: rep[k] for k in ("place", "date", "sun_windows", "sun_minutes", "geometric_windows",
                                "lost_minutes_by_reason", "inside_building", "weather_used", "drying")}
    return ctx.log("get_sun_windows", {"place": place, "date": date}, slim)


def find_sunny_spots(ctx, start_time="", end_time="", max_walk_min=15, date="today"):
    day = local_day(_date(ctx, date))

    def hm(s, default):
        m = re.match(r"(\d{1,2}):(\d{2})", s or "")
        return day + timedelta(hours=int(m.group(1)), minutes=int(m.group(2))) if m else default
    start = hm(start_time, max(ctx.now, day + timedelta(hours=9)) if day.date() == ctx.now.date() else day + timedelta(hours=10))
    end = hm(end_time, start + timedelta(hours=2))
    spots = [s for s in CAMPUS_SPOTS if s.get("kind") == "open"] + list(store.list_spots(ctx.device))
    res = rank_spots(ctx.city, spots, ctx.lat, ctx.lng, start, end, ctx.weather(), float(max_walk_min))
    ctx.places += [{"name": r["name"], "lat": r["lat"], "lng": r["lng"]} for r in res]
    return ctx.log("find_sunny_spots", {"start": start.strftime("%H:%M"), "end": end.strftime("%H:%M"),
                                        "max_walk_min": max_walk_min, "date": date}, res)


def weather_outlook(ctx, date="today"):
    rows = fetch_weather(ctx.lat, ctx.lng) or {}
    d = _date(ctx, date)
    hours = []
    for k, v in sorted(rows.items()):
        if k.startswith(d) and 6 <= int(k[11:13]) <= 17:
            hours.append({"hour": k[11:16], "sunshine": (v.get("direct_normal_irradiance") or 0) >= 120,
                          "cloud_pct": v.get("cloud_cover"), "visibility_m": v.get("visibility"),
                          "temp_c": v.get("temperature_2m"), "uv": v.get("uv_index")})
    return ctx.log("weather_outlook", {"date": date}, {"date": d, "hours": hours, "available": bool(hours)})


def compare_balconies(ctx, hostel, date="today"):
    """Direct-sun minutes for each balcony side and floor of a hostel (for clothes drying)."""
    d = _date(ctx, date)
    w = ctx.weather()
    rows = []
    for s in CAMPUS_SPOTS:
        if s.get("kind") == "balcony" and hostel.lower().replace(" hostel", "") in s["near"].lower():
            rep = sun_report(ctx.city, s["lat"], s["lng"], d, w, None, s["z"])
            rows.append({"spot": s["name"], "facing": s["facing"], "floor": s["floor"], "sun_minutes": rep["sun_minutes"],
                         "windows": [f"{x['start']}-{x['end']}" for x in rep["sun_windows"]], "drying_score": rep["drying"]["score"]})
            ctx.places.append({"name": s["name"], "lat": s["lat"], "lng": s["lng"]})
    rows.sort(key=lambda r: -r["sun_minutes"])
    return ctx.log("compare_balconies", {"hostel": hostel, "date": date}, rows or {"error": f"no hostel named {hostel}"})


def list_my_spots(ctx):
    res = [{"name": s["name"], "lat": s["lat"], "lng": s["lng"], "has_horizon_scan": bool(s.get("horizon"))}
           for s in store.list_spots(ctx.device)]
    return ctx.log("list_my_spots", {}, res)


def schedule_sun_alert(ctx, at_time, title, body, place="me", date="today"):
    name, lat, lng, _, _ = _resolve(ctx, place)
    m = re.match(r"(\d{1,2}):(\d{2})", at_time)
    if not m:
        return ctx.log("schedule_sun_alert", {"at_time": at_time}, {"error": "time must be HH:MM"})
    at = local_day(_date(ctx, date)) + timedelta(hours=int(m.group(1)), minutes=int(m.group(2)))
    if at <= ctx.now:
        return ctx.log("schedule_sun_alert", {"at_time": at_time}, {"error": "time is in the past"})
    alert = store.create_alert(ctx.device, at.isoformat(), title, body, lat, lng)
    ctx.actions.append({"type": "alert", **alert})
    return ctx.log("schedule_sun_alert", {"at_time": at_time, "place": name, "title": title}, alert)


# ---------------- rule-based fallback (no LLM) ----------------
def fallback_answer(ctx, message):
    m = message.lower()
    date = "tomorrow" if "tomorrow" in m else "today"
    times = re.findall(r"(\d{1,2})(?::(\d{2}))?\s*(am|pm)", m)

    def to24(h, mi, ap):
        h = int(h) % 12 + (12 if ap == "pm" else 0)
        return f"{h:02d}:{mi or '00'}"
    walk = re.search(r"(\d+)\s*min", m)
    hostel = next((h for h in ("barak", "brahmaputra", "dhansiri", "dibang", "dihing", "disang", "gaurang", "kameng", "kapili",
                               "lohit", "manas", "siang", "subansiri", "umiam") if h in m), None)
    if hostel and any(w in m for w in ("clothes", "dry", "laundry", "which side", "balconies")):
        rows = compare_balconies(ctx, hostel, date)
        if isinstance(rows, dict):
            return rows["error"]
        best = rows[0]
        worst = rows[-1]
        return (f"{hostel.capitalize()}: best for drying is {best['spot']} ({best['sun_minutes']} min sun, score {best['drying_score']}). "
                f"Worst: {worst['spot']} ({worst['sun_minutes']} min).")
    if any(w in m for w in ("balcony", "room", "terrace", "rooftop", "my spot", "clothes", "dry")):
        place = m if "balcony" in m else "me"
        r = get_sun_windows(ctx, place, date)
        w = r["sun_windows"]
        txt = (f"{r['place'].capitalize()} gets direct sun {date}: " + ", ".join(f"{x['start']}-{x['end']}" for x in w)
               if w else f"No direct sun predicted at {r['place']} {date}.")
        txt += f" Drying score {r['drying']['score']}/100 ({r['drying']['label']})."
        return txt
    if any(w in m for w in ("weather", "fog", "cloud")):
        r = weather_outlook(ctx, date)
        sunny = [h["hour"] for h in r["hours"] if h["sunshine"]]
        return f"Sunshine hours {date}: {', '.join(sunny) if sunny else 'none forecast'}."
    start = to24(*times[0]) if times else ""
    end = to24(*times[1]) if len(times) > 1 else ""
    res = find_sunny_spots(ctx, start, end, int(walk.group(1)) if walk else 15, date)
    if not res:
        return "No sunny open spots within walking distance in that window."
    lines = [f"{i+1}. {s['name']} ({s['walk_min']:.0f} min walk): sun {', '.join(w['start']+'-'+w['end'] for w in s['windows'])}"
             for i, s in enumerate(res[:3])]
    return "Best sunny spots:\n" + "\n".join(lines)
