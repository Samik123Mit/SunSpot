"""Solar position (port of the SunCalc algorithm, same as the frontend) - accurate to ~0.1 deg."""
import math
from datetime import datetime, timedelta, timezone

RAD = math.pi / 180
DAY_MS = 86400000
J1970, J2000 = 2440588, 2451545
E = RAD * 23.4397


def _to_days(dt: datetime) -> float:
    ms = dt.timestamp() * 1000
    return ms / DAY_MS - 0.5 + J1970 - J2000


def _sun_coords(d):
    m = RAD * (357.5291 + 0.98560028 * d)
    c = RAD * (1.9148 * math.sin(m) + 0.02 * math.sin(2 * m) + 0.0003 * math.sin(3 * m))
    l = m + c + RAD * 102.9372 + math.pi
    dec = math.asin(math.sin(0) * math.cos(E) + math.cos(0) * math.sin(E) * math.sin(l))
    ra = math.atan2(math.sin(l) * math.cos(E) - math.tan(0) * math.sin(E), math.cos(l))
    return dec, ra


def sun_position(dt: datetime, lat: float, lng: float):
    """Return (altitude_deg, compass_azimuth_deg) where azimuth is clockwise from north."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    lw = RAD * -lng
    phi = RAD * lat
    d = _to_days(dt)
    dec, ra = _sun_coords(d)
    h = RAD * (280.16 + 360.9856235 * d) - lw - ra
    az = math.atan2(math.sin(h), math.cos(h) * math.sin(phi) - math.tan(dec) * math.cos(phi))
    alt = math.asin(math.sin(phi) * math.sin(dec) + math.cos(phi) * math.cos(dec) * math.cos(h))
    return alt / RAD, (az / RAD + 180) % 360


def day_samples(day_start_local: datetime, lat, lng, step_min=5):
    """Yield (datetime, alt, az) across a local day at step_min resolution while sun is up."""
    t = day_start_local
    end = day_start_local + timedelta(days=1)
    while t < end:
        alt, az = sun_position(t, lat, lng)
        if alt > 0:
            yield t, alt, az
        t += timedelta(minutes=step_min)
