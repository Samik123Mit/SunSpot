"""Signed-in user data (Cognito JWT checked by API Gateway). Single-table DynamoDB: PK=USER#<sub>."""
import base64, json, os
from decimal import Decimal
import boto3
from boto3.dynamodb.conditions import Key

T = boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])
PROFILE_FIELDS = {"goal", "home", "name", "units"}
SESSION_FIELDS = {"id", "date", "start", "end", "place", "lat", "lng", "directMin", "outdoorMin", "energyWh", "uvMin", "source"}


def _resp(code, body):
    return {"statusCode": code, "headers": {"content-type": "application/json"},
            "body": json.dumps(body, default=lambda o: float(o) if isinstance(o, Decimal) else str(o))}


def _body(e):
    raw = e.get("body") or "{}"
    if e.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode()
    return json.loads(raw, parse_float=Decimal)


def handler(event, _ctx):
    claims = event["requestContext"]["authorizer"]["jwt"]["claims"]
    pk = f"USER#{claims['sub']}"
    route = event["routeKey"]
    if route == "GET /me":
        items, kw = [], {"KeyConditionExpression": Key("PK").eq(pk)}
        while True:
            r = T.query(**kw)
            items += r["Items"]
            if "LastEvaluatedKey" not in r:
                break
            kw["ExclusiveStartKey"] = r["LastEvaluatedKey"]
        prof = next((i for i in items if i["SK"] == "PROFILE"), {})
        sess = [{k: v for k, v in i.items() if k in SESSION_FIELDS} for i in items if i["SK"].startswith("SESSION#")]
        return _resp(200, {"email": claims.get("email"), "profile": {k: v for k, v in prof.items() if k in PROFILE_FIELDS}, "sessions": sess})
    if route == "PUT /me":
        b = {k: v for k, v in _body(event).items() if k in PROFILE_FIELDS}
        T.put_item(Item={"PK": pk, "SK": "PROFILE", "email": claims.get("email"), **b})
        return _resp(200, {"ok": True})
    if route == "POST /me/sessions":
        b = {k: v for k, v in _body(event).items() if k in SESSION_FIELDS and v is not None}
        if not b.get("id") or not b.get("start"):
            return _resp(400, {"error": "id and start required"})
        T.put_item(Item={"PK": pk, "SK": f"SESSION#{b['start']}#{b['id']}", **b})
        return _resp(200, {"ok": True})
    if route == "DELETE /me":
        r = T.query(KeyConditionExpression=Key("PK").eq(pk), ProjectionExpression="PK, SK")
        with T.batch_writer() as w:
            for i in r["Items"]:
                w.delete_item(Key={"PK": i["PK"], "SK": i["SK"]})
        return _resp(200, {"deleted": len(r["Items"])})
    return _resp(404, {"error": route})
