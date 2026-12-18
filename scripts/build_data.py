"""Build buildings.geojson + spots.json from the raw OSM extract.

Height rules (honest + documented):
  1. OSM `height` tag  -> source "osm_height"
  2. OSM `building:levels` * 3.3 m + 1.5 m parapet -> source "osm_levels"
  3. Type default (levels guess below) -> source "estimated"
Estimated heights are refined at runtime by the self-correction loop.

Run: python3 scripts/build_data.py  (writes to backend/engine/sunspot/data and frontend/public/data)
"""
import json, math, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "osm_buildings_iitg.json")
OUTS = [os.path.join(ROOT, "backend", "engine", "sunspot", "data"), os.path.join(ROOT, "frontend", "public", "data")]

# Team-reported (The Slayers, Dec 18 2026): campus buildings are ground + 3 floors.
TEAM_LEVELS = 4
EXTRA = os.path.join(ROOT, "data", "raw", "osm_extra_iitg.json")
TYPE_LEVELS = {"dormitory": 4, "residential": 4, "university": 4, "office": 4, "hotel": 3,
               "hospital": 2, "retail": 1, "industrial": 2, "yes": 2}


def height_of(btype, levels, height):
    try:
        if height:
            return round(float(str(height).replace("m", "").strip()), 1), "osm_height"
    except ValueError:
        pass
    try:
        if levels:
            return round(float(levels) * 3.3 + 1.5, 1), "osm_levels"
    except ValueError:
        pass
    lv = TYPE_LEVELS.get(btype, 2)
    return round(lv * 3.3 + 1.5, 1), "estimated"


def inside(x, y, ring):
    ins = False
    for i in range(len(ring) - 1):
        (x1, y1), (x2, y2) = ring[i], ring[i + 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            ins = not ins
    return ins


def main(raw_path=RAW):
    raw = json.load(open(raw_path))
    lon0, lat0 = raw["origin"]
    sc = raw["scale"]
    feats = []
    for oid, btype, name, levels, height, coords in raw["elements"]:
        ring = [[round(lon0 + dx * sc, 7), round(lat0 + dy * sc, 7)] for dx, dy in coords]
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        h, src = height_of(btype, levels, height)
        if name and src != "osm_height":
            h, src = round(TEAM_LEVELS * 3.3 + 1.5, 1), "team_reported"
        feats.append({"type": "Feature", "id": f"w{oid}",
                      "properties": {"id": f"w{oid}", "name": name or "", "type": btype, "height": h,
                                     "height_source": src, "osm_id": oid},
                      "geometry": {"type": "Polygon", "coordinates": [ring]}})
    fc = {"type": "FeatureCollection",
          "attribution": "Building footprints (c) OpenStreetMap contributors, ODbL",
          "features": feats}

    extra = json.load(open(EXTRA)) if os.path.exists(EXTRA) else {"buildings": [], "places": []}
    for b in extra["buildings"]:
        ring = b["ring"] if b["ring"][0] == b["ring"][-1] else b["ring"] + [b["ring"][0]]
        feats.append({"type": "Feature", "id": b["id"], "properties": {"id": b["id"], "name": b["name"], "type": b["type"],
                      "height": round(TEAM_LEVELS * 3.3 + 1.5, 1), "height_source": "team_reported", "osm_id": b.get("osm_id")},
                      "geometry": {"type": "Polygon", "coordinates": [ring]}})

    # ---- spots ----
    lat0 = sum(c[1] for f in feats for c in f["geometry"]["coordinates"][0]) / sum(len(f["geometry"]["coordinates"][0]) for f in feats)
    mlat, mlon = 110540.0, 111320.0 * math.cos(math.radians(lat0))
    spots = []

    def edge_point(ring, cx, cy, dy_sign):
        """Walk from the centroid north/south until leaving the footprint, then 1.5 m more (balcony line)."""
        loc = [((lo - cx) * mlon, (la - cy) * mlat) for lo, la in ring]
        y = 0.0
        while inside(0.0, y, loc) and abs(y) < 400:
            y += dy_sign * 0.5
        y += dy_sign * 1.5
        return round(cy + y / mlat, 6), round(cx, 6)

    for f in feats:
        p = f["properties"]
        if "Hostel" not in p["name"]:
            continue
        ring = f["geometry"]["coordinates"][0]
        lons = [c[0] for c in ring]; lats = [c[1] for c in ring]
        cx, cy = (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2
        hostel = p["name"].replace(" Hostel", "")
        s_lat, s_lng = edge_point(ring, cx, cy, -1)
        n_lat, n_lng = edge_point(ring, cx, cy, +1)
        for fl in (1, 2, 3):
            z = round(fl * 3.3 + 1.2, 1)
            spots.append({"id": f"{p['id']}-S{fl}", "name": f"{hostel} balcony, south side, floor {fl}", "lat": s_lat, "lng": s_lng,
                          "kind": "balcony", "near": p["name"], "floor": fl, "facing": "S", "z": z})
            spots.append({"id": f"{p['id']}-N{fl}", "name": f"{hostel} balcony, north side, floor {fl}", "lat": n_lat, "lng": n_lng,
                          "kind": "balcony", "near": p["name"], "floor": fl, "facing": "N", "z": z})
        south_lawn = round(s_lat - 18 / mlat, 6)
        spots.append({"id": f"{p['id']}-L", "name": f"South lawn, {p['name']}", "lat": south_lawn, "lng": s_lng,
                      "kind": "open", "near": p["name"], "floor": 0, "z": 0})
    for pl in extra["places"]:
        spots.append({**pl, "floor": 0, "z": 0})
    lats = [c[1] for f in feats for c in f["geometry"]["coordinates"][0]]
    lons = [c[0] for f in feats for c in f["geometry"]["coordinates"][0]]
    meta = {"campus": "IIT Guwahati", "center": [round((min(lons) + max(lons)) / 2, 6), round((min(lats) + max(lats)) / 2, 6)],
            "bbox": [min(lons) - 0.002, min(lats) - 0.002, max(lons) + 0.002, max(lats) + 0.002],
            "timezone": "Asia/Kolkata", "buildings": len(feats)}
    for out in OUTS:
        os.makedirs(out, exist_ok=True)
        json.dump(fc, open(os.path.join(out, "buildings.geojson"), "w"), separators=(",", ":"))
        json.dump(spots, open(os.path.join(out, "spots.json"), "w"), indent=1)
        json.dump(meta, open(os.path.join(out, "campus.json"), "w"), indent=1)
    print(f"{len(feats)} buildings, {len(spots)} spots, meta={meta}")


if __name__ == "__main__":
    main(*(sys.argv[1:2]))
