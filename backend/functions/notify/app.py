"""Invoked by EventBridge Scheduler at the alert time: publish to SNS and mark the alert as fired."""
import json, os

import boto3

from sunspot import store

sns = boto3.client("sns")


def handler(event, _ctx):
    alert = event if isinstance(event, dict) else json.loads(event)
    msg = f"{alert.get('title', 'Sun alert')}\n{alert.get('body', '')}"
    if os.environ.get("TOPIC_ARN"):
        sns.publish(TopicArn=os.environ["TOPIC_ARN"], Subject="SunSpot: sun is coming"[:100], Message=msg,
                    MessageAttributes={"device": {"DataType": "String", "StringValue": alert.get("device", "anon")}})
    store.mark_alert(alert.get("device", "anon"), alert["id"], "fired")
    return {"ok": True}
