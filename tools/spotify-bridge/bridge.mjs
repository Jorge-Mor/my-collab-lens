#!/usr/bin/env node
// Spotify bridge: lets the Lens control the wearer's Spotify and hear it in the glasses.
//
// The Lens can't sign in to Spotify or call it directly, so this small
// server on the laptop holds the Spotify sign-in and turns the Lens's
// requests into Spotify Web API calls. Spotify doesn't hand its audio to
// other apps, so for sound in the glasses the Spotify app on this Mac plays
// into a loopback device that the bridge records (see below).
//
//   node tools/spotify-bridge/bridge.mjs
//   1. open http://127.0.0.1:8888/login on this laptop and sign in (once;
//      the sign-in is kept in .tokens.json)
//   2. give the bridge an HTTPS address for the Lens: tools/spotify-bridge/tunnel.sh
//      (Pinggy Pro, a fixed address; needs PINGGY_TOKEN in .env). For a quick
//      test without Pro: ssh -p 443 -R0:localhost:8888 free.pinggy.io (its
//      address changes every time and lasts an hour)
//   3. set SpotifyClient's Base Url to that address and Bridge Key to the
//      key this prints
// Step 1 can also be done from the glasses: Log in on the Lens panel shows a
// Spotify link (POST /api/login/start); after signing in on the phone, type the
// code into the Lens, which sends it to POST /api/login/finish.
//
// Sound in the glasses (optional), streamed to the Lens over a WebSocket at
// /stream (mono 16-bit PCM): the Spotify Mac app plays into the BlackHole
// loopback device (set the app's output, or System Settings > Sound > Output,
// to "BlackHole 2ch") and ffmpeg records it. brew install blackhole-2ch ffmpeg.
// The first time, macOS asks to let Terminal use the microphone: allow it
// (that is how BlackHole is read). Run the bridge from Terminal for this.
// Recording Spotify's output is an unofficial use: fine for a personal demo,
// not for a published Lens.
//
// On a Mac, play/pause/next/previous and now-playing use the Web API, and the
// Spotify app on this Mac (through AppleScript) whenever the Web API refuses,
// e.g. Spotify's rate limit. PLAYER=web or PLAYER=mac picks one only.
//
// Sign-in is Spotify's Authorization Code flow with PKCE: it needs the app's
// client ID and no client secret. Playback control needs Spotify Premium.
// No dependencies; Node 18 or newer.
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID || "fe1b569a687a42679ade2c87249c021c";
const PORT = Number(process.env.PORT || 8888);
// Must match a Redirect URI on the Spotify app exactly. Spotify refuses
// "localhost"; the loopback address has to be written out.
const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = ["user-read-playback-state", "user-modify-playback-state", "user-read-currently-playing"];
const TOKENS_FILE = path.join(HERE, ".tokens.json");
const KEY_FILE = path.join(HERE, ".bridge-key");
const API = "https://api.spotify.com/v1";
const ACCOUNTS = "https://accounts.spotify.com";
// Where playback (play, pause, next, previous, now-playing) is driven:
// - "auto", the default on a Mac: Spotify's Web API, and the Spotify app on
//   this Mac through AppleScript whenever the Web API refuses (rate limit, no
//   Premium, no device, signed out). The glasses hear the Mac app anyway.
// - "web": the Web API only, on whichever device is active.
// - "mac": the Mac app only; no Web API calls for playback at all.
// Search always uses the Web API.
const PLAYER = process.env.PLAYER || (process.platform === "darwin" ? "auto" : "web");
const OSASCRIPT = process.env.OSASCRIPT || "/usr/bin/osascript";

// The key the Lens sends in X-Bridge-Key. The bridge is reachable through a
// public tunnel; without the key nobody else can drive this Spotify account.
const bridgeKey = readOrCreate(KEY_FILE, () => crypto.randomBytes(12).toString("hex"));
let tokens = readJson(TOKENS_FILE); // {access_token, refresh_token, expires_at, user}
const pending = new Map(); // sign-in state -> PKCE code verifier
let lastLensState = ""; // the most recent sign-in the Lens started, for a bare pasted code

function readOrCreate(file, make) {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    const v = make();
    fs.writeFileSync(file, v + "\n", { mode: 0o600 });
    return v;
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function saveTokens(t) {
  tokens = t;
  fs.writeFileSync(TOKENS_FILE, JSON.stringify(t, null, 2), { mode: 0o600 });
}

const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function tokenRequest(params) {
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, ...params }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Spotify sign-in answered ${res.status}: ${body.error_description || body.error || "no reason"}`);
  return body;
}

function keep(t, previous) {
  return {
    access_token: t.access_token,
    // Spotify may or may not send a new refresh token; keep the old one if not.
    refresh_token: t.refresh_token || (previous && previous.refresh_token),
    expires_at: Date.now() + (t.expires_in - 60) * 1000,
    user: previous && previous.user,
  };
}

async function accessToken() {
  if (!tokens || !tokens.refresh_token) return null;
  if (Date.now() < tokens.expires_at) return tokens.access_token;
  saveTokens(keep(await tokenRequest({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }), tokens));
  return tokens.access_token;
}

// Spotify allows an app only so many calls in a rolling 30 s window. Past
// that it answers 429 with a Retry-After (seconds), and calling again before
// then only keeps it refusing. Until that time has passed the bridge sends
// Spotify nothing and answers 429 itself. Spotify has blocked the player
// endpoints (/me/player...) while search still answered, so the player and
// everything else are waited for separately.
const blockedUntil = { player: 0, other: 0 };
const familyOf = (pathname) => (pathname.startsWith("/me/player") ? "player" : "other");
const secondsBlocked = (family = "player") => Math.max(0, Math.ceil((blockedUntil[family] - Date.now()) / 1000));

// One Spotify Web API call. A 401 forces a token refresh and one retry.
async function spotify(method, pathname, body) {
  const family = familyOf(pathname);
  if (secondsBlocked(family) > 0) return { status: 429, retryIn: secondsBlocked(family) };
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await accessToken();
    if (!token) return { status: 0 };
    const res = await fetch(API + pathname, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && attempt === 0) {
      tokens.expires_at = 0;
      continue;
    }
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after"));
      blockedUntil[family] = Date.now() + (Number.isFinite(wait) && wait > 0 ? wait : 5) * 1000;
      console.log(`spotify-bridge: Spotify says too many requests (${method} ${pathname.split("?")[0]}); sending it no ${family === "player" ? "player" : "non-player"} calls for ${secondsBlocked(family)} s`);
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, retryIn: res.status === 429 ? secondsBlocked(family) : 0 };
  }
  return { status: 401 };
}

// What the Lens is told when Spotify says no, in words a wearer can act on.
function failure(r) {
  if (r.status === 0) return { status: 401, code: "signed_out", message: `Sign in on the laptop: http://127.0.0.1:${PORT}/login` };
  const err = (r.json && r.json.error) || {};
  const reason = err.reason || "";
  if (r.status === 404 || reason === "NO_ACTIVE_DEVICE") return { status: 409, code: "no_device", message: "Open Spotify on your phone or laptop, then try again." };
  if (reason === "PREMIUM_REQUIRED") return { status: 403, code: "premium_required", message: "Playing from the glasses needs Spotify Premium." };
  if (r.status === 403) return { status: 403, code: "not_allowed", message: err.message || "Spotify refused: is this account on the app's user list?" };
  if (r.status === 429) return { status: 429, code: "rate_limited", message: r.retryIn > 1 ? `Spotify is busy. Try again in ${r.retryIn} s.` : "Spotify is busy. Try again in a moment." };
  return { status: 502, code: "spotify_error", message: err.message || `Spotify answered ${r.status}` };
}

// The album of each track seen in a search or as now playing, so that /api/play can
// start a track inside its album without asking Spotify again.
const albumOfTrack = new Map();

const trackOf = (t) => {
  if (t && t.uri && t.album && t.album.uri) albumOfTrack.set(t.uri, t.album.uri);
  return (
    t && {
      name: t.name,
      artists: (t.artists || []).map((a) => a.name).join(", ") || (t.show && t.show.name) || "",
      album: (t.album && t.album.name) || "",
      imageUrl: ((t.album && t.album.images) || t.images || [])[0]?.url || "",
      uri: t.uri,
      durationMs: t.duration_ms,
    }
  );
};

// The album a track belongs to, or null if Spotify won't say.
async function albumFor(trackUri) {
  if (!trackUri.startsWith("spotify:track:")) return null;
  if (albumOfTrack.has(trackUri)) return albumOfTrack.get(trackUri);
  const r = await spotify("GET", `/tracks/${trackUri.slice("spotify:track:".length)}`);
  const album = r.status === 200 && r.json && r.json.album && r.json.album.uri;
  if (!album) return null;
  albumOfTrack.set(trackUri, album);
  return album;
}

const deviceOf = (d) => d && { id: d.id, name: d.name, type: d.type, active: d.is_active, volume: d.volume_percent };

// Now playing. Every Lens that is running (the glasses, any Lens Studio
// preview) asks for it every few seconds, from several scripts, which is what
// ran into Spotify's limit. The player is asked at most once every
// NOW_PLAYING_TTL_MS, and that answer is shared by every request meanwhile.
// While Spotify is refusing (429), the last answer it gave is used instead.
// Either way the song's position is run on to now, so lyrics keep time.
// A refusal (signed out, not allowed, no device...) is kept as long, so a
// Lens polling into an error doesn't ask Spotify any more often either.
// A playback command makes the next request ask the player again.
// The Mac app is local and has no limit, so its answers are kept only 1 s.
const NOW_PLAYING_TTL_MS = Number(process.env.NOW_PLAYING_TTL_MS || 3000);
const MAC_TTL_MS = Math.min(1000, NOW_PLAYING_TTL_MS);
let lastNowPlaying = null; // {at, until, body}: the player's latest answer, when it came, until when it is used
let lastRefusal = null; // {until, out}: the latest refusal, as sent to the Lens, until when it is used
let askingNowPlaying = null; // the request to the player under way, which callers share
let lastControlAt = 0; // when a playback command last went through

async function webNowPlaying() {
  const r = await spotify("GET", "/me/player?additional_types=episode");
  if (r.status !== 200 && r.status !== 204) return { refused: fail(r) };
  const p = r.status === 200 ? r.json : null;
  return {
    source: "web",
    body: p
      ? { ok: true, playing: p.is_playing, progressMs: p.progress_ms || 0, track: trackOf(p.item), device: deviceOf(p.device) }
      : { ok: true, playing: false, track: null, device: null, progressMs: 0 },
  };
}

// With PLAYER=auto: the Web API, and the Mac app when the Web API refuses.
// If both refuse, the Lens is told the Web API's reason.
async function playerNowPlaying() {
  if (PLAYER === "mac") return macNowPlaying();
  const web = await webNowPlaying();
  if (PLAYER !== "auto") return web;
  if (!web.refused) return using("web", web);
  const mac = await macNowPlaying();
  return mac.refused ? web : using("mac", mac, web.refused);
}

// Logs when PLAYER=auto moves between the Web API and the Mac app, and why.
let playingThrough = "";
function using(source, result, refused) {
  if (source !== playingThrough) {
    playingThrough = source;
    if (source === "mac") console.log(`spotify-bridge: playback now through the Spotify app on this Mac (Spotify's Web API: ${refused.body.code}${secondsBlocked() ? `, for ${secondsBlocked()} s` : ""})`);
    else console.log("spotify-bridge: playback through Spotify's Web API");
  }
  return result;
}

async function askNowPlaying() {
  const started = Date.now();
  const got = await playerNowPlaying();
  // An answer to a question asked before a play or pause may be out of date already: use it once.
  const until = started < lastControlAt ? 0 : Date.now() + (got.source === "mac" ? MAC_TTL_MS : NOW_PLAYING_TTL_MS);
  if (got.refused) {
    lastRefusal = { until, out: got.refused };
    return got.refused;
  }
  lastRefusal = null;
  lastNowPlaying = { at: Date.now(), until, body: got.body };
  return null;
}

async function nowPlaying() {
  let via = "cached";
  let refused = lastRefusal && Date.now() < lastRefusal.until ? lastRefusal.out : null;
  if (!refused && (!lastNowPlaying || Date.now() >= lastNowPlaying.until)) {
    via = askingNowPlaying ? "shared" : "";
    if (!askingNowPlaying) askingNowPlaying = askNowPlaying().finally(() => (askingNowPlaying = null));
    refused = await askingNowPlaying;
  }
  if (refused && (refused.status !== 429 || !lastNowPlaying)) return { ...refused, via };
  if (refused) via = "stale";
  const { at, body } = lastNowPlaying;
  const ran = body.playing && body.track ? Date.now() - at : 0;
  const progressMs = Math.min(body.progressMs + ran, (body.track && body.track.durationMs) || Infinity);
  return { status: 200, body: { ...body, progressMs }, via };
}

// A device to play on when none is active: the phone, then a computer, then anything.
async function pickDevice() {
  const r = await spotify("GET", "/me/player/devices");
  const devices = (r.json && r.json.devices) || [];
  // Nothing active: this Mac's Spotify app first, since that is what the glasses hear.
  const isMac = (d) => d.name === process.env.SPOTIFY_APP_DEVICE || d.type === "Computer";
  const rank = (d) => (d.is_active ? 0 : isMac(d) ? 1 : d.type === "Smartphone" ? 2 : 3);
  return devices.filter((d) => !d.is_restricted).sort((a, b) => rank(a) - rank(b))[0] || null;
}

// Playback commands. When nothing is active, the command is sent again to a
// device picked from the account's list. Spotify refuses (403, "Restriction
// violated") to resume what is already playing or pause what is paused; when
// `done` says the player is already in the wanted state, that counts as done,
// so a second tap from the Lens isn't an error.
async function control(method, pathname, body, done) {
  let r = await spotify(method, pathname, body);
  if (r.status === 404 || (r.json && r.json.error && r.json.error.reason === "NO_ACTIVE_DEVICE")) {
    const d = await pickDevice();
    if (d) r = await spotify(method, `${pathname}${pathname.includes("?") ? "&" : "?"}device_id=${encodeURIComponent(d.id)}`, body);
  }
  if (r.status === 403 && done && !(r.json && r.json.error && r.json.error.reason === "PREMIUM_REQUIRED")) {
    const p = await spotify("GET", "/me/player");
    if (p.status === 200 && p.json && done(p.json)) return { status: 200, body: { ok: true } };
  }
  if (r.status < 200 || r.status >= 300) return fail(r);
  playbackChanged();
  return { status: 200, body: { ok: true } };
}

// After a playback command, the next now-playing request asks the player, so the Lens sees the change at once.
function playbackChanged() {
  lastControlAt = Date.now();
  if (lastNowPlaying) lastNowPlaying.until = 0;
  if (lastRefusal) lastRefusal.until = 0;
}

// ---- The Spotify app on this Mac, through AppleScript (PLAYER=mac) ----

const MAC_DEVICE = { id: "this-mac", name: "Spotify on this Mac", type: "Computer", active: true, volume: null };

function macApp(lines) {
  return new Promise((resolve) => {
    execFile(OSASCRIPT, ["-e", `tell application "Spotify"\n${lines}\nend tell`], { timeout: 8000 }, (err, stdout, stderr) =>
      resolve(err ? { error: String(stderr || err.message).trim() } : { out: String(stdout).replace(/\n$/, "") }),
    );
  });
}

function macFailure(error) {
  console.log(`spotify-bridge: the Spotify app on this Mac didn't answer: ${error}`);
  const blocked = /-1743|not authori[sz]ed|not allowed/i.test(error);
  return {
    status: 502,
    body: {
      ok: false,
      code: blocked ? "mac_app_not_allowed" : "mac_app",
      message: blocked ? "Let the bridge control Spotify: System Settings > Privacy & Security > Automation." : "Open the Spotify app on this Mac, then try again.",
    },
  };
}

async function macNowPlaying() {
  // Fields separated by a character no title contains (ASCII unit separator).
  const r = await macApp(`set d to character id 31
set s to player state as string
if s is "stopped" then return s
set t to current track
return s & d & (name of t) & d & (artist of t) & d & (album of t) & d & (spotify url of t) & d & (duration of t) & d & (player position) & d & (artwork url of t)`);
  if (r.error) return { refused: macFailure(r.error) };
  const f = r.out.split("\x1f");
  if (f.length < 8) return { source: "mac", body: { ok: true, playing: false, track: null, device: MAC_DEVICE, progressMs: 0 } };
  const [state, name, artists, album, uri, duration, position, imageUrl] = f;
  const progressMs = Math.round(Number(position.replace(",", ".")) * 1000) || 0; // the position is written in the Mac's locale
  return {
    source: "mac",
    body: { ok: true, playing: state === "playing", progressMs, track: { name, artists, album, imageUrl, uri, durationMs: Number(duration) || 0 }, device: MAC_DEVICE },
  };
}

async function macControl(lines) {
  const r = await macApp(lines);
  if (r.error) return macFailure(r.error);
  playbackChanged();
  return { status: 200, body: { ok: true } };
}

// A playback command, by PLAYER: `web` sends it through the Web API, `mac`
// lines are the AppleScript for the Mac app. With "auto" the Mac app takes
// over when the Web API refuses; if it refuses too, the Lens gets the Web API's reason.
async function playerControl(web, mac) {
  if (PLAYER === "mac") return macControl(mac);
  const r = await web();
  if (PLAYER !== "auto") return r;
  if (r.status === 200) return using("web", r);
  const m = await macControl(mac);
  return m.status === 200 ? using("mac", m, r) : r;
}

const SPOTIFY_URI = /^spotify:(track|album|playlist|artist|episode|show):[A-Za-z0-9]+$/;

const fail = (r) => {
  const f = failure(r);
  return { status: f.status, body: { ok: false, code: f.code, message: f.message } };
};

// A sign-in link: the bridge keeps the PKCE verifier and the state, so the
// code that comes back can only be redeemed here.
function signInLink() {
  const verifier = b64url(crypto.randomBytes(48));
  const state = b64url(crypto.randomBytes(16));
  pending.set(state, verifier);
  const q = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    code_challenge_method: "S256",
    code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()),
    scope: SCOPES.join(" "),
    state,
  });
  return { state, url: `${ACCOUNTS}/authorize?${q}` };
}

async function finishSignIn(code, verifier) {
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI, code_verifier: verifier });
  saveTokens(keep(t, null));
  const me = await spotify("GET", "/me");
  saveTokens({ ...tokens, user: (me.json && (me.json.display_name || me.json.id)) || "" });
  console.log(`spotify-bridge: signed in as ${tokens.user}`);
  return tokens.user;
}

const routes = {
  // Sign-in from the glasses: the Lens shows this link, the wearer signs in on
  // their phone, then types the code (or the whole address Spotify sent the
  // phone to) into the Lens, which posts it to /api/login/finish.
  "POST /api/login/start": async () => {
    const { state, url } = signInLink();
    lastLensState = state;
    return { status: 200, body: { ok: true, url } };
  },

  "POST /api/login/finish": async (body) => {
    const input = String(body.input || "").trim();
    const code = (/[?&]code=([^&\s#]+)/.exec(input) || [])[1] || input;
    const state = (/[?&]state=([^&\s#]+)/.exec(input) || [])[1] || lastLensState;
    const verifier = pending.get(decodeURIComponent(state));
    if (!code || !verifier) return { status: 400, body: { ok: false, code: "no_sign_in", message: "Start the sign-in again from the glasses." } };
    pending.delete(decodeURIComponent(state));
    try {
      const user = await finishSignIn(decodeURIComponent(code), verifier);
      return { status: 200, body: { ok: true, user } };
    } catch (e) {
      return { status: 400, body: { ok: false, code: "sign_in_failed", message: "That code didn't work. Start the sign-in again." } };
    }
  },

  "GET /api/health": async () => ({ status: 200, body: { ok: true, signedIn: !!(tokens && tokens.refresh_token), user: tokens && tokens.user } }),

  "GET /api/now-playing": () => nowPlaying(),

  "GET /api/devices": async () => {
    const r = await spotify("GET", "/me/player/devices");
    return r.status === 200 ? { status: 200, body: { ok: true, devices: r.json.devices.map(deviceOf) } } : fail(r);
  },

  "GET /api/search": async (_body, url) => {
    const q = (url.searchParams.get("q") || "").trim();
    if (!q) return { status: 400, body: { ok: false, code: "bad_request", message: "q is required" } };
    // Apps in development mode get at most 10 results per type.
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 5, 1), 10);
    const r = await spotify("GET", `/search?type=track&limit=${limit}&q=${encodeURIComponent(q)}`);
    return r.status === 200 ? { status: 200, body: { ok: true, tracks: r.json.tracks.items.map(trackOf) } } : fail(r);
  },

  // {uri} plays a track, {contextUri} an album or playlist; both: that track within it; neither resumes.
  // A track on its own leaves Spotify nothing to skip to (Next does nothing, Previous is
  // "not allowed"), so a track is played inside its album unless a context is given.
  "POST /api/play": async (body) => {
    for (const u of [body.uri, body.contextUri]) {
      if (u && !SPOTIFY_URI.test(u)) return { status: 400, body: { ok: false, code: "bad_request", message: "Not a Spotify URI" } };
    }
    const where = body.deviceId ? `?device_id=${encodeURIComponent(body.deviceId)}` : "";
    const play = (payload) => control("PUT", `/me/player/play${where}`, payload, payload ? null : (p) => p.is_playing);
    if (!body.uri) {
      const payload = body.contextUri ? { context_uri: body.contextUri } : undefined;
      return playerControl(() => play(payload), body.contextUri ? `play track "${body.contextUri}"` : "play");
    }
    const context = body.contextUri || (await albumFor(body.uri));
    if (!context) return playerControl(() => play({ uris: [body.uri] }), `play track "${body.uri}"`);
    return playerControl(
      async () => {
        const r = await play({ context_uri: context, offset: { uri: body.uri } });
        // Should Spotify not find the track in that context, play it on its own.
        return r.body && r.body.code === "spotify_error" ? play({ uris: [body.uri] }) : r;
      },
      `play track "${body.uri}" in context "${context}"`,
    );
  },
  "POST /api/pause": async () => playerControl(() => control("PUT", "/me/player/pause", undefined, (p) => !p.is_playing), "pause"),
  "POST /api/next": async () => playerControl(() => control("POST", "/me/player/next"), "next track"),
  "POST /api/previous": async () => playerControl(() => control("POST", "/me/player/previous"), "previous track"),
};

// Sign-in pages answer only on this laptop: a request through a tunnel
// carries the tunnel's host name.
const onLaptop = (req) => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || "");

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function page(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><meta charset="utf-8"><title>Spotify bridge</title><body style="font:18px system-ui;margin:3em">${text}</body>`);
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 16 * 1024) throw new Error("body too large");
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (url.pathname === "/login" && onLaptop(req)) {
    res.writeHead(302, { Location: signInLink().url });
    return res.end();
  }

  if (url.pathname === "/callback" && onLaptop(req)) {
    const state = url.searchParams.get("state") || "";
    const verifier = pending.get(state);
    pending.delete(state);
    if (url.searchParams.get("error")) return page(res, 400, `Spotify sign-in was not completed: ${url.searchParams.get("error")}.`);
    if (!verifier) return page(res, 400, `This sign-in link has expired. <a href="/login">Start again</a>.`);
    const user = await finishSignIn(url.searchParams.get("code") || "", verifier);
    return page(res, 200, `Signed in to Spotify as <b>${user}</b>. You can close this tab.`);
  }

  const route = routes[`${req.method} ${url.pathname}`];
  if (!route) return send(res, 404, { ok: false, code: "not_found", message: "No such route" });
  if (req.headers["x-bridge-key"] !== bridgeKey) return send(res, 401, { ok: false, code: "bad_key", message: "Wrong or missing X-Bridge-Key" });
  let body = {};
  if (req.method === "POST") {
    try {
      body = await readBody(req);
    } catch {
      return send(res, 400, { ok: false, code: "bad_request", message: "Body must be JSON, at most 16 KB" });
    }
  }
  const out = await route(body, url);
  console.log(`spotify-bridge: ${req.method} ${url.pathname} -> ${out.status}${out.body.code ? " " + out.body.code : ""}${out.via ? ` (${out.via})` : ""}`);
  send(res, out.status, out.body);
}

// ---- Sound in the glasses: Spotify app -> BlackHole -> ffmpeg -> PCM -> WebSocket /stream ----

const CAPTURE_DEVICE = process.env.CAPTURE_DEVICE || "BlackHole 2ch";
const SAMPLE_RATE = 44100; // ffmpeg records 44.1 kHz, 16-bit, stereo
const listeners = new Set(); // WebSocket sockets that said hello with the right key
let capture = null;
let leftover = Buffer.alloc(0);

function findBin(name, override) {
  const candidates = [override, `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

// The Spotify Mac app plays into BlackHole; ffmpeg records it.
function startCapture() {
  if (capture) return;
  const ffmpeg = findBin("ffmpeg", process.env.FFMPEG_PATH);
  if (!ffmpeg) return console.log("spotify-bridge: sound in the glasses is off (brew install ffmpeg blackhole-2ch)");
  capture = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "avfoundation", "-i", `:${CAPTURE_DEVICE}`, "-ac", "2", "-ar", String(SAMPLE_RATE), "-f", "s16le", "-"], { stdio: ["ignore", "pipe", "pipe"] });
  console.log(`spotify-bridge: recording "${CAPTURE_DEVICE}" for the glasses (the Spotify app's output must be set to it)`);
  capture.stdout.on("data", onPcm);
  capture.stderr.on("data", (d) => console.log(`ffmpeg: ${d.toString().trim()}`));
  capture.on("exit", (code, signal) => {
    console.log(`spotify-bridge: recording stopped (${code ?? signal}); restarting in 5 s`);
    if (signal === "SIGABRT") console.log("spotify-bridge: macOS blocked the recording: run the bridge from Terminal and allow it to use the microphone");
    capture = null;
    setTimeout(startCapture, 5000);
  });
}

// Stereo 16-bit -> mono 16-bit, sent to every listener as one binary frame.
function onPcm(chunk) {
  const data = leftover.length ? Buffer.concat([leftover, chunk]) : chunk;
  const frames = Math.floor(data.length / 4);
  leftover = data.subarray(frames * 4);
  if (!listeners.size || !frames) return;
  const mono = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) mono.writeInt16LE((data.readInt16LE(i * 4) + data.readInt16LE(i * 4 + 2)) >> 1, i * 2);
  for (const s of listeners) {
    // A listener that can't keep up skips audio instead of piling up delay.
    if (s.writableLength < 512 * 1024) wsSend(s, 2, mono);
  }
}

// Move playback to this Mac's Spotify app, whose sound reaches the glasses.
// SPOTIFY_APP_DEVICE in .env picks the device by name if there are several computers.
async function playOnThisMac() {
  const r = await spotify("GET", "/me/player/devices");
  if (r.status !== 200) return;
  const devices = (r.json && r.json.devices) || [];
  const d = devices.find((x) => x.name === process.env.SPOTIFY_APP_DEVICE) || devices.find((x) => x.type === "Computer");
  if (!d) return console.log("spotify-bridge: open the Spotify app on this Mac so playback can move to it");
  if (d.is_active) return;
  // Move it without playing: in the Lens the music starts only when the wearer opens the room.
  const t = await spotify("PUT", "/me/player", { device_ids: [d.id], play: false });
  console.log(`spotify-bridge: playback moved to "${d.name}", paused (${t.status})`);
}

// Minimal WebSocket server (RFC 6455): binary/text out, hello/ping/close in.
function wsSend(socket, opcode, payload) {
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) head = Buffer.from([0x80 | opcode, 126, len >> 8, len & 255]);
  else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  socket.write(Buffer.concat([head, payload]));
}

function onStreamUpgrade(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) return socket.destroy();
  const accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  let buf = Buffer.alloc(0);
  const drop = () => listeners.delete(socket);
  socket.on("close", drop);
  socket.on("error", drop);
  socket.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2) {
      const opcode = buf[0] & 15;
      let len = buf[1] & 127;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        off = 10;
      }
      const masked = buf[1] & 128;
      if (buf.length < off + (masked ? 4 : 0) + len) return;
      const mask = masked ? buf.subarray(off, off + 4) : null;
      off += masked ? 4 : 0;
      const payload = Buffer.from(buf.subarray(off, off + len));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      buf = buf.subarray(off + len);
      if (opcode === 8) {
        wsSend(socket, 8, Buffer.alloc(0));
        return socket.end();
      }
      if (opcode === 9) wsSend(socket, 10, payload);
      if (opcode === 1) {
        // First message: {"type":"hello","key":"<bridge key>"}
        let msg = {};
        try {
          msg = JSON.parse(payload.toString("utf8"));
        } catch {}
        if (msg.type === "hello" && msg.key === bridgeKey) {
          listeners.add(socket);
          wsSend(socket, 1, Buffer.from(JSON.stringify({ type: "format", sampleRate: SAMPLE_RATE, channels: 1, bits: 16 })));
          console.log(`spotify-bridge: glasses listening (${listeners.size})`);
          startCapture();
          // With PLAYER=mac, or while the Web API refuses, the bridge plays on this Mac's app anyway.
          if (PLAYER !== "mac" && !secondsBlocked()) playOnThisMac().catch((e) => console.log(`spotify-bridge: couldn't move playback: ${e.message}`));
        } else if (!listeners.has(socket)) {
          wsSend(socket, 1, Buffer.from(JSON.stringify({ type: "error", message: "Wrong bridge key" })));
          wsSend(socket, 8, Buffer.alloc(0));
          return socket.end();
        }
      }
    }
  });
}

http
  .createServer((req, res) =>
    handle(req, res).catch((e) => {
      console.error(`spotify-bridge: ${req.method} ${req.url} failed: ${e.message}`);
      if (!res.headersSent) send(res, 502, { ok: false, code: "bridge_error", message: e.message });
    }),
  )
  .on("upgrade", (req, socket) => {
    if (new URL(req.url, "http://x").pathname === "/stream") onStreamUpgrade(req, socket);
    else socket.destroy();
  })
  .listen(PORT, "127.0.0.1", () => {
    console.log(`spotify-bridge: listening on http://127.0.0.1:${PORT}`);
    const players = { auto: "Spotify's Web API, or the Spotify app on this Mac when the Web API refuses", web: "Spotify's Web API only", mac: "the Spotify app on this Mac only (AppleScript)" };
    console.log(`spotify-bridge: playback through ${players[PLAYER] || `?? unknown PLAYER=${PLAYER}, using the Web API`}`);
    console.log(`spotify-bridge: ${tokens && tokens.refresh_token ? `signed in as ${tokens.user || "?"}` : `sign in: http://127.0.0.1:${PORT}/login`}`);
    console.log(`spotify-bridge: bridge key ${bridgeKey}`);
  });
