"""Nightly (EventBridge cron): compute tomorrow's + today's sun-hours heat map with learned heights -> S3."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sunspot import City, store
from sunspot.grid import sun_hours_grid

TZ = ZoneInfo("Asia/Kolkata")


def handler(event, _ctx):
    city = City.load(store.overrides(max_age=0))
    today = datetime.now(TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    done = []
    for d in (today, today + timedelta(days=1)):
        g = sun_hours_grid(city, d, cell_m=12, step_min=10)
        store.put_heatmap(d.strftime("%Y-%m-%d"), g)
        done.append(g["date"])
    return {"computed": done}
