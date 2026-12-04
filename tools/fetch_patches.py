#!/usr/bin/env python3
"""Save new posts from the Aetheria #update channel, followed into your own Discord server, to patches/.

The bot token is read from the macOS Keychain (service "aetheria-wiki-discord") or from DISCORD_BOT_TOKEN.
It is never written to disk by this script. patches/ is in .gitignore: patch notes and images belong to
Aetheria Online, so they stay on this machine.

    python3 tools/fetch_patches.py --channel 123456789012345678   # first run: remember the channel
    python3 tools/fetch_patches.py                                 # later runs: only new posts
"""
import argparse
import datetime
import json
import os
import pathlib
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "patches"
STATE = OUT / "state.json"
API = "https://discord.com/api/v10"
UA = "DiscordBot (https://github.com/mai57/aetheria-wiki, 1.0)"
KEYCHAIN = "aetheria-wiki-discord"
BKK = datetime.timezone(datetime.timedelta(hours=7))
# python.org builds on macOS ship without a certificate store: use the system one when it is there
CTX = ssl.create_default_context(cafile="/etc/ssl/cert.pem" if os.path.exists("/etc/ssl/cert.pem") else None)


def token():
    t = os.environ.get("DISCORD_BOT_TOKEN", "").strip()
    if t:
        return t
    r = subprocess.run(["security", "find-generic-password", "-s", KEYCHAIN, "-w"], capture_output=True, text=True)
    if r.returncode == 0 and r.stdout.strip():
        return r.stdout.strip()
    sys.exit(f'ไม่พบ bot token ใน Keychain (service "{KEYCHAIN}") — เพิ่มด้วย:\n'
             f'  security add-generic-password -a "$USER" -s {KEYCHAIN} -w')


def request(url, tok=None):
    headers = {"User-Agent": UA}
    if tok:
        headers["Authorization"] = "Bot " + tok
    for _ in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60, context=CTX) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            body = e.read()
            if e.code == 429:  # rate limited: wait as told
                time.sleep(float(json.loads(body or b"{}").get("retry_after", 1)) + 0.5)
                continue
            hint = {401: "token ผิดหรือถูกรีเซ็ต", 403: "บอตมองไม่เห็นห้องนี้ (ต้องมีสิทธิ์ View Channel + Read Message History)",
                    404: "ไม่พบห้อง — เช็ก channel id"}.get(e.code, "")
            sys.exit(f"Discord API {e.code} {hint}\n{body[:300].decode(errors='replace')}")
    sys.exit("Discord rate limit ไม่หาย ลองใหม่ภายหลัง")


def messages(channel, tok, after, first_limit):
    """Messages oldest first: everything after `after`, or the newest `first_limit` on a first run."""
    out = []
    if after:
        while True:
            batch = json.loads(request(f"{API}/channels/{channel}/messages?limit=100&after={after}", tok))
            if not batch:
                break
            out += batch
            after = max(batch, key=lambda m: int(m["id"]))["id"]
            if len(batch) < 100:
                break
    else:
        before = None
        while len(out) < first_limit:
            q = f"limit={min(100, first_limit - len(out))}" + (f"&before={before}" if before else "")
            batch = json.loads(request(f"{API}/channels/{channel}/messages?{q}", tok))
            if not batch:
                break
            out += batch
            before = min(batch, key=lambda m: int(m["id"]))["id"]
    return sorted(out, key=lambda m: int(m["id"]))


def safe(name):
    return re.sub(r"[^\w.\-]+", "_", name)[:80] or "file"


def save(m):
    snap = ((m.get("message_snapshots") or [{}])[0]).get("message")
    if snap:  # an older post forwarded by hand from #update: file it under the original post's date
        m = {**m, **{k: snap[k] for k in ("content", "embeds", "attachments", "timestamp") if snap.get(k)}, "forwarded": True}
    when = datetime.datetime.fromisoformat(m["timestamp"]).astimezone(BKK)
    day = OUT / when.strftime("%Y-%m-%d")
    day.mkdir(parents=True, exist_ok=True)
    who = "ส่งต่อจาก #update" if m.get("forwarded") else m.get("author", {}).get("username", "?")
    lines = [f"# {when:%Y-%m-%d %H:%M} (เวลาไทย) · {who} · message {m['id']}", ""]
    if m.get("content"):
        lines += [m["content"], ""]
    files, urls = [], []
    for e in m.get("embeds", []):
        for k in ("title", "description"):
            if e.get(k):
                lines += [e[k], ""]
        for f in e.get("fields", []):
            lines += [f"**{f.get('name', '')}**", f.get("value", ""), ""]
        for k in ("image", "thumbnail"):
            if (e.get(k) or {}).get("url"):
                urls.append((e[k]["url"], f"embed-{k}.png"))
    urls += [(a["url"], a.get("filename", "file")) for a in m.get("attachments", [])]
    for i, (url, name) in enumerate(urls, 1):
        path = day / f"{m['id']}-{i}-{safe(name)}"
        if not path.exists():
            path.write_bytes(request(url))
        files.append(path.name)
    if files:
        lines += ["รูป / ไฟล์แนบ:"] + [f"- {f}" for f in files]
    (day / f"{m['id']}.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return day / f"{m['id']}.md", files


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--channel", help="channel id ของห้องในเซิร์ฟเวอร์ตัวเองที่ Follow #update มา (จำไว้ใช้รอบต่อไป)")
    ap.add_argument("--first", type=int, default=30, help="รอบแรกดึงโพสต์ล่าสุดกี่อัน (ค่าเริ่มต้น 30)")
    args = ap.parse_args()
    OUT.mkdir(exist_ok=True)
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    channel = args.channel or state.get("channel")
    if not channel:
        sys.exit("ยังไม่รู้ channel id — รันครั้งแรกด้วย --channel <id>")
    if channel != state.get("channel"):
        state = {"channel": channel}
    tok = token()
    new = messages(channel, tok, state.get("last"), args.first)
    for m in new:
        md, files = save(m)
        print(f"{md.relative_to(ROOT)}" + (f"  (+{len(files)} ไฟล์)" if files else ""))
    if new:
        state["last"] = new[-1]["id"]
    STATE.write_text(json.dumps(state, indent=2))
    print(f"โพสต์ใหม่ {len(new)} อัน" if new else "ไม่มีโพสต์ใหม่")


if __name__ == "__main__":
    main()
