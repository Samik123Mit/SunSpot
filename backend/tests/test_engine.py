import math, sys, os
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "engine"))
from sunspot import City, sun_position, apply_report, sun_report, rank_spots, horizon_fn  # noqa: E402
from sunspot.grid import sun_hours_grid  # noqa: E402

TZ = ZoneInfo("Asia/Kolkata")
LAT, LNG = 26.19, 91.69


def box_city(h=10.0, w=20.0):
    """One 20x20 m box centred at (LAT, LNG)."""
    m_lon = 111320 * math.cos(math.radians(LAT)); m_lat = 110540
    dx, dy = w / 2 / m_lon, w / 2 / m_lat
    ring = [[LNG - dx, LAT - dy], [LNG + dx, LAT - dy], [LNG + dx, LAT + dy], [LNG - dx, LAT + dy], [LNG - dx, LAT - dy]]
    return City({"features": [{"properties": {"id": "b1", "name": "Box", "height": h},
                                "geometry": {"type": "Polygon", "coordinates": [ring]}}]})


def north_of(metres_from_wall, w=20.0):
    return LAT + (w / 2 + metres_from_wall) / 110540


def test_solar_noon_winter_solstice():
    day = datetime(2026, 12, 21, tzinfo=TZ)
    best = max(((day + timedelta(minutes=m),) + sun_position(day + timedelta(minutes=m), LAT, LNG) for m in range(600, 780)), key=lambda r: r[1])
    t, alt, az = best
    assert abs(alt - (90 - LAT - 23.44)) < 0.3
    assert abs(az - 180) < 2
    assert t.hour == 11 and 15 <= t.minute <= 30      # solar noon ~11:21 IST at 91.69E


def test_shadow_point_north_of_box():
    c = box_city(10)
    t = datetime(2026, 12, 21, 11, 21, tzinfo=TZ)
    alt, az = sun_position(t, LAT, LNG)               # ~40.4 deg -> shadow length ~11.8 m
    assert not c.in_sun(LNG, north_of(5), alt, az)
    assert c.in_sun(LNG, north_of(15), alt, az)
    south = LAT - 30 / 110540
    assert c.in_sun(LNG, south, alt, az)


def test_horizon_profile_blocks_low_sun():
    c = box_city(1)
    t = datetime(2026, 12, 21, 7, 0, tzinfo=TZ)
    alt, az = sun_position(t, LAT, LNG)
    far = LAT + 200 / 110540
    assert c.in_sun(LNG, far, alt, az)
    hz = horizon_fn([[az - 10, alt + 5], [az + 10, alt + 5]])
    assert not c.in_sun(LNG, far, alt, az, hz)


def test_self_correction_moves_height_toward_observation():
    c = box_city(10)
    t = datetime(2026, 12, 21, 11, 21, tzinfo=TZ)
    r = apply_report(c, LNG, north_of(5), t, "sunny")  # predicted shade, observed sun -> lower building
    assert r["predicted"] == "shady" and r["change"]["new_height"] < 10
    c2 = box_city(3)
    r2 = apply_report(c2, LNG, north_of(8), t, "shady")  # predicted sun, observed shade -> taller
    assert r2["predicted"] == "sunny" and r2["change"]["new_height"] > 3
    r3 = apply_report(c2, LNG, LAT - 50 / 110540, t, "shady")  # nothing toward the sun
    assert r3["change"]["type"] == "unmodelled"


def test_sun_report_and_grid_real_campus():
    c = City.load()
    assert len(c.buildings) >= 40
    rep = sun_report(c, 26.1925, 91.6965, "2026-12-21")
    assert rep["geometric_minutes"] > 0
    g = sun_hours_grid(c, datetime(2026, 12, 21, tzinfo=TZ), cell_m=30, step_min=30)
    vals = [v for v in g["hours"] if v >= 0]
    assert max(vals) > 9 and min(vals) < max(vals)


def test_rank_spots():
    import json
    c = City.load()
    spots = json.load(open(os.path.join(os.path.dirname(__file__), "..", "engine", "sunspot", "data", "spots.json")))
    day = datetime(2026, 12, 21, tzinfo=TZ)
    r = rank_spots(c, spots, 26.1925, 91.6965, day + timedelta(hours=13), day + timedelta(hours=15), max_walk_min=20)
    assert r and all(r[i]["score"] >= r[i + 1]["score"] for i in range(len(r) - 1))
