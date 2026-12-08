#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Pull runs from Strava for each athlete in manual.json and write data.json.

Env vars (GitHub Actions secrets):
  STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET
  STRAVA_REFRESH_TOKEN_<ID>   e.g. STRAVA_REFRESH_TOKEN_A for athlete "a"

Athlete ids come from manual.json ("a", "b"). Standard library only.
"""
import json
import os
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

RUN_TYPES = {"Run", "TrailRun", "VirtualRun"}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def http_json(url, data=None, headers=None):
    req = urllib.request.Request(url, data=data, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"HTTP {e.code} from {url.split('?')[0]}: {e.read().decode()[:500]}")


def access_token(refresh_token):
    body = urllib.parse.urlencode({
        "client_id": os.environ["STRAVA_CLIENT_ID"],
        "client_secret": os.environ["STRAVA_CLIENT_SECRET"],
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
    }).encode()
    return http_json("https://www.strava.com/oauth/token", data=body)["access_token"]


def fetch_runs(token, athlete, after, before, prefix=""):
    runs, page = [], 1
    while True:
        qs = urllib.parse.urlencode(
            {"after": int(after.timestamp()), "before": int(before.timestamp()),
             "per_page": 100, "page": page})
        acts = http_json(f"https://www.strava.com/api/v3/athlete/activities?{qs}",
                         headers={"Authorization": f"Bearer {token}"})
        for a in acts:
            if (a.get("sport_type") or a.get("type")) not in RUN_TYPES:
                continue
            if prefix and not a.get("name", "").strip().lower().startswith(prefix):
                continue
            runs.append({
                "id": a["id"],
                "athlete": athlete,
                "date": a["start_date_local"][:10],
                "km": round(a["distance"] / 1000, 2),
                "name": a.get("name", "Run"),
            })
        if len(acts) < 100:
            break
        page += 1

    # One run per day: keep the last created one (highest Strava id). Earlier
    # ones with the same title are treated as duplicates or test uploads.
    latest = {}
    for r in runs:
        if r["date"] not in latest or r["id"] > latest[r["date"]]["id"]:
            latest[r["date"]] = r

    # The list endpoint has no description, so fetch details for the kept runs
    # only (one request per run).
    for r in latest.values():
        detail = http_json(f"https://www.strava.com/api/v3/activities/{r['id']}",
                           headers={"Authorization": f"Bearer {token}"})
        desc = (detail.get("description") or "").strip()
        if desc:
            r["description"] = desc
    return list(latest.values())


def main():
    with open(os.path.join(ROOT, "manual.json")) as f:
        cfg = json.load(f)
    ch = cfg["challenge"]
    start = datetime.strptime(ch["start"], "%Y-%m-%d").replace(tzinfo=timezone.utc)
    # Pad a day each side so local-time dates near the edges are not missed;
    # the frontend filters to the exact window.
    after = start - timedelta(days=1)
    before = start + timedelta(days=ch["days"] + 1)

    # Only activities whose title starts with this count (case-insensitive).
    prefix = ch.get("strava_title_prefix", "").strip().lower()

    all_runs = []
    synced = 0
    for aid in cfg["athletes"]:
        rt = os.environ.get(f"STRAVA_REFRESH_TOKEN_{aid.upper()}")
        if not rt:
            print(f"No refresh token for athlete '{aid}', skipping", file=sys.stderr)
            continue
        token = access_token(rt)
        synced += 1
        runs = fetch_runs(token, aid, after, before, prefix)
        print(f"{aid}: {len(runs)} runs")
        all_runs.extend(runs)

    if not synced:
        sys.exit("No athlete could be synced (missing tokens); leaving data.json untouched.")

    all_runs.sort(key=lambda r: (r["date"], r["id"]))
    path = os.path.join(ROOT, "data.json")
    try:
        with open(path) as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {}
    if old.get("runs") == all_runs:
        print("No changes.")
        return
    out = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "runs": all_runs}
    with open(path, "w") as f:
        json.dump(out, f, indent=2)
        f.write("\n")
    print("data.json updated.")


if __name__ == "__main__":
    main()
