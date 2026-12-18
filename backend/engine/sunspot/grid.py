"""Sun-hours heat map: hours of direct (geometric) sun per grid cell for one day. Vectorised with numpy."""
import math
from datetime import timedelta

import numpy as np

from .solar import sun_position
from .shadow import City


def sun_hours_grid(city: City, day_local, cell_m=15.0, step_min=10, bbox=None):
    xs_all = [x for b in city.buildings for x, _ in b.ring]
    ys_all = [y for b in city.buildings for _, y in b.ring]
    pad = 120
    x0, x1 = min(xs_all) - pad, max(xs_all) + pad
    y0, y1 = min(ys_all) - pad, max(ys_all) + pad
    nx, ny = int((x1 - x0) / cell_m), int((y1 - y0) / cell_m)
    gx = x0 + (np.arange(nx) + 0.5) * cell_m
    gy = y1 - (np.arange(ny) + 0.5) * cell_m           # row 0 = north
    PX, PY = np.meshgrid(gx, gy)
    PX, PY = PX.ravel(), PY.ravel()
    inside = np.zeros(PX.shape, bool)
    for b in city.buildings:
        r = np.array(b.ring)
        ins = np.zeros(PX.shape, bool)
        for i in range(len(r) - 1):
            (xa, ya), (xb, yb) = r[i], r[i + 1]
            cond = (ya > PY) != (yb > PY)
            with np.errstate(divide="ignore", invalid="ignore"):
                xc = (xb - xa) * (PY - ya) / (yb - ya) + xa
            ins ^= cond & (PX < xc)
        inside |= ins
    minutes = np.zeros(PX.shape, np.float32)
    lon_c, lat_c = city.lon0, city.lat0
    t = day_local + timedelta(hours=5)
    end = day_local + timedelta(hours=18, minutes=30)
    while t <= end:
        alt, az = sun_position(t, lat_c, lon_c)
        if alt > 0.5:
            ux, uy = math.sin(math.radians(az)), math.cos(math.radians(az))
            tan_alt = math.tan(math.radians(alt))
            lit = ~inside
            for b in city.buildings:
                reach = b.height / tan_alt + b.r
                dx, dy = b.cx - PX, b.cy - PY
                along = dx * ux + dy * uy
                perp = np.abs(dx * uy - dy * ux)
                cand = lit & (along > -b.r) & (along < reach) & (perp < b.r)
                if not cand.any():
                    continue
                idx = np.nonzero(cand)[0]
                px, py = PX[idx], PY[idx]
                tmin = np.full(idx.shape, np.inf)
                r = b.ring
                for i in range(len(r) - 1):
                    (ax, ay), (bx, by) = r[i], r[i + 1]
                    ex, ey = bx - ax, by - ay
                    den = ux * ey - uy * ex
                    if abs(den) < 1e-12:
                        continue
                    wx, wy = ax - px, ay - py
                    tt = (wx * ey - wy * ex) / den
                    ss = (wx * uy - wy * ux) / den
                    ok = (tt > 1e-6) & (ss >= 0) & (ss <= 1)
                    tmin = np.where(ok & (tt < tmin), tt, tmin)
                blocked = tmin * tan_alt < b.height
                lit[idx[blocked]] = False
            minutes += lit * step_min
        t += timedelta(minutes=step_min)
    hours = (minutes / 60).reshape(ny, nx)
    hours[inside.reshape(ny, nx)] = -1
    west, south = city.to_lonlat(x0, y0)
    east, north = city.to_lonlat(x0 + nx * cell_m, y1)
    return {"date": day_local.strftime("%Y-%m-%d"), "cell_m": cell_m, "nx": nx, "ny": ny,
            "bounds": [west, south, east, north],
            "hours": [round(float(v), 2) for v in hours.ravel()]}
