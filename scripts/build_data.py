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
        feats.append({"type": "Feature", "id": f"w{oid}",
                      "properties": {"id": f"w{oid}", "name": name or "", "type": btype, "height": h,
                                     "height_source": src, "osm_id": oid},
                      "geometry": {"type": "Polygon", "coordinates": [ring]}})
    fc = {"type": "FeatureCollection",
          "attribution": "Building footprints (c) OpenStreetMap contributors, ODbL",
          "features": feats}

    # Spots: open ground beside named buildings. South side = winter-sun side (N hemisphere),
    # north side = likely shade. Offsets in metres from the footprint edge.
    spots = []
    mlat = 110540.0
    for f in feats:
        p = f["properties"]
        if not p["name"]:
            continue
        ring = f["geometry"]["coordinates"][0]
        lons = [c[0] for c in ring]; lats = [c[1] for c in ring]
        clon = (min(lons) + max(lons)) / 2
        mlon = 111320.0 * math.cos(math.radians(sum(lats) / len(lats)))
        south = min(lats) - 18 / mlat
        north = max(lats) + 18 / mlat
        kind = "hostel" if "Hostel" in p["name"] else "campus"
        spots.append({"id": f"{p['id']}-S", "name": f"South lawn, {p['name']}", "lat": round(south, 6),
                      "lng": round(clon, 6), "kind": kind, "near": p["name"]})
        spots.append({"id": f"{p['id']}-N", "name": f"North side, {p['name']}", "lat": round(north, 6),
                      "lng": round(clon, 6), "kind": kind, "near": p["name"]})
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
