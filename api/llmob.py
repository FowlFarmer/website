# api/llmob.py
# The newest line of the Large Language Mob story, for its card
# (src/components/cards/largeLanguageMob.jsx), from the game's own public address. It goes through
# here because browsers may only read that address from llmob.com itself.
import json, time, urllib.request
from http.server import BaseHTTPRequestHandler

SOURCE = "https://llmob.com/api/text"
# About two lines on the card.
LINE_CHARS = 150
# The CDN keeps a response this long, so page views don't each ask the game.
CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=3600"


def log(msg, **kv):
    print(f"[llmob-fn] {int(time.time() * 1000)} | {msg} | {json.dumps(kv)}", flush=True)


def ending(text):
    """The end of the story, cut between words."""
    text = " ".join(text.split())
    if len(text) <= LINE_CHARS:
        return text
    return "\u2026" + text[-LINE_CHARS:].split(" ", 1)[-1]


def story():
    req = urllib.request.Request(SOURCE, headers={"User-Agent": "tzhu-website/1.0"})
    with urllib.request.urlopen(req, timeout=5) as res:
        data = json.loads(res.read())
    text = data["text"]
    # Punctuation is voted on like any word, but doesn't count as one here.
    return {"line": ending(text), "words": sum(any(c.isalnum() for c in w) for w in text.split())}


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
        try:
            return self._send(200, story(), CACHE)
        except Exception as e:
            log("failed", err=str(e))
            return self._send(503, {"error": "unavailable"}, "no-store")
