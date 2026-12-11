#!/usr/bin/env python3
"""Music Drop bridge: the Mac side of the Music Drop Lens.

The Lens on SPECS sends commands here, over HTTPS through the team's tunnel
(tools/spotify-bridge/tunnel.sh or any tunnel to this port). The bridge drives
Spotify on the sender's phone through the Spotify Web API (spotipy) and sends
real AirDrops from this Mac (NSSharingService + an AppleScript click).

Endpoints (every request needs the header X-Bridge-Key: <key>):
  GET  /md/health      -> {ok, signedIn, simulate, now}
  GET  /md/nowPlaying  -> nowPlaying {title, artist, artworkUrl, trackUrl, progressMs, durationMs, isPlaying}
  POST /md/cmd         cmd {id, type: pause|resume|next|airdrop, airdropName?, trackUrl?, sentAtMs}
                       -> cmdResult {id, status: ok|sent|needs_click|error, detail?}

Run:   tools/music-drop/run.sh            (makes the venv, builds the AirDrop helper, starts this)
       tools/music-drop/run.sh --simulate (no Spotify or AirDrop: for the Lens Studio Preview)
Check: tools/music-drop/run.sh --check-airdrop "<receiver name>" [url]   (M0: opens AirDrop, clicks)
       tools/music-drop/run.sh --dump-airdrop                            (lists the AirDrop window)
"""
from __future__ import annotations

import argparse
import hmac
import json
import os
import secrets
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent
HELPER_SRC = HERE / "AirDropSend.swift"
HELPER_BIN = HERE / ".build" / "MusicDropAirDrop"
CLICKER = HERE / "click_airdrop.applescript"
SPOTIFY_CACHE = HERE / ".spotify-cache"
# The team's Node bridge keeps its sign-in and key here; reusing them means no new
# login and the same Bridge Key in the Lens.
TEAM_TOKENS = TOOLS / "spotify-bridge" / ".tokens.json"
TEAM_KEY = TOOLS / "spotify-bridge" / ".bridge-key"
OWN_KEY = HERE / ".bridge-key"
DEFAULT_CLIENT_ID = "fe1b569a687a42679ade2c87249c021c"  # the team's Spotify app (tools/spotify-bridge)
SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing"

POLL_S = 2.0  # nowPlaying refresh while idle
AIRDROP_WINDOW_WAIT_S = 8  # how long the click waits for the receiver's name to show up
TRACK_URL_PREFIX = "https://open.spotify.com/"


# ---------------------------------------------------------------- small helpers

def log(*parts: object) -> None:
    stamp = time.strftime("%H:%M:%S") + f".{int(time.time() * 1000) % 1000:03d}"
    print(f"[{stamp}]", *parts, flush=True)


def read_env(path: Path) -> dict:
    """KEY=value lines, without running the file."""
    out = {}
    if path.exists():
        for line in path.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip("'\"")
    return out


def bridge_key() -> str:
    for p in (OWN_KEY, TEAM_KEY):
        try:
            k = p.read_text().strip()
            if k:
                return k
        except OSError:
            pass
    k = secrets.token_hex(12)
    OWN_KEY.write_text(k + "\n")
    os.chmod(OWN_KEY, 0o600)
    return k


# ---------------------------------------------------------------- Spotify

class Player:
    """The sender's Spotify, through the Web API. Needs Premium for control."""

    def __init__(self, client_id: str, port: int, sender_device: str):
        import spotipy
        from spotipy.cache_handler import CacheFileHandler
        from spotipy.oauth2 import SpotifyPKCE

        class SharedCache(CacheFileHandler):
            """Spotify may hand out a new refresh token on each refresh, retiring the old one:
            keep the Node bridge's copy (tools/spotify-bridge/.tokens.json) in step so it stays signed in."""

            def save_token_to_cache(self, token_info):
                super().save_token_to_cache(token_info)
                try:
                    if TEAM_TOKENS.exists() and token_info.get("refresh_token"):
                        t = json.loads(TEAM_TOKENS.read_text())
                        t["access_token"] = token_info["access_token"]
                        t["refresh_token"] = token_info["refresh_token"]
                        t["expires_at"] = int((token_info.get("expires_at", 0) - 60) * 1000)
                        TEAM_TOKENS.write_text(json.dumps(t, indent=2))
                except Exception as e:  # noqa: BLE001
                    log(f"spotify: couldn't update the team sign-in copy: {e}")

        self.spotipy = spotipy
        self.sender_device = sender_device.lower()
        self._seed_cache_from_team()
        self.auth = SpotifyPKCE(
            client_id=client_id,
            redirect_uri=f"http://127.0.0.1:{port}/callback",
            scope=SCOPES,
            cache_handler=SharedCache(cache_path=str(SPOTIFY_CACHE)),
            open_browser=True,
        )
        # No silent retries: a command that waits on Spotify's back-off would stall the gesture.
        self.sp = spotipy.Spotify(auth_manager=self.auth, requests_timeout=6, retries=0, status_retries=0, backoff_factor=0)
        self.blocked_until = 0.0

    def _seed_cache_from_team(self) -> None:
        """First run: start from the Node bridge's sign-in so nobody has to log in again."""
        if SPOTIFY_CACHE.exists() or not TEAM_TOKENS.exists():
            return
        try:
            t = json.loads(TEAM_TOKENS.read_text())
            if not t.get("refresh_token"):
                return
            SPOTIFY_CACHE.write_text(json.dumps({
                "access_token": t.get("access_token", ""),
                "token_type": "Bearer",
                "expires_in": 3600,
                "scope": SCOPES,
                "expires_at": 0,  # refresh right away
                "refresh_token": t["refresh_token"],
            }))
            os.chmod(SPOTIFY_CACHE, 0o600)
            log("spotify: using the sign-in from tools/spotify-bridge")
        except Exception as e:  # noqa: BLE001
            log(f"spotify: couldn't reuse the team sign-in ({e}); you'll be asked to log in")

    def sign_in(self) -> str:
        """Makes sure there is a working sign-in (opens the browser if not). Returns the user name."""
        me = self.sp.current_user()
        return me.get("display_name") or me.get("id") or "?"

    def _guard(self) -> None:
        if time.time() < self.blocked_until:
            raise RuntimeError(f"Spotify asked us to wait {int(self.blocked_until - time.time()) + 1} s")

    def _call(self, fn, *a, **kw):
        self._guard()
        try:
            return fn(*a, **kw)
        except self.spotipy.SpotifyException as e:
            if e.http_status == 429:
                wait = 30  # spotipy often drops the header: back off long enough not to extend the ban
                try:
                    wait = int((e.headers or {}).get("Retry-After", 30))
                except (TypeError, ValueError):
                    pass
                self.blocked_until = time.time() + wait
            raise

    def now_playing(self) -> dict | None:
        pb = self._call(self.sp.current_playback)
        if not pb or not pb.get("item"):
            return None
        it = pb["item"]
        images = (it.get("album") or {}).get("images") or []
        # ~300 px is plenty for the pixel scene and loads fast on the glasses.
        images = sorted(images, key=lambda im: abs((im.get("width") or 0) - 300))
        track_id = it.get("id") or ""
        url = (it.get("external_urls") or {}).get("spotify") or (TRACK_URL_PREFIX + "track/" + track_id)
        return {
            "type": "nowPlaying",
            "title": it.get("name", ""),
            "artist": ", ".join(a.get("name", "") for a in it.get("artists") or []),
            "artworkUrl": images[0]["url"] if images else "",
            "trackUrl": url,
            "progressMs": pb.get("progress_ms") or 0,
            "durationMs": it.get("duration_ms") or 0,
            "isPlaying": bool(pb.get("is_playing")),
            "device": (pb.get("device") or {}).get("name", ""),
        }

    def _pick_device(self) -> str | None:
        devices = (self._call(self.sp.devices) or {}).get("devices") or []
        if not devices:
            return None
        if self.sender_device:
            for d in devices:
                if self.sender_device in (d.get("name") or "").lower():
                    return d["id"]
        for d in devices:
            if d.get("type") == "Smartphone":
                return d["id"]
        return devices[0]["id"]

    def pause(self) -> str:
        try:
            self._call(self.sp.pause_playback)
            return "paused"
        except self.spotipy.SpotifyException as e:
            # Already paused is a 403 "Restriction violated": the music is stopped, which is what we want.
            np = self.now_playing()
            if np and not np["isPlaying"]:
                return "already paused"
            raise RuntimeError(self._why(e)) from e

    def resume(self) -> str:
        try:
            self._call(self.sp.start_playback)
            return "resumed"
        except self.spotipy.SpotifyException as e:
            if e.http_status == 404:  # no active device: wake the phone's Spotify
                dev = self._pick_device()
                if dev:
                    self._call(self.sp.transfer_playback, dev, force_play=True)
                    return "resumed on another device"
            np = self.now_playing()
            if np and np["isPlaying"]:
                return "already playing"
            raise RuntimeError(self._why(e)) from e

    def next(self) -> str:
        try:
            self._call(self.sp.next_track)
        except self.spotipy.SpotifyException as e:
            if e.http_status != 404:
                raise RuntimeError(self._why(e)) from e
            dev = self._pick_device()
            if not dev:
                raise RuntimeError(self._why(e)) from e
            self._call(self.sp.next_track, device_id=dev)
        # Skipping while paused can leave it paused: the new song must start.
        time.sleep(0.35)
        try:
            self._call(self.sp.start_playback)
        except self.spotipy.SpotifyException:
            pass  # already playing
        return "next song"

    @staticmethod
    def _why(e) -> str:
        if e.http_status == 404:
            return "No active Spotify device: open Spotify on the sender's phone and play something"
        if e.http_status == 403:
            return "Spotify refused (Premium needed, or the player can't do that now)"
        if e.http_status == 401:
            return "Spotify sign-in expired: restart the bridge"
        if e.http_status == 429:
            return "Spotify is rate-limiting this app: restart the bridge with PLAYER=mac"
        return f"Spotify error {e.http_status}: {e.msg}"


class MacPlayer:
    """The Spotify app on this Mac, through its AppleScript dictionary. No Web API, so no rate
    limits and no Premium check: the fallback when the Web API is blocked. Music plays from the Mac."""

    def __init__(self):
        self.last_track_url = ""

    @staticmethod
    def _osa(script: str, timeout: float = 6) -> str:
        r = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=timeout)
        if r.returncode != 0:
            raise RuntimeError(f"Spotify app: {(r.stderr or '').strip() or 'AppleScript failed'}")
        return (r.stdout or "").strip()

    @staticmethod
    def available() -> bool:
        r = subprocess.run(["mdfind", "kMDItemCFBundleIdentifier == 'com.spotify.client'"], capture_output=True, text=True)
        return bool((r.stdout or "").strip())

    def sign_in(self) -> str:
        self._osa('tell application "Spotify" to get player state', timeout=20)  # launches it if needed
        return "the Spotify app on this Mac"

    def now_playing(self) -> dict | None:
        sep = "\u241e"
        out = self._osa(
            'tell application "Spotify"\n'
            '  if player state is stopped then return ""\n'
            '  set t to current track\n'
            f'  return (name of t) & "{sep}" & (artist of t) & "{sep}" & (id of t) & "{sep}" & (artwork url of t)'
            f' & "{sep}" & (duration of t) & "{sep}" & (player position as text) & "{sep}" & (player state as text)\n'
            'end tell')
        if not out:
            return None
        name, artist, tid, art, dur, pos, state = (out.split(sep) + [""] * 7)[:7]
        track_id = tid.split(":")[-1]
        try:
            pos_ms = int(float(pos.replace(",", ".")) * 1000)
        except ValueError:
            pos_ms = 0
        return {
            "type": "nowPlaying", "title": name, "artist": artist, "artworkUrl": art,
            "trackUrl": f"{TRACK_URL_PREFIX}track/{track_id}" if track_id else "",
            "progressMs": pos_ms, "durationMs": int(dur or 0), "isPlaying": state == "playing",
            "device": "Spotify on this Mac",
        }

    def pause(self) -> str:
        self._osa('tell application "Spotify" to pause')
        return "paused (Mac app)"

    def resume(self) -> str:
        self._osa('tell application "Spotify" to play')
        return "resumed (Mac app)"

    def next(self) -> str:
        self._osa('tell application "Spotify"\n next track\n delay 0.2\n play\nend tell')
        return "next song (Mac app)"


class FakePlayer:
    """--simulate: a pretend Spotify, so the Lens and the Preview work with nothing else running."""

    TRACKS = [
        ("See You Again", "Tyler, The Creator"),
        ("Lovin On Me", "Jack Harlow"),
        ("Redbone", "Childish Gambino"),
    ]

    def __init__(self):
        self.i = 0
        self.playing = True
        self.started = time.time()
        self.offset = 0.0

    def sign_in(self) -> str:
        return "simulated"

    def now_playing(self) -> dict:
        title, artist = self.TRACKS[self.i]
        progress = self.offset + ((time.time() - self.started) if self.playing else 0)
        return {
            "type": "nowPlaying", "title": title, "artist": artist, "artworkUrl": "",
            "trackUrl": f"{TRACK_URL_PREFIX}track/simulated{self.i}",
            "progressMs": int(progress * 1000) % 200000, "durationMs": 200000,
            "isPlaying": self.playing, "device": "simulated phone",
        }

    def pause(self) -> str:
        if self.playing:
            self.offset += time.time() - self.started
        self.playing = False
        return "paused (simulated)"

    def resume(self) -> str:
        if not self.playing:
            self.started = time.time()
        self.playing = True
        return "resumed (simulated)"

    def next(self) -> str:
        self.i = (self.i + 1) % len(self.TRACKS)
        self.offset, self.started, self.playing = 0.0, time.time(), True
        return "next song (simulated)"


# ---------------------------------------------------------------- AirDrop

def build_helper() -> None:
    if HELPER_BIN.exists() and HELPER_BIN.stat().st_mtime >= HELPER_SRC.stat().st_mtime:
        return
    HELPER_BIN.parent.mkdir(exist_ok=True)
    log("airdrop: building the AirDrop helper (once)...")
    subprocess.run(["xcrun", "swiftc", "-O", str(HELPER_SRC), "-o", str(HELPER_BIN)], check=True)


class AirDropper:
    """Opens the AirDrop window with a URL and clicks the receiver's name in it."""

    def __init__(self, simulate: bool, auto_click: bool):
        self.simulate = simulate
        self.auto_click = auto_click
        self.proc: subprocess.Popen | None = None
        self.lock = threading.Lock()

    def send(self, url: str, name: str) -> tuple[str, str]:
        """(status, detail): sent, needs_click or error."""
        if self.simulate:
            time.sleep(1.0)
            return "sent", f"simulated AirDrop of {url} to {name}"
        with self.lock:
            self._close_previous()
            try:
                self.proc = subprocess.Popen(
                    [str(HELPER_BIN), url], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            except OSError as e:
                return "error", f"couldn't start the AirDrop helper: {e}"
            first = self._read_line(self.proc, 5.0)
            if first != "ready":
                code = self.proc.poll()
                return "error", (first or f"AirDrop window didn't open (exit {code})")
            proc = self.proc
            threading.Thread(target=self._watch, args=(proc, url, name), daemon=True).start()
            if not self.auto_click or not name:
                return "needs_click", f"AirDrop window is open: click {name or 'the receiver'} on the Mac"
            out = click(proc.pid, name, AIRDROP_WINDOW_WAIT_S)
            if out.startswith("clicked"):
                return "sent", f"AirDrop sent to {name} ({out})"
            if out == "noaccess":
                return "needs_click", ("AirDrop window is open: click the name on the Mac "
                                       "(give Terminal Accessibility permission to automate this)")
            return "needs_click", f"AirDrop window is open but '{name}' isn't in it yet: click it on the Mac"

    def _close_previous(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(2)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None

    @staticmethod
    def _read_line(proc: subprocess.Popen, timeout: float) -> str:
        got: list[str] = []
        t = threading.Thread(target=lambda: got.append((proc.stdout.readline() or "").strip()), daemon=True)
        t.start()
        t.join(timeout)
        return got[0] if got else ""

    @staticmethod
    def _watch(proc: subprocess.Popen, url: str, name: str) -> None:
        try:
            rest = proc.communicate(timeout=150)[0] or ""
        except subprocess.TimeoutExpired:
            proc.kill()
            rest = "timed out"
        log(f"airdrop: finished for {name}: {rest.strip() or 'closed'} ({url})")


def click(pid: int, name: str, wait_s: int) -> str:
    try:
        r = subprocess.run(["osascript", str(CLICKER), str(pid), name, str(wait_s)],
                           capture_output=True, text=True, timeout=wait_s + 10)
    except subprocess.TimeoutExpired:
        return "notfound"
    out = (r.stdout or "").strip()
    if r.returncode != 0 and not out:
        err = (r.stderr or "").strip()
        log(f"airdrop: click script failed: {err}")
        return "noaccess" if ("not allowed" in err or "assistive" in err or "-1719" in err or "-25211" in err) else "notfound"
    return out or "notfound"


def choose_player(mode: str, client_id: str, port: int, sender_device: str):
    """PLAYER=web: the Web API (sender's phone). mac: the Spotify app on this Mac.
    auto (default): the Web API, unless Spotify is refusing it right now, then the Mac app."""
    mode = (mode or "auto").lower()
    if mode == "mac":
        return MacPlayer()
    web = Player(client_id, port, sender_device)
    if mode == "web":
        return web
    try:
        web.sign_in()
        web.now_playing()
        log("player: Spotify Web API (controls the sender's phone)")
        return web
    except Exception as e:  # noqa: BLE001
        status = getattr(e, "http_status", None)
        if MacPlayer.available():
            log(f"player: the Web API is refusing us ({status or e}); using the Spotify app on this Mac instead.")
            log("        Music will play from the Mac. PLAYER=web forces the Web API.")
            return MacPlayer()
        log(f"player: the Web API is refusing us ({status or e}) and the Spotify Mac app isn't installed;"
            " commands will fail until Spotify allows us again")
        return web


# ---------------------------------------------------------------- the server

class Bridge:
    def __init__(self, player, dropper: AirDropper, key: str):
        self.player = player
        self.dropper = dropper
        self.key = key
        self.state: dict = {"type": "nowPlaying", "title": "", "artist": "", "artworkUrl": "", "trackUrl": "",
                            "progressMs": 0, "durationMs": 0, "isPlaying": False}
        self.state_at = 0.0
        self.state_error = ""
        self.results: dict[str, dict] = {}  # cmd id -> cmdResult (a retried command is not run twice)
        self.running: dict[str, threading.Event] = {}
        self.lock = threading.Lock()
        self.cmd_lock = threading.Lock()  # one command at a time, in arrival order

    # nowPlaying -------------------------------------------------------------
    def refresh(self) -> None:
        try:
            np = self.player.now_playing()
            with self.lock:
                if np:
                    if np["trackUrl"] != self.state.get("trackUrl"):
                        log(f"nowPlaying: {np['title']} - {np['artist']} ({'playing' if np['isPlaying'] else 'paused'})")
                    self.state = np
                else:
                    self.state = dict(self.state, isPlaying=False)
                self.state_at = time.time()
                self.state_error = ""
        except Exception as e:  # noqa: BLE001
            msg = str(e)
            if msg != self.state_error:
                log(f"nowPlaying: {msg}")
            self.state_error = msg

    def poll_forever(self) -> None:
        while True:
            self.refresh()
            time.sleep(POLL_S)

    def now_playing(self) -> dict:
        with self.lock:
            s = dict(self.state)
            age = time.time() - self.state_at
        if s.get("isPlaying") and self.state_at:
            s["progressMs"] = int(s["progressMs"] + age * 1000)
        s["serverMs"] = int(time.time() * 1000)
        if self.state_error:
            s["error"] = self.state_error
        return s

    # commands ---------------------------------------------------------------
    def run_cmd(self, cmd: dict) -> dict:
        cid = str(cmd.get("id") or "")
        kind = cmd.get("type")
        if not cid or kind not in ("pause", "resume", "next", "airdrop"):
            return {"type": "cmdResult", "id": cid, "status": "error", "detail": "bad command"}
        with self.lock:
            done = self.results.get(cid)
            waiting = self.running.get(cid)
            if not done and not waiting:
                self.running[cid] = threading.Event()
        if done:
            return done
        if waiting:
            waiting.wait(30)
            return self.results.get(cid) or {"type": "cmdResult", "id": cid, "status": "error", "detail": "still running"}

        lag = ""
        if isinstance(cmd.get("sentAtMs"), (int, float)) and cmd["sentAtMs"] > 1e12:
            lag = f" (sent {int(time.time() * 1000 - cmd['sentAtMs'])} ms ago)"
        log(f"cmd {kind} #{cid}{lag}" + (f" to {cmd.get('airdropName')}" if kind == "airdrop" else ""))
        t0 = time.time()
        with self.cmd_lock:
            try:
                status, detail = self._do(kind, cmd)
            except Exception as e:  # noqa: BLE001
                status, detail = "error", str(e)
        result = {"type": "cmdResult", "id": cid, "status": status, "detail": detail}
        log(f"  -> {status}: {detail} [{int((time.time() - t0) * 1000)} ms]")
        with self.lock:
            self.results[cid] = result
            if len(self.results) > 200:
                for k in list(self.results)[:100]:
                    del self.results[k]
            ev = self.running.pop(cid, None)
        if ev:
            ev.set()
        if kind != "airdrop":
            threading.Thread(target=self.refresh, daemon=True).start()
        return result

    def _do(self, kind: str, cmd: dict) -> tuple[str, str]:
        if kind == "pause":
            return "ok", self.player.pause()
        if kind == "resume":
            return "ok", self.player.resume()
        if kind == "next":
            return "ok", self.player.next()
        url = (cmd.get("trackUrl") or self.now_playing().get("trackUrl") or "").strip()
        if not url.startswith(TRACK_URL_PREFIX):
            return "error", "No song to send yet (nothing has played on Spotify)"
        return self.dropper.send(url, str(cmd.get("airdropName") or "").strip())


def make_handler(bridge: Bridge):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_):  # our own log lines instead
            pass

        def _send(self, code: int, body: dict) -> None:
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _authorized(self) -> bool:
            got = self.headers.get("X-Bridge-Key", "")
            if hmac.compare_digest(got.encode(), bridge.key.encode()):
                return True
            self._send(401, {"ok": False, "status": "error", "detail": "wrong or missing X-Bridge-Key"})
            return False

        def do_GET(self):  # noqa: N802
            path = self.path.split("?")[0]
            if path == "/callback":  # a stray Spotify redirect: login happens at startup
                self._send(200, {"ok": True, "detail": "You can close this tab."})
                return
            if not path.startswith("/md/"):
                self._send(404, {"ok": False, "detail": "not found"})
                return
            if not self._authorized():
                return
            if path == "/md/nowPlaying":
                self._send(200, bridge.now_playing())
            elif path == "/md/health":
                self._send(200, {"ok": True, "signedIn": True, "simulate": isinstance(bridge.player, FakePlayer),
                                 "now": int(time.time() * 1000)})
            else:
                self._send(404, {"ok": False, "detail": "not found"})

        def do_POST(self):  # noqa: N802
            path = self.path.split("?")[0]
            if path != "/md/cmd":
                self._send(404, {"ok": False, "detail": "not found"})
                return
            if not self._authorized():
                return
            try:
                n = int(self.headers.get("Content-Length") or 0)
                cmd = json.loads(self.rfile.read(n) or b"{}")
            except (ValueError, json.JSONDecodeError):
                self._send(400, {"type": "cmdResult", "id": "", "status": "error", "detail": "bad JSON"})
                return
            self._send(200, bridge.run_cmd(cmd))

    return Handler


# ---------------------------------------------------------------- entry points

def main() -> int:
    ap = argparse.ArgumentParser(description="Music Drop bridge (Mac side)")
    ap.add_argument("--simulate", action="store_true", help="no Spotify, no AirDrop: pretend both")
    ap.add_argument("--no-click", action="store_true", help="open the AirDrop window but let a person click the name")
    ap.add_argument("--check-airdrop", metavar="NAME", help="M0: AirDrop a URL to NAME (opens the window, clicks it)")
    ap.add_argument("--dump-airdrop", action="store_true", help="open the AirDrop window and list its labels")
    ap.add_argument("--check-spotify", action="store_true", help="M0: show what's playing, then pause, resume, skip")
    ap.add_argument("url", nargs="?", default="", help="what to AirDrop (default: the song playing now)")
    args = ap.parse_args()

    env = {**read_env(HERE / ".env"), **os.environ}
    port = int(env.get("PORT", "8888"))
    client_id = env.get("SPOTIFY_CLIENT_ID") or read_env(TOOLS / "spotify-bridge" / ".env").get("SPOTIFY_CLIENT_ID") \
        or DEFAULT_CLIENT_ID
    simulate = args.simulate or env.get("SIMULATE") == "1"

    if not simulate:
        build_helper()

    if (args.dump_airdrop or args.check_airdrop) and not args.url:
        args.url = TRACK_URL_PREFIX
        try:
            np = choose_player(env.get("PLAYER", "auto"), client_id, port, "").now_playing()
            if np and np.get("trackUrl"):
                args.url = np["trackUrl"]
        except Exception as e:  # noqa: BLE001
            log(f"spotify: couldn't read the song playing now ({e}); sending {args.url}")
        log(f"airdrop: sending {args.url}")

    if args.dump_airdrop:
        proc = subprocess.Popen([str(HELPER_BIN), args.url], stdout=subprocess.PIPE, text=True)
        print(AirDropper._read_line(proc, 5.0))
        time.sleep(3)
        r = subprocess.run(["osascript", str(CLICKER), str(proc.pid), "--dump", "6"], capture_output=True, text=True)
        print(r.stderr.strip())
        print(r.stdout.strip())
        proc.terminate()
        return 0

    if args.check_airdrop:
        status, detail = AirDropper(False, not args.no_click).send(args.url, args.check_airdrop)
        print(f"{status}: {detail}")
        if status != "error":
            print("Waiting for the receiver to accept (Ctrl+C to stop)...")
            try:
                time.sleep(60)
            except KeyboardInterrupt:
                pass
        return 0 if status == "sent" else 1

    try:
        player = FakePlayer() if simulate else choose_player(env.get("PLAYER", "auto"), client_id, port,
                                                              env.get("SENDER_DEVICE", ""))
        user = player.sign_in()
    except Exception as e:  # noqa: BLE001
        log(f"spotify: sign-in failed: {e}")
        return 1
    log(f"spotify: signed in as {user}")

    if args.check_spotify:
        np = player.now_playing()
        print("now playing:", json.dumps(np, indent=2))
        for step in ("pause", "resume", "next"):
            input(f"Press Enter to {step}... ")
            print(getattr(player, step)())
        return 0

    key = env.get("BRIDGE_KEY") or bridge_key()
    bridge = Bridge(player, AirDropper(simulate, not args.no_click and env.get("AIRDROP_CLICK", "1") != "0"), key)
    threading.Thread(target=bridge.poll_forever, daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", port), make_handler(bridge))
    server.daemon_threads = True
    log(f"Music Drop bridge on http://127.0.0.1:{port}  ({'SIMULATED' if simulate else 'live Spotify + AirDrop'})")
    log(f"Bridge Key for the Lens: {key}")
    log("Tunnel it for the glasses: tools/spotify-bridge/tunnel.sh  (or ssh -p 443 -R0:localhost:%d free.pinggy.io)" % port)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
