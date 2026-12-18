"""Re-fetch building footprints for any campus/bbox from OpenStreetMap (Overpass).

Usage: python3 scripts/fetch_osm.py S W N E   (default: IIT Guwahati)
Then:  python3 scripts/build_data.py
"""
import json, sys, urllib.parse, urllib.request

MIRRORS = ["https://overpass-api.de/api/interpreter",
           "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
           "https://overpass.kumi.systems/api/interpreter"]


def main():
    s, w, n, e = (float(x) for x in (sys.argv[1:5] or [26.176, 91.676, 26.206, 91.706]))
    q = f"[out:json][timeout:90];(way[\"building\"]({s},{w},{n},{e}););out tags geom;"
    data = urllib.parse.urlencode({"data": q}).encode()
    for url in MIRRORS:
        try:
            j = json.load(urllib.request.urlopen(url, data=data, timeout=120))
            break
        except Exception as ex:  # try next mirror
            print("mirror failed", url, ex)
    else:
        sys.exit("all Overpass mirrors failed")
    els = []
    for el in j["elements"]:
        if el.get("type") != "way" or "geometry" not in el:
            continue
        t = el.get("tags", {})
        els.append([el["id"], t.get("building", ""), t.get("name", ""), t.get("building:levels", ""), t.get("height", ""),
                    [[round((p["lon"] - w) * 1e6), round((p["lat"] - s) * 1e6)] for p in el["geometry"]]])
    out = {"source": f"OpenStreetMap contributors (ODbL), Overpass way[building]({s},{w},{n},{e})",
           "origin": [w, s], "scale": 1e-6, "elements": els}
    json.dump(out, open("data/raw/osm_buildings_iitg.json", "w"))
    print(len(els), "buildings saved")


if __name__ == "__main__":
    main()
