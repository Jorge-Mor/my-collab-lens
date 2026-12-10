#!/usr/bin/env node
// Spotify bridge: lets the Lens control playback on the wearer's Spotify.
//
// The Lens can't sign in to Spotify or call it directly, so this small
// server on the laptop holds the Spotify sign-in and turns the Lens's
// requests into Spotify Web API calls. Music plays on whatever device runs
// Spotify for that account (phone, laptop, speaker): Spotify doesn't hand
// its audio to other apps, so it never comes out of the glasses.
//
//   node tools/spotify-bridge/bridge.mjs
//   1. open http://127.0.0.1:8888/login on this laptop and sign in (once;
//      the sign-in is kept in .tokens.json)
//   2. give the bridge an HTTPS address for the Lens, e.g.
//      ssh -p 443 -R0:localhost:8888 free.pinggy.io
//   3. set SpotifyClient's Base Url to that address and Bridge Key to the
//      key this prints
// Step 1 can also be done from the glasses: Log in on the Lens panel shows a
// Spotify link (POST /api/login/start); after signing in on the phone, type the
// code into the Lens, which sends it to POST /api/login/finish.
//
// Sound in the glasses (optional), streamed to the Lens over a WebSocket at
// /stream (mono 16-bit PCM). Two sources (AUDIO_SOURCE in .env):
//   capture (default): the Spotify Mac app plays into the BlackHole loopback
//     device (set the app's output, or System Settings > Sound > Output, to
//     "BlackHole 2ch") and ffmpeg records it. brew install blackhole-2ch ffmpeg.
//     The first time, macOS asks to let Terminal use the microphone: allow it
//     (that is how BlackHole is read). Run the bridge from Terminal for this.
//   librespot: runs librespot as a speaker named "Specs" (brew install
//     librespot). Spotify currently refuses it the keys to decode songs.
// Both are unofficial uses of Spotify: fine for a personal demo, not for a
// published Lens.
//
// Sign-in is Spotify's Authorization Code flow with PKCE: it needs the app's
// client ID and no client secret. Playback control needs Spotify Premium.
// No dependencies; Node 18 or newer.
import { spawn } from "node:child_process";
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

// One Spotify Web API call. A 401 forces a token refresh and one retry.
async function spotify(method, pathname, body) {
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
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json };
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
  if (r.status === 429) return { status: 429, code: "rate_limited", message: "Spotify is busy. Try again in a moment." };
  return { status: 502, code: "spotify_error", message: err.message || `Spotify answered ${r.status}` };
}

const trackOf = (t) =>
  t && {
    name: t.name,
    artists: (t.artists || []).map((a) => a.name).join(", ") || (t.show && t.show.name) || "",
    album: (t.album && t.album.name) || "",
    imageUrl: ((t.album && t.album.images) || t.images || [])[0]?.url || "",
    uri: t.uri,
    durationMs: t.duration_ms,
  };

const deviceOf = (d) => d && { id: d.id, name: d.name, type: d.type, active: d.is_active, volume: d.volume_percent };

// A device to play on when none is active: the phone, then a computer, then anything.
async function pickDevice() {
  const r = await spotify("GET", "/me/player/devices");
  const devices = (r.json && r.json.devices) || [];
  const rank = (d) => (d.is_active ? 0 : d.type === "Smartphone" ? 1 : d.type === "Computer" ? 2 : 3);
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
  return r.status >= 200 && r.status < 300 ? { status: 200, body: { ok: true } } : fail(r);
}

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

  "GET /api/now-playing": async () => {
    const r = await spotify("GET", "/me/player?additional_types=episode");
    if (r.status === 204) return { status: 200, body: { ok: true, playing: false, track: null, device: null, progressMs: 0 } };
    if (r.status !== 200) return fail(r);
    const p = r.json;
    return { status: 200, body: { ok: true, playing: p.is_playing, progressMs: p.progress_ms || 0, track: trackOf(p.item), device: deviceOf(p.device) } };
  },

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

  // {uri} plays a track, {contextUri} an album or playlist; neither resumes.
  "POST /api/play": async (body) => {
    const payload = body.uri ? { uris: [body.uri] } : body.contextUri ? { context_uri: body.contextUri } : undefined;
    const where = body.deviceId ? `?device_id=${encodeURIComponent(body.deviceId)}` : "";
    return control("PUT", `/me/player/play${where}`, payload, payload ? null : (p) => p.is_playing);
  },
  "POST /api/pause": async () => control("PUT", "/me/player/pause", undefined, (p) => !p.is_playing),
  "POST /api/next": async () => control("POST", "/me/player/next"),
  "POST /api/previous": async () => control("POST", "/me/player/previous"),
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
  console.log(`spotify-bridge: ${req.method} ${url.pathname} -> ${out.status}${out.body.code ? " " + out.body.code : ""}`);
  send(res, out.status, out.body);
}

// ---- Sound in the glasses: (Spotify app -> BlackHole -> ffmpeg | librespot) -> PCM -> WebSocket /stream ----

const AUDIO_SOURCE = process.env.AUDIO_SOURCE || "capture"; // "capture" or "librespot"
const CAPTURE_DEVICE = process.env.CAPTURE_DEVICE || "BlackHole 2ch";
const SPEAKER_NAME = process.env.SPEAKER_NAME || "Specs";
const LIBRESPOT_CACHE = path.join(HERE, ".librespot");
const SAMPLE_RATE = 44100; // both sources give 44.1 kHz, 16-bit, stereo
const listeners = new Set(); // WebSocket sockets that said hello with the right key
let librespot = null;
let capture = null;
let leftover = Buffer.alloc(0);

function findBin(name, override) {
  const candidates = [override, `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, path.join(process.env.HOME || "", `.cargo/bin/${name}`)];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function startAudio() {
  if (AUDIO_SOURCE === "librespot") startLibrespot();
  else startCapture();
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

function startLibrespot() {
  if (librespot) return;
  const bin = findBin("librespot", process.env.LIBRESPOT_PATH);
  if (!bin) return console.log("spotify-bridge: sound in the glasses is off (install librespot: brew install librespot)");
  const args = process.env.LIBRESPOT_ARGS
    ? process.env.LIBRESPOT_ARGS.split(" ").filter(Boolean)
    : ["--name", SPEAKER_NAME, "--device-type", "speaker", "--backend", "pipe", "--format", "S16", "--bitrate", "160", "--initial-volume", "100", "--cache", LIBRESPOT_CACHE, "--disable-audio-cache", "--enable-oauth"];
  librespot = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
  console.log(`spotify-bridge: speaker "${SPEAKER_NAME}" starting (librespot)`);
  librespot.stdout.on("data", onPcm);
  // librespot's own messages, including its one-time sign-in link.
  librespot.stderr.on("data", (d) => {
    for (const line of d.toString().split("\n")) if (/error|warn|http|oauth|auth|connect|loading|<.*>/i.test(line)) console.log(`librespot: ${line.trim()}`);
  });
  librespot.on("exit", (code) => {
    console.log(`spotify-bridge: librespot stopped (${code}); restarting in 5 s`);
    librespot = null;
    setTimeout(startLibrespot, 5000);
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

// Move playback to the device whose sound reaches the glasses: this Mac's
// Spotify app (capture) or the "Specs" speaker (librespot).
async function playOnSpeaker() {
  const r = await spotify("GET", "/me/player/devices");
  const devices = (r.json && r.json.devices) || [];
  const d =
    AUDIO_SOURCE === "librespot"
      ? devices.find((x) => x.name === SPEAKER_NAME)
      : devices.find((x) => x.name === process.env.SPOTIFY_APP_DEVICE) || devices.find((x) => x.type === "Computer" && x.name !== SPEAKER_NAME);
  if (!d) {
    return console.log(
      AUDIO_SOURCE === "librespot"
        ? `spotify-bridge: speaker "${SPEAKER_NAME}" isn't on the account yet (is librespot signed in?)`
        : "spotify-bridge: open the Spotify app on this Mac so playback can move to it",
    );
  }
  if (d.is_active) return;
  const t = await spotify("PUT", "/me/player", { device_ids: [d.id], play: true });
  console.log(`spotify-bridge: playback moved to "${d.name}" (${t.status})`);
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
          startAudio();
          playOnSpeaker().catch((e) => console.log(`spotify-bridge: couldn't move playback: ${e.message}`));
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
    if (AUDIO_SOURCE === "librespot") startLibrespot();
    console.log(`spotify-bridge: listening on http://127.0.0.1:${PORT}`);
    console.log(`spotify-bridge: ${tokens && tokens.refresh_token ? `signed in as ${tokens.user || "?"}` : `sign in: http://127.0.0.1:${PORT}/login`}`);
    console.log(`spotify-bridge: bridge key ${bridgeKey}`);
  });
