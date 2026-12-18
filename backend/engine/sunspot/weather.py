"""Open-Meteo hourly weather (no API key). Sunshine = direct normal irradiance >= 120 W/m2 (WMO definition)."""
import json, time, urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Kolkata")
VARS = "direct_normal_irradiance,cloud_cover,visibility,temperature_2m,relative_humidity_2m,wind_speed_10m,uv_index"
SUNSHINE_DNI = 120.0
_cache: dict = {}


def fetch(lat, lng, days=3):
    key = (round(lat, 2), round(lng, 2))
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < 1800:
        return hit[1]
    url = (f"https://api.open-meteo.com/v1/forecast?latitude={lat:.4f}&longitude={lng:.4f}"
           f"&hourly={VARS}&timezone=Asia%2FKolkata&forecast_days={days}&past_days=1")
    try:
        with urllib.request.urlopen(url, timeout=6) as r:
            j = json.load(r)
    except Exception:
        return None
    h = j["hourly"]
    rows = {}
    for i, t in enumerate(h["time"]):
        rows[t] = {k: h[k][i] for k in h if k != "time"}
    _cache[key] = (time.time(), rows)
    return rows


class Weather:
    """Lookup wrapper. Missing data -> assume clear (geometry only), flagged by .available."""

    def __init__(self, rows):
        self.rows = rows or {}
        self.available = bool(rows)

    def at(self, dt: datetime):
        local = dt.astimezone(TZ)
        # Open-Meteo radiation is the mean over the preceding hour -> use the hour that ends after dt
        hour = (local.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M")
        return self.rows.get(hour) or self.rows.get(local.strftime("%Y-%m-%dT%H:00"))

    def sunny(self, dt):
        r = self.at(dt)
        if not r or r.get("direct_normal_irradiance") is None:
            return True
        return r["direct_normal_irradiance"] >= SUNSHINE_DNI

    def reason(self, dt):
        r = self.at(dt)
        if not r:
            return "no forecast"
        vis = r.get("visibility")
        if vis is not None and vis < 1000:
            return "fog"
        if (r.get("cloud_cover") or 0) > 70:
            return "cloud"
        return "haze"
