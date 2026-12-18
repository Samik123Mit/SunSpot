"""DynamoDB single-table + S3 + EventBridge Scheduler helpers.

Table layout (PK / SK):
  BUILDING            / <building_id>          height override learned from reports
  REPORT#<yyyy-mm-dd> / <iso>#<uuid>           sunny/shady observations (+ prediction, correction)
  DEVICE#<device>     / ALERT#<id>             scheduled sun alerts
  DEVICE#<device>     / SPOT#<id>              saved spots (balcony + horizon profile)
"""
import json, os, time, uuid
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import boto3
from boto3.dynamodb.conditions import Key

TZ = ZoneInfo("Asia/Kolkata")
TABLE = os.environ.get("TABLE_NAME", "")
BUCKET = os.environ.get("BUCKET_NAME", "")
_ddb = boto3.resource("dynamodb") if TABLE else None
_tbl = _ddb.Table(TABLE) if TABLE else None
_s3 = boto3.client("s3") if BUCKET else None
_sched = None
_cache = {"overrides": (0, {})}


def _dec(o):
    return json.loads(json.dumps(o), parse_float=Decimal)


def _plain(o):
    if isinstance(o, list):
        return [_plain(x) for x in o]
    if isinstance(o, dict):
        return {k: _plain(v) for k, v in o.items()}
    if isinstance(o, Decimal):
        return int(o) if o == int(o) else float(o)
    return o


# ---------- building heights ----------
def overrides(max_age=20):
    ts, data = _cache["overrides"]
    if _tbl is None or time.time() - ts < max_age:
        return data
    items = _tbl.query(KeyConditionExpression=Key("PK").eq("BUILDING"))["Items"]
    data = {i["SK"]: float(i["height"]) for i in items}
    _cache["overrides"] = (time.time(), data)
    return data


def save_height(building_id, height, old):
    if _tbl is None:
        return
    _tbl.update_item(Key={"PK": "BUILDING", "SK": building_id},
                     UpdateExpression="SET height=:h, updated=:u, original=if_not_exists(original,:o) ADD reports :one",
                     ExpressionAttributeValues=_dec({":h": height, ":u": datetime.now(TZ).isoformat(), ":o": old, ":one": 1}))
    ts, data = _cache["overrides"]
    data[building_id] = height


def reset_heights():
    if _tbl is None:
        return 0
    items = _tbl.query(KeyConditionExpression=Key("PK").eq("BUILDING"))["Items"]
    for i in items:
        _tbl.delete_item(Key={"PK": "BUILDING", "SK": i["SK"]})
    _cache["overrides"] = (0, {})
    return len(items)


# ---------- reports / validation ----------
def save_report(rep: dict):
    if _tbl is None:
        return rep
    now = datetime.now(TZ)
    rid = str(uuid.uuid4())[:8]
    item = {"PK": f"REPORT#{now:%Y-%m-%d}", "SK": f"{now.isoformat()}#{rid}", **rep,
            "expires": int(time.time()) + 90 * 86400}
    _tbl.put_item(Item=_dec(item))
    return rep


def list_reports(date_str):
    if _tbl is None:
        return []
    items = _tbl.query(KeyConditionExpression=Key("PK").eq(f"REPORT#{date_str}"))["Items"]
    return _plain(items)


# ---------- spots ----------
def save_spot(device, spot):
    spot = {**spot, "id": spot.get("id") or str(uuid.uuid4())[:8]}
    if _tbl is not None:
        _tbl.put_item(Item=_dec({"PK": f"DEVICE#{device}", "SK": f"SPOT#{spot['id']}", **spot}))
    return spot


def list_spots(device):
    if _tbl is None or not device:
        return []
    items = _tbl.query(KeyConditionExpression=Key("PK").eq(f"DEVICE#{device}") & Key("SK").begins_with("SPOT#"))["Items"]
    return [{k: v for k, v in i.items() if k not in ("PK", "SK")} for i in _plain(items)]


# ---------- alerts (EventBridge Scheduler -> Notify Lambda -> SNS) ----------
def create_alert(device, at_local_iso, title, body, lat=None, lng=None):
    aid = str(uuid.uuid4())[:8]
    at = datetime.fromisoformat(at_local_iso)
    if at.tzinfo is None:
        at = at.replace(tzinfo=TZ)
    at = at.astimezone(TZ)
    alert = {"id": aid, "device": device, "at": at.isoformat(), "title": title, "body": body,
             "lat": lat, "lng": lng, "status": "scheduled"}
    role, target = os.environ.get("SCHEDULER_ROLE_ARN"), os.environ.get("NOTIFY_FN_ARN")
    if role and target:
        global _sched
        _sched = _sched or boto3.client("scheduler")
        _sched.create_schedule(
            Name=f"sunspot-{device[:20]}-{aid}", GroupName=os.environ.get("SCHEDULE_GROUP", "default"),
            ScheduleExpression=f"at({at.strftime('%Y-%m-%dT%H:%M:%S')})", ScheduleExpressionTimezone="Asia/Kolkata",
            FlexibleTimeWindow={"Mode": "OFF"}, ActionAfterCompletion="DELETE",
            Target={"Arn": target, "RoleArn": role, "Input": json.dumps(alert)})
    if _tbl is not None:
        _tbl.put_item(Item=_dec({"PK": f"DEVICE#{device}", "SK": f"ALERT#{aid}", **alert,
                                 "expires": int(time.time()) + 7 * 86400}))
    return alert


def list_alerts(device):
    if _tbl is None or not device:
        return []
    items = _tbl.query(KeyConditionExpression=Key("PK").eq(f"DEVICE#{device}") & Key("SK").begins_with("ALERT#"))["Items"]
    return sorted([{k: v for k, v in i.items() if k not in ("PK", "SK", "expires")} for i in _plain(items)],
                  key=lambda a: a["at"])


def mark_alert(device, aid, status):
    if _tbl is not None:
        _tbl.update_item(Key={"PK": f"DEVICE#{device}", "SK": f"ALERT#{aid}"},
                         UpdateExpression="SET #s=:s", ExpressionAttributeNames={"#s": "status"},
                         ExpressionAttributeValues={":s": status})


# ---------- heat map ----------
def put_heatmap(date_str, grid):
    if _s3:
        _s3.put_object(Bucket=BUCKET, Key=f"heatmap/{date_str}.json", Body=json.dumps(grid).encode(),
                       ContentType="application/json")


def get_heatmap(date_str):
    if not _s3:
        return None
    try:
        return json.loads(_s3.get_object(Bucket=BUCKET, Key=f"heatmap/{date_str}.json")["Body"].read())
    except Exception:
        return None
