"""Shadow engine: 2.5D buildings (footprint + height) -> is a point in direct sun?

Method: cast a ray from the point toward the sun. Walls are vertical, so the ray
is blocked by a building iff at its first wall crossing (distance t) the ray height
t*tan(alt) is below the roof height h.
"""
import json, math, os
from dataclasses import dataclass, field

DATA = os.path.join(os.path.dirname(__file__), "data")
M_LAT = 110540.0


@dataclass
class Building:
    id: str
    name: str
    height: float
    ring: list            # local metres [(x, y), ...] closed
    height_source: str = "estimated"
    cx: float = 0.0
    cy: float = 0.0
    r: float = 0.0
    lonlat: list = field(default_factory=list)


class City:
    def __init__(self, geojson: dict, overrides: dict | None = None):
        feats = geojson["features"]
        lats = [c[1] for f in feats for c in f["geometry"]["coordinates"][0]]
        lons = [c[0] for f in feats for c in f["geometry"]["coordinates"][0]]
        self.lat0 = (min(lats) + max(lats)) / 2
        self.lon0 = (min(lons) + max(lons)) / 2
        self.m_lon = 111320.0 * math.cos(math.radians(self.lat0))
        self.buildings: list[Building] = []
        overrides = overrides or {}
        for f in feats:
            p = f["properties"]
            ring = [self.to_xy(lon, lat) for lon, lat in f["geometry"]["coordinates"][0]]
            xs = [x for x, _ in ring]; ys = [y for _, y in ring]
            cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
            r = max(math.hypot(x - cx, y - cy) for x, y in ring)
            h = float(overrides.get(p["id"], p["height"]))
            self.buildings.append(Building(p["id"], p.get("name", ""), h, ring, p.get("height_source", "estimated"),
                                           cx, cy, r, f["geometry"]["coordinates"][0]))
        self.by_id = {b.id: b for b in self.buildings}

        self.dem = None
        self._hz_cache = {}

    @classmethod
    def load(cls, overrides=None):
        c = cls(json.load(open(os.path.join(DATA, "buildings.geojson"))), overrides)
        dem_path = os.path.join(DATA, "dem.json")
        if os.path.exists(dem_path):
            c.dem = json.load(open(dem_path))
        return c

    # ---------- terrain (DEM) ----------
    def elevation(self, lon, lat):
        d = self.dem
        if not d:
            return 0.0
        fx = (lon - d["lon0"]) / d["step"]; fy = (lat - d["lat0"]) / d["step"]
        if fx < 0 or fy < 0 or fx >= d["nx"] - 1 or fy >= d["ny"] - 1:
            return None
        i, j = int(fx), int(fy); u, v = fx - i, fy - j
        e = d["elev"]; nx = d["nx"]
        a, b, c, dd = e[j * nx + i], e[j * nx + i + 1], e[(j + 1) * nx + i], e[(j + 1) * nx + i + 1]
        if None in (a, b, c, dd):
            return None
        return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + dd * u) * v

    def terrain_horizon(self, lon, lat, z=0.0):
        """72 obstacle-top altitudes (every 5 deg of azimuth) from the DEM, ignoring the first 300 m (buildings)."""
        if not self.dem:
            return None
        key = (round(lon, 4), round(lat, 4), round(z))
        if key in self._hz_cache:
            return self._hz_cache[key]
        e0 = self.elevation(lon, lat) or 0.0
        eye = e0 + z + 1.5
        out = []
        for k in range(72):
            az = math.radians(k * 5)
            best, dist = 0.0, 300.0
            while dist <= 9000:
                lo = lon + dist * math.sin(az) / self.m_lon
                la = lat + dist * math.cos(az) / M_LAT
                e = self.elevation(lo, la)
                if e is None:
                    break
                best = max(best, math.degrees(math.atan2(e - eye, dist)))
                dist += 100 if dist < 2000 else 200
            out.append(round(best, 2))
        self._hz_cache[key] = out
        return out

    @staticmethod
    def terrain_alt(profile, az):
        if not profile:
            return 0.0
        f = (az % 360) / 5.0
        i = int(f) % 72
        u = f - int(f)
        return profile[i] * (1 - u) + profile[(i + 1) % 72] * u

    def to_xy(self, lon, lat):
        return ((lon - self.lon0) * self.m_lon, (lat - self.lat0) * M_LAT)

    def to_lonlat(self, x, y):
        return (self.lon0 + x / self.m_lon, self.lat0 + y / M_LAT)

    # ---------- geometry ----------
    @staticmethod
    def _inside(x, y, ring):
        inside = False
        for i in range(len(ring) - 1):
            x1, y1 = ring[i]; x2, y2 = ring[i + 1]
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                inside = not inside
        return inside

    def building_at(self, lon, lat):
        x, y = self.to_xy(lon, lat)
        for b in self.buildings:
            if math.hypot(x - b.cx, y - b.cy) <= b.r and self._inside(x, y, b.ring):
                return b
        return None

    @staticmethod
    def _first_hit(px, py, ux, uy, ring):
        best = None
        for i in range(len(ring) - 1):
            ax, ay = ring[i]; bx, by = ring[i + 1]
            ex, ey = bx - ax, by - ay
            den = ux * ey - uy * ex
            if abs(den) < 1e-12:
                continue
            wx, wy = ax - px, ay - py
            t = (wx * ey - wy * ex) / den
            s = (wx * uy - wy * ux) / den
            if t > 1e-6 and 0 <= s <= 1 and (best is None or t < best):
                best = t
        return best

    def blocker(self, lon, lat, alt_deg, az_deg, skip_id=None, z=0.0):
        """Return (building, distance_m, ray_height_m) of the first building blocking the sun, or None."""
        if alt_deg <= 0:
            return ("horizon", 0.0, 0.0)
        x, y = self.to_xy(lon, lat)
        ux, uy = math.sin(math.radians(az_deg)), math.cos(math.radians(az_deg))
        tan_alt = math.tan(math.radians(alt_deg))
        hit = None
        for b in self.buildings:
            if b.id == skip_id:
                continue
            dx, dy = b.cx - x, b.cy - y
            along = dx * ux + dy * uy
            if along < -b.r:
                continue                       # building is behind the point
            perp = abs(dx * uy - dy * ux)
            if perp > b.r:
                continue                       # ray misses bounding circle
            if max(0.0, along - b.r) * tan_alt + z >= b.height:
                continue                       # too far to reach above the ray
            t = self._first_hit(x, y, ux, uy, b.ring)
            if t is None:
                continue
            if t * tan_alt + z < b.height and (hit is None or t < hit[1]):
                hit = (b, t, t * tan_alt + z)
        return hit

    def in_sun(self, lon, lat, alt_deg, az_deg, horizon=None, z=0.0, terrain=True):
        """True if direct sun reaches the point at height z (ignoring weather). horizon: fn(az)->min alt (deg)."""
        if alt_deg <= 0:
            return False
        if horizon is not None and alt_deg <= horizon(az_deg):
            return False
        if terrain and self.dem and alt_deg <= self.terrain_alt(self.terrain_horizon(lon, lat, z), az_deg):
            return False
        inside = self.building_at(lon, lat)
        return self.blocker(lon, lat, alt_deg, az_deg, skip_id=inside.id if inside else None, z=z) is None

    def shadow_polygons(self, alt_deg, az_deg):
        """Shadow of each building as lon/lat polygons (footprint swept along the shadow vector)."""
        if alt_deg <= 0:
            return []
        L = 1 / math.tan(math.radians(alt_deg))
        sx, sy = -math.sin(math.radians(az_deg)) * L, -math.cos(math.radians(az_deg)) * L
        polys = []
        for b in self.buildings:
            dx, dy = sx * b.height, sy * b.height
            for i in range(len(b.ring) - 1):
                (ax, ay), (bx, by) = b.ring[i], b.ring[i + 1]
                quad = [(ax, ay), (bx, by), (bx + dx, by + dy), (ax + dx, ay + dy), (ax, ay)]
                polys.append([list(self.to_lonlat(*p)) for p in quad])
        return polys


def horizon_fn(profile):
    """profile: list of [az_deg, alt_deg] obstacle-top points -> interpolating function."""
    if not profile:
        return None
    pts = sorted((float(a) % 360, float(h)) for a, h in profile)

    def f(az):
        az %= 360
        if len(pts) == 1:
            return pts[0][1] if abs(((az - pts[0][0] + 180) % 360) - 180) < 15 else 0.0
        for i in range(len(pts)):
            a1, h1 = pts[i]; a2, h2 = pts[(i + 1) % len(pts)]
            span = (a2 - a1) % 360 or 360
            off = (az - a1) % 360
            if off <= span:
                if span > 120:   # big gap = no observation -> open sky
                    return 0.0
                return h1 + (h2 - h1) * off / span
        return 0.0
    return f
