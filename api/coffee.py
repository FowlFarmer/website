# api/coffee.py
# Bookings for the popup coffee chats on /contact: one afternoon of 15 minute slots, any of which
# can be taken until CAP of them are. Mongo's unique indexes hold the rules (a slot is booked once,
# a LinkedIn or Discord books once, a seat out of CAP is filled once), so people booking at the same
# moment can't get past them. The chats are Discord calls.
import os, json, re, time, hmac, hashlib, urllib.parse
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler

from pymongo import MongoClient
from pymongo.errors import DuplicateKeyError

# Mon 28 Dec 2026, 1pm to 6pm Pacific (UTC-8). A new event needs only new times here.
START = datetime(2026, 12, 28, 21, 0, tzinfo=timezone.utc)
END = datetime(2026, 12, 29, 2, 0, tzinfo=timezone.utc)
MINUTES = 15
CAP = 10

EVENT = START.strftime("%Y-%m-%d")
# A profile link, however it was pasted; and a Discord username (its own rules: 2 to 32 of a-z 0-9 _ .,
# no two dots together). Only their form can be checked, not that the account exists.
LINKEDIN_RE = re.compile(r"(?:https?://)?(?:[a-z]{2,3}\.)?linkedin\.com/in/([^/?#\s]{3,100})/?(?:[?#]\S*)?", re.I)
DISCORD_RE = re.compile(r"(?!.*\.\.)[a-z0-9_.]{2,32}")

def _linkedin(text):
    match = LINKEDIN_RE.fullmatch(text.strip())
    handle = urllib.parse.unquote(match[1]).lower() if match else ""
    return handle if re.fullmatch(r"[\w-]{3,100}", handle) else None

def _discord(text):
    name = text.strip().lower().removeprefix("@")
    return name if DISCORD_RE.fullmatch(name) else None

def log(msg, **kv):
    print(f"[coffee-fn] {int(time.time() * 1000)} | {msg} | {json.dumps(kv)}", flush=True)

def _now():
    return datetime.now(timezone.utc)

def _iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")

SLOTS = [_iso(START + timedelta(minutes=m)) for m in range(0, int((END - START).total_seconds() // 60), MINUTES)]

# --- Mongo (global client reused on warm invocations) ---
_col = None
def _collection():
    global _col
    if _col is None:
        uri = os.environ.get("MONGODB_URI")
        dbn = os.environ.get("MONGODB_DB")
        if not (uri and dbn):
            return None
        col = MongoClient(uri, connectTimeoutMS=5000, serverSelectionTimeoutMS=8000)[dbn]["coffee_chats"]
        # Without these the cap doesn't hold, so a failure here fails the request.
        col.create_index([("event", 1), ("seat", 1)], unique=True, name="seat")
        col.create_index([("event", 1), ("linkedin", 1)], unique=True, name="linkedin")
        col.create_index([("event", 1), ("discord", 1)], unique=True, name="discord")
        _col = col
    return _col

def _authorized(header):
    # Same token as api/auth.py: "<expiry>.<hmac>", keyed by the PRIVATE_PASSPHRASE variable.
    secret = (os.environ.get("PRIVATE_PASSPHRASE") or "").encode()
    token = header[7:] if header.startswith("Bearer ") else ""
    exp, _, sig = token.partition(".")
    if not secret or not exp.isdigit() or int(exp) < time.time():
        return False
    good = hmac.new(secret, f"private-page:{exp}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig.encode(), good.encode())

def _state(col, private=False):
    booked = {b["_id"]: b for b in col.find({"event": EVENT})}
    now = _iso(_now())
    out = {
        "minutes": MINUTES,
        "end": _iso(END),
        "left": max(0, CAP - len(booked)),
        "slots": [{"start": s, "open": s not in booked and s > now} for s in SLOTS],
    }
    if private:  # who booked, only for the signed-in owner
        out["bookings"] = [{"start": s, **{k: booked[s][k] for k in ("name", "linkedin", "discord")}}
                           for s in SLOTS if s in booked]
    return out

def _book(col, slot, name, linkedin, discord):
    """None once booked, else why not."""
    for seat in range(1, CAP + 1):
        try:
            col.insert_one({"_id": slot, "event": EVENT, "seat": seat, "name": name,
                            "linkedin": linkedin, "discord": discord, "created": _now()})
            return None
        except DuplicateKeyError:
            # Which rule it broke isn't reported the same way everywhere, so look.
            if col.find_one({"event": EVENT, "$or": [{"linkedin": linkedin}, {"discord": discord}]}):
                return "already_booked"
            if col.find_one({"_id": slot}):
                return "taken"
    return "full"


class handler(BaseHTTPRequestHandler):
    # GET /api/coffee -> the slots, how many bookings are left (and who booked, for the owner)
    def do_GET(self):
        self._answer(lambda col: (200, _state(col, _authorized(self.headers.get("authorization", "")))))

    # POST /api/coffee  {"slot": "...Z", "name": "...", "linkedin": "...", "discord": "..."}
    def do_POST(self):
        try:
            length = min(int(self.headers.get("content-length") or 0), 4096)
            body = json.loads(self.rfile.read(length) or b"{}")
            slot = str(body.get("slot") or "")
            name = " ".join(str(body.get("name") or "").split())[:80]
            linkedin = _linkedin(str(body.get("linkedin") or ""))
            discord = _discord(str(body.get("discord") or ""))
        except Exception:
            return self._json(400, {"error": "bad_request"})
        if slot not in SLOTS or not name:
            return self._json(400, {"error": "bad_request"})
        if not linkedin or not discord:
            return self._json(400, {"error": "bad_discord" if linkedin else "bad_linkedin"})
        if slot <= _iso(_now()):
            return self._json(409, {"error": "taken"})

        def book(col):
            error = _book(col, slot, name, linkedin, discord)
            return (409, {"error": error, **_state(col)}) if error else (201, _state(col))
        self._answer(book)

    def _answer(self, work):
        try:
            col = _collection()
            status, body = work(col) if col is not None else (503, {"error": "no_mongo"})
        except Exception as e:
            log("err", err=type(e).__name__)
            status, body = 500, {"error": "failed"}
        self._json(status, body)

    def _json(self, status, body):
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Robots-Tag", "noindex")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
