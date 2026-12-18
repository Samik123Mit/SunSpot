"""SunSpot assistant: Strands Agents (AWS open source) + Amazon Bedrock, with geometry tools.

Returns the reply plus a tool trace (shown in the UI) and actions (alerts scheduled).
If Bedrock is unavailable the rule-based planner answers, so the demo never dead-ends.
"""
import base64, json, logging, os
from datetime import datetime
from zoneinfo import ZoneInfo

from strands import Agent, tool
from strands.models import BedrockModel

from sunspot import tools as T

TZ = ZoneInfo("Asia/Kolkata")
log = logging.getLogger()
log.setLevel(logging.INFO)
MODEL_ID = os.environ.get("MODEL_ID", "us.amazon.nova-pro-v1:0")
MODEL_REGION = os.environ.get("MODEL_REGION") or os.environ.get("AWS_REGION", "us-east-1")

SYSTEM = """You are SunSpot, a winter sunlight assistant for a campus in India (times are IST).
You plan real-world sun time using tools that ray-cast the sun against 2.5D building models and weather.
Rules:
- Always call tools for facts about sun, shade, spots or weather. Never invent times or places.
- Prefer concrete answers: place, time window, walking minutes. Keep replies under 90 words, plain text, short lines.
- 'Sun windows' already account for building shadows, any saved horizon scan, and fog/cloud forecast (direct sun = DNI >= 120 W/m2).
- If the user wants a reminder/notification, call schedule_sun_alert ~10 minutes before the window starts.
- Campus buildings are ground + 3 floors; terrain (surrounding hills) is included from elevation data.
- Health: you may say sunlight and UVB support vitamin D synthesis in general, but never diagnose, dose, or promise outcomes. Mention sun protection when UV is high.
- If data is missing or a spot was never scanned, say so and suggest using Scan or reporting sunny/shady."""


def build_agent(ctx: T.Ctx):
    @tool
    def get_sun_windows(place: str = "me", date: str = "today") -> dict:
        """Direct-sun time windows for a place on a date.

        Args:
            place: 'me', a saved spot name (e.g. 'my balcony'), a hostel balcony like 'Lohit balcony south side floor 2', or a campus place.
            date: 'today', 'tomorrow' or YYYY-MM-DD.
        """
        return T.get_sun_windows(ctx, place, date)

    @tool
    def find_sunny_spots(start_time: str = "", end_time: str = "", max_walk_min: int = 15, date: str = "today") -> list:
        """Rank open outdoor spots near the user by direct-sun minutes in a time window, penalised by walking time.

        Args:
            start_time: HH:MM 24h IST, empty = now.
            end_time: HH:MM 24h IST, empty = start + 2h.
            max_walk_min: maximum walking time in minutes.
            date: 'today', 'tomorrow' or YYYY-MM-DD.
        """
        return T.find_sunny_spots(ctx, start_time, end_time, max_walk_min, date)

    @tool
    def weather_outlook(date: str = "today") -> dict:
        """Hourly sunshine (fog/cloud aware), cloud cover, visibility, temperature and UV for a date.

        Args:
            date: 'today', 'tomorrow' or YYYY-MM-DD.
        """
        return T.weather_outlook(ctx, date)

    @tool
    def compare_balconies(hostel: str, date: str = "today") -> list:
        """Direct-sun minutes, windows and drying score for every balcony (south/north side, floors 1-3) of a hostel.
        Use for clothes-drying or 'which side of my hostel gets sun' questions.

        Args:
            hostel: hostel name, e.g. 'Lohit'.
            date: 'today', 'tomorrow' or YYYY-MM-DD.
        """
        return T.compare_balconies(ctx, hostel, date)

    @tool
    def list_my_spots() -> list:
        """The user's saved spots (e.g. balcony, room window) including whether a horizon scan exists."""
        return T.list_my_spots(ctx)

    @tool
    def schedule_sun_alert(at_time: str, title: str, body: str, place: str = "me", date: str = "today") -> dict:
        """Schedule a push/email notification (EventBridge Scheduler -> SNS).

        Args:
            at_time: HH:MM 24h IST when to notify.
            title: short title, e.g. 'Sun on your balcony in 10 min'.
            body: one sentence with the window and place.
            place: place the alert is about.
            date: 'today', 'tomorrow' or YYYY-MM-DD.
        """
        return T.schedule_sun_alert(ctx, at_time, title, body, place, date)

    model = BedrockModel(model_id=MODEL_ID, region_name=MODEL_REGION, temperature=0.2, max_tokens=700)
    return Agent(model=model, system_prompt=SYSTEM, callback_handler=None,
                 tools=[get_sun_windows, find_sunny_spots, weather_outlook, compare_balconies, list_my_spots, schedule_sun_alert])


def _resp(code, body):
    return {"statusCode": code, "headers": {"content-type": "application/json"}, "body": json.dumps(body, default=str)}


def handler(event, _ctx):
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode()
    b = json.loads(raw)
    msg = (b.get("message") or "").strip()[:500]
    if not msg:
        return _resp(400, {"error": "message required"})
    ctx = T.Ctx(b.get("deviceId", "anon"), float(b.get("lat", 26.1925)), float(b.get("lng", 91.6965)))
    prompt = (f"Now: {ctx.now:%A %Y-%m-%d %H:%M} IST. User location: {ctx.lat:.5f},{ctx.lng:.5f}.\n"
              f"User: {msg}")
    engine = "bedrock"
    try:
        agent = build_agent(ctx)
        for turn in (b.get("history") or [])[-6:]:
            if turn.get("role") in ("user", "assistant") and turn.get("text"):
                agent.messages.append({"role": turn["role"], "content": [{"text": turn["text"][:600]}]})
        reply = str(agent(prompt)).strip()
    except Exception as e:  # Bedrock access / throttling -> deterministic planner
        log.exception("agent failed, using fallback")
        engine = f"fallback ({type(e).__name__})"
        reply = T.fallback_answer(ctx, msg)
    log.info(json.dumps({"metric": "agent", "engine": engine, "tools": [t["tool"] for t in ctx.trace]}))
    return _resp(200, {"reply": reply, "trace": ctx.trace, "actions": ctx.actions, "places": ctx.places,
                       "engine": engine, "model": MODEL_ID})
