# 100 KM in 10 DAYS

Static retro site. No build step.

## Run locally
`fetch()` needs http, so don't open index.html directly:

    uv run python -m http.server 8000

Test the Strava sync locally (writes data.json, so use real secrets or expect it to exit early):

    cp .env.example .env   # then fill in the values; .env is git-ignored
    uv run --env-file .env scripts/sync_strava.py

## Edit
- Rieke's runs (no Strava): add one line per run to `runs` in `manual.json`, e.g.
  `{ "athlete": "b", "date": "2026-12-09", "km": 12.5, "name": "Run" }`. Dates must fall inside the challenge window. Manual runs are not deduplicated, so one line per run.
- Bar order: `"order": ["b", "a", "together"]` in `manual.json` sets the order of all bars, top to bottom. `together` is the combined bar; leave it out to keep it on top.
- `manual.json`: challenge dates, names, face image paths, donation text, ticker, and hand-added runs (`athlete` is `a` or `b`).
- `data.json`: written by the GitHub Action. Don't edit by hand.
- Faces live in `faces/` (any square image works best); set the path per athlete in manual.json.
- Runs from both files are summed. Don't add a manual run that is also on Strava.

## Deploy
Settings > Pages > deploy from branch `main`, folder `/ (root)`.

## Strava sync setup
1. Create an app at https://www.strava.com/settings/api (callback domain `localhost`). Note Client ID and Secret.
2. For each athlete, open in a browser (logged in as that athlete):
   `https://www.strava.com/oauth/authorize?client_id=ID&response_type=code&redirect_uri=http://localhost&approval_prompt=force&scope=activity:read_all`
   Copy the `code` from the failed redirect URL, then exchange it:
   `curl -X POST https://www.strava.com/oauth/token -d client_id=ID -d client_secret=SECRET -d code=CODE -d grant_type=authorization_code`
   Keep the `refresh_token` from the response. (Use `scope=activity:read` if private activities should be ignored.)
3. Repo Settings > Secrets and variables > Actions, add:
   `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `STRAVA_REFRESH_TOKEN_A`, `STRAVA_REFRESH_TOKEN_B`.
4. Run the "Sync Strava" workflow once from the Actions tab. It then runs hourly.

The sync keeps the existing `data.json` if nothing was fetched, and only commits when runs change.
Athletes without a token are skipped, so one person can use Strava while the other adds runs by hand in `manual.json`.
Athlete `a` uses `STRAVA_REFRESH_TOKEN_A`, `b` uses `..._B`. Add more ids in manual.json plus matching secrets and workflow env lines.

## Notes
- The visitor counter is per-browser (localStorage) on a fake starting number. GitHub Pages has no backend.
