"""SunSpot REST API (API Gateway HTTP API -> Lambda). Engine comes from the shared layer."""
import base64, json, logging
from datetime import datetime
from zoneinfo import ZoneInfo

from sunspot import City, Weather, fetch_weather, sun_report, apply_report, store

TZ = ZoneInfo("Asia/Kolkata")
log = logging.getLogger()
log.setLevel(logging.INFO)


def _resp(code, body):
    return {"statusCode": code, "headers": {"content-type": "application/json"}, "body": json.dumps(body, default=str)}


def _body(event):
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode()
    return json.loads(raw)


def handler(event, _ctx):
    method = event["requestContext"]["http"]["method"]
    path = event.get("rawPath", "/")
    q = event.get("queryStringParameters") or {}
    try:
        if path == "/health":
            return _resp(200, {"ok": True, "time": datetime.now(TZ).isoformat()})

        if path == "/buildings" and method == "GET":
            return _resp(200, {"overrides": store.overrides(max_age=0)})

        if path == "/buildings/reset" and method == "POST":
            return _resp(200, {"reset": store.reset_heights()})

        if path == "/sun" and method == "GET":
            lat, lng = float(q["lat"]), float(q["lng"])
            hz = json.loads(q["horizon"]) if q.get("horizon") else None
            city = City.load(store.overrides())
            return _resp(200, sun_report(city, lat, lng, q.get("date"), Weather(fetch_weather(lat, lng)), hz, float(q.get("z", 0))))

        if path == "/reports" and method == "POST":
            b = _body(event)
            when = datetime.fromisoformat(b["time"]) if b.get("time") else datetime.now(TZ)
            if when.tzinfo is None:
                when = when.replace(tzinfo=TZ)
            city = City.load(store.overrides(max_age=0))
            res = apply_report(city, float(b["lng"]), float(b["lat"]), when, b["observed"], float(b.get("z", 0)))
            ch = res.get("change") or {}
            if ch.get("type") == "height":
                store.save_height(ch["building_id"], ch["new_height"], ch["old_height"])
            store.save_report({"device": b.get("deviceId", "anon"), "lat": b["lat"], "lng": b["lng"],
                               "time": when.isoformat(), "kind": b.get("kind", "report"), **res})
            log.info(json.dumps({"metric": "report", "agree": res["agree"], "change": ch.get("type")}))
            return _resp(200, res)

        if path == "/reports" and method == "GET":
            date = q.get("date") or datetime.now(TZ).strftime("%Y-%m-%d")
            items = store.list_reports(date)
            n = len(items)
            agree = sum(1 for i in items if i.get("agree"))
            return _resp(200, {"date": date, "count": n, "agreement": round(agree / n, 3) if n else None, "items": items})

        if path == "/spots":
            if method == "POST":
                b = _body(event)
                return _resp(200, store.save_spot(b.get("deviceId", "anon"), b["spot"]))
            return _resp(200, store.list_spots(q.get("deviceId")))

        if path == "/alerts":
            if method == "POST":
                b = _body(event)
                a = store.create_alert(b.get("deviceId", "anon"), b["at"], b["title"], b.get("body", ""), b.get("lat"), b.get("lng"))
                return _resp(200, a)
            return _resp(200, store.list_alerts(q.get("deviceId")))

        if path == "/heatmap":
            date = q.get("date") or datetime.now(TZ).strftime("%Y-%m-%d")
            g = store.get_heatmap(date)
            return _resp(200 if g else 404, g or {"error": "not precomputed", "date": date})

        return _resp(404, {"error": f"no route {method} {path}"})
    except KeyError as e:
        return _resp(400, {"error": f"missing {e}"})
    except Exception as e:  # surface errors to the client, full trace in CloudWatch
        log.exception("api error")
        return _resp(500, {"error": str(e)})
