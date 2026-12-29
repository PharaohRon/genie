"""Prints one JSON line for each request the app makes.

Some apps only accept their own certificate. Genie does not break that. After the
first refusal it lets the connection pass untouched, so the app keeps working and
the report names the host without its contents.
"""

import json
import sys

LIMIT = 1_500_000
TEXT = ("json", "text", "javascript", "x-www-form-urlencoded", "xml", "graphql")
locked = set()


def say(**line):
    sys.stdout.write(json.dumps(line) + "\n")
    sys.stdout.flush()


def body(message):
    if message is None or not message.raw_content or len(message.raw_content) > LIMIT:
        return ""
    kind = message.headers.get("content-type", "").lower()
    try:
        data = message.get_content(strict=False) or b""
        # Some trackers send JSON and call it something else.
        if not any(t in kind for t in TEXT) and data[:1] not in (b"{", b"["):
            return ""
        return data.decode("utf-8", "replace")[:LIMIT]
    except ValueError:
        return ""


def running():
    say(type="ready")


def tls_clienthello(data):
    if data.client_hello.sni in locked:
        data.ignore_connection = True
        say(type="locked", host=data.client_hello.sni)


def tls_failed_client(data):
    host = data.conn.sni
    if host and host not in locked:
        locked.add(host)
        say(type="locked", host=host)


def response(flow):
    r = flow.request
    say(
        type="request", url=r.pretty_url, method=r.method, status=flow.response.status_code,
        kind=flow.response.headers.get("content-type", ""), size=len(r.raw_content or b""),
        sent=body(r), body=body(flow.response),
    )
