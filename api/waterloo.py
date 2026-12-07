# api/waterloo.py
# Live totals for the waterloo.careers card (src/components/cards/waterlooRoulette.jsx),
# read from the game's own Upstash Redis: the same keys its leaderboard writes
# (waterloo-isekai-roulette app/api/leaderboard/route.ts). Read-only: this never writes.
#
# Env (set on this Vercel project by connecting the game's Upstash store to it):
#   KV_REST_API_URL + KV_REST_API_READ_ONLY_TOKEN (preferred) or KV_REST_API_TOKEN.
#   WATERLOO_REDIS_REST_URL / WATERLOO_REDIS_REST_TOKEN override both if set.
import os, json, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler

PREFIX = "isekai-waterloo:leaderboard:v1"
# The game reports this when its playtime counter has never been written.
PLAYTIME_SEED_SECONDS = 5 * 60 * 60 + 22 * 60
# The CDN keeps a response this long, so page views don't each hit Redis.
CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=3600"


def log(msg, **kv):
    print(f"[waterloo-fn] {int(time.time() * 1000)} | {msg} | {json.dumps(kv)}", flush=True)


def _config():
    """(url, tokens): the read-only token first, then the full one as a fallback."""
    env = os.environ.get
    url = env("WATERLOO_REDIS_REST_URL") or env("KV_REST_API_URL") or env("UPSTASH_REDIS_REST_URL")
    tokens = [t for t in (env("WATERLOO_REDIS_REST_TOKEN"), env("KV_REST_API_READ_ONLY_TOKEN"),
                          env("KV_REST_API_TOKEN"), env("UPSTASH_REDIS_REST_TOKEN")) if t]
    tokens = list(dict.fromkeys(tokens))
    return (url.rstrip("/"), tokens) if url and tokens else None


def _post(url, token, commands):
    req = urllib.request.Request(
        f"{url}/pipeline",
        data=json.dumps(commands).encode(),
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "tzhu-website/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as res:
            results = json.loads(res.read())
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors="replace")[:200]
        raise RuntimeError(f"http {e.code}: {body}")
    if not isinstance(results, list):
        raise RuntimeError(f"unexpected response: {str(results)[:200]}")
    for item in results:
        if item.get("error"):
            raise RuntimeError(item["error"])
    return [item.get("result") for item in results]


def _pipeline(commands):
    """Runs the commands with each token in turn (a read-only token may refuse some)."""
    url, tokens = _config()
    errors = []
    for token in tokens:
        try:
            return _post(url, token, commands)
        except Exception as e:
            errors.append(str(e))
            log("redis.try.failed", err=str(e))
    raise RuntimeError(" | ".join(errors))


def _num(value, default=0):
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def stats():
    runs, players, coop_jobs, playtime = _pipeline([
        ["GET", f"{PREFIX}:runs"],
        ["PFCOUNT", f"{PREFIX}:users"],
        ["GET", f"{PREFIX}:coop-jobs"],
        ["GET", f"{PREFIX}:playtime-seconds"],
    ])
    seconds = _num(playtime) or PLAYTIME_SEED_SECONDS
    return {
        "players": _num(players),
        "runs": _num(runs),
        "hoursPlayed": round(seconds / 3600),
        "coopJobs": _num(coop_jobs),
        "updatedAt": int(time.time() * 1000),
    }


class handler(BaseHTTPRequestHandler):
    def _send(self, status, body, cache):
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if not _config():
            log("redis.unconfigured")
            return self._send(503, {"error": "not_configured"}, "no-store")
        try:
            return self._send(200, stats(), CACHE)
        except Exception as e:
            log("redis.error", err=str(e))
            return self._send(503, {"error": "unavailable", "detail": str(e)[:400]}, "no-store")
