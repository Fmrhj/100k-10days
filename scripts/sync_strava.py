#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Pull runs from Strava (plus Berlin weather) and write data.json.

Env vars (GitHub Actions secrets):
  STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET
  STRAVA_REFRESH_TOKEN_<ID>   e.g. STRAVA_REFRESH_TOKEN_A for athlete "a"

Athletes without a token are skipped. Standard library only.
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

RUN_TYPES = {"Run", "TrailRun", "VirtualRun"}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data.json")


def http_json(url, params=None, data=None, token=None):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    req = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code} from {url.split('?')[0]}: {e.read().decode()[:500]}")


def access_token(refresh_token):
    body = urllib.parse.urlencode({
        "client_id": os.environ["STRAVA_CLIENT_ID"],
        "client_secret": os.environ["STRAVA_CLIENT_SECRET"],
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
    }).encode()
    return http_json("https://www.strava.com/oauth/token", data=body)["access_token"]


def fetch_runs(token, athlete, after, before, prefix):
    # shortcut: one page of 200 (Strava's max) and no paging, plenty for 10 days; page if the window grows.
    acts = http_json("https://www.strava.com/api/v3/athlete/activities", token=token, params={
        "after": int(after.timestamp()), "before": int(before.timestamp()), "per_page": 200})
    runs = [a for a in acts
            if (a.get("sport_type") or a.get("type")) in RUN_TYPES
            and a.get("name", "").strip().lower().startswith(prefix)]
    # One run per day: the last created (highest id) wins; earlier ones are duplicates or tests.
    latest = {a["start_date_local"][:10]: a for a in sorted(runs, key=lambda a: a["id"])}

    out = []
    for date, a in latest.items():
        # The list endpoint has no description, so fetch details for kept runs only.
        desc = (http_json(f"https://www.strava.com/api/v3/activities/{a['id']}", token=token)
                .get("description") or "").strip()
        run = {"id": a["id"], "athlete": athlete, "date": date,
               "time": a["start_date_local"][11:16],  # local start "HH:MM"
               "km": round(a["distance"] / 1000, 2), "name": a.get("name", "Run")}
        if desc:
            run["description"] = desc
        out.append(run)
    return out


def fetch_weather(start, days):
    """Berlin-Neukölln weather from Open-Meteo (no key), or {} on error:
    {date: {code, tmax, tmin, hours: {"HH": {code, temp}}}}."""
    end = (datetime.strptime(start, "%Y-%m-%d") + timedelta(days=days - 1)).strftime("%Y-%m-%d")
    try:
        w = http_json("https://api.open-meteo.com/v1/forecast", params={
            "latitude": 52.48, "longitude": 13.435, "timezone": "Europe/Berlin",  # Berlin-Neukölln
            "daily": "weather_code,temperature_2m_max,temperature_2m_min",
            "hourly": "weather_code,temperature_2m",
            "start_date": start, "end_date": end})
        d, h = w["daily"], w["hourly"]
    except Exception as e:  # weather must never block the run sync
        print(f"Weather fetch failed, keeping previous weather: {e}", file=sys.stderr)
        return {}
    out = {day: {"code": c, "tmax": round(hi), "tmin": round(lo), "hours": {}}
           for day, c, hi, lo in zip(d["time"], d["weather_code"],
                                     d["temperature_2m_max"], d["temperature_2m_min"])
           if None not in (c, hi, lo)}
    for t, c, temp in zip(h["time"], h["weather_code"], h["temperature_2m"]):  # t = "YYYY-MM-DDTHH:00"
        if t[:10] in out and None not in (c, temp):
            out[t[:10]]["hours"][t[11:13]] = {"code": c, "temp": round(temp)}
    return out


def main():
    with open(os.path.join(ROOT, "manual.json")) as f:
        cfg = json.load(f)
    ch = cfg["challenge"]
    start = datetime.strptime(ch["start"], "%Y-%m-%d").replace(tzinfo=timezone.utc)
    # Pad a day each side for local-time edges; the frontend filters the exact window.
    after, before = start - timedelta(days=1), start + timedelta(days=ch["days"] + 1)
    prefix = ch.get("strava_title_prefix", "").strip().lower()

    runs, synced = [], 0
    for aid in cfg["athletes"]:
        rt = os.environ.get(f"STRAVA_REFRESH_TOKEN_{aid.upper()}")
        if not rt:
            print(f"No refresh token for athlete '{aid}', skipping", file=sys.stderr)
            continue
        got = fetch_runs(access_token(rt), aid, after, before, prefix)
        print(f"{aid}: {len(got)} runs")
        runs += got
        synced += 1
    if not synced:
        sys.exit("No athlete could be synced (missing tokens); leaving data.json untouched.")
    runs.sort(key=lambda r: (r["date"], r["id"]))

    try:
        with open(DATA) as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {}
    weather = fetch_weather(ch["start"], ch["days"]) or old.get("weather", {})
    if old.get("runs") == runs and old.get("weather", {}) == weather:
        print("No changes.")
        return
    with open(DATA, "w") as f:
        json.dump({"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                   "runs": runs, "weather": weather}, f, indent=2)
        f.write("\n")
    print("data.json updated.")


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as e:
        sys.exit(str(e))
