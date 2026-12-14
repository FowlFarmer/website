"""POST /api/auth  {"passphrase": "..."} -> {"token": "..."}

The passphrase lives only in the PRIVATE_PASSPHRASE environment variable (set in Vercel).
Nothing in the repo knows it. The token is "<expiry>.<hmac>", keyed by that variable, and
api/track.py (GET) checks it with the same few lines (kept inline: functions can't share code).
Changing the variable signs everyone out. Fails closed when the variable is unset.
"""
import os, json, time, hmac, hashlib
from http.server import BaseHTTPRequestHandler

TOKEN_DAYS = 30


def _secret():
    return (os.environ.get("PRIVATE_PASSPHRASE") or "").encode()


def _sign(exp, secret):
    return hmac.new(secret, f"private-page:{exp}".encode(), hashlib.sha256).hexdigest()


class handler(BaseHTTPRequestHandler):
    def _send(self, status, body):
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Robots-Tag", "noindex")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        secret = _secret()
        if not secret:
            return self._send(503, {"error": "not_configured"})
        try:
            size = min(int(self.headers.get("content-length", "0")), 4096)
            given = str(json.loads(self.rfile.read(size) or b"{}").get("passphrase", "")).encode()
        except Exception:
            return self._send(400, {"error": "bad_request"})
        if not hmac.compare_digest(given, secret):
            time.sleep(1)  # slow down guessing
            return self._send(401, {"error": "wrong_passphrase"})
        exp = int(time.time()) + TOKEN_DAYS * 86400
        self._send(200, {"token": f"{exp}.{_sign(exp, secret)}"})
