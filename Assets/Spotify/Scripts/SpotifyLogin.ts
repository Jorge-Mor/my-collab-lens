// Spotify login for Specs using Authorization Code + PKCE (no client secret in the Lens).
// Flow: startLogin() -> Lens shows a link -> user opens it on their phone and logs in ->
// Spotify redirects to redirectUri with ?code=... -> user pastes that code (or the whole
// redirected address) into the Lens keyboard -> submitCode() exchanges it for a token.
// The refresh token is kept in persistent storage so the login survives restarts.
// When SpotifyController has a bridge set, the same steps go through the laptop
// bridge instead: it makes the link, redeems the code and keeps the sign-in.

import { SpotifyController } from "./SpotifyController";

const SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing";
const AUTH_URL = "https://accounts.spotify.com/authorize";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const KEY_REFRESH = "spotify_refresh_token";

@component
export class SpotifyLogin extends BaseScriptComponent {
  @input
  spotify: SpotifyController;

  @input
  @hint("Client ID of the Spotify developer app (public, not a secret).")
  clientId: string = "";

  @input
  @hint("Must be registered exactly in the Spotify app's Redirect URIs.")
  redirectUri: string = "http://127.0.0.1:8888/callback";

  @input
  @hint("Optional Text that shows the login link / status.")
  @allowUndefined
  statusText: Text;

  private internetModule: InternetModule = require("LensStudio:InternetModule");
  private verifier: string = "";
  private refreshToken: string = "";
  private expiresAt: number = 0;

  public onLoginLink: ((url: string) => void) | null = null;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      if (this.spotify && this.spotify.bridge) {
        this.checkBridgeSignIn();
        return;
      }
      this.refreshToken = this.loadRefreshToken();
      if (this.refreshToken && this.clientId) {
        this.refresh();
      } else {
        this.startLogin();
      }
    });
    this.createEvent("UpdateEvent").bind(() => {
      if (this.refreshToken && this.expiresAt > 0 && getTime() > this.expiresAt - 60) {
        this.expiresAt = 0;
        this.refresh();
      }
    });
  }

  /** Builds the login link and reports it. Open it on the phone. */
  public startLogin(): string {
    if (this.spotify && this.spotify.bridge) {
      this.startBridgeLogin();
      return "";
    }
    if (!this.clientId) {
      this.setStatus("Spotify: Client ID is empty");
      return "";
    }
    this.verifier = randomString(64);
    const challenge = base64Url(sha256(this.verifier));
    const url =
      AUTH_URL +
      "?client_id=" + encodeURIComponent(this.clientId) +
      "&response_type=code" +
      "&redirect_uri=" + encodeURIComponent(this.redirectUri) +
      "&code_challenge_method=S256" +
      "&code_challenge=" + challenge +
      "&scope=" + encodeURIComponent(SCOPES);
    print("[SpotifyLogin] Open on your phone: " + url);
    this.setStatus("Open the link on your phone, log in, then enter the code");
    if (this.onLoginLink) this.onLoginLink(url);
    return url;
  }

  /** Opens the system keyboard so the user can paste the code. */
  public openCodeKeyboard(): void {
    const sys: any = (global as any).textInputSystem;
    if (!sys) {
      this.setStatus("Spotify: keyboard not available here");
      return;
    }
    const options: any = new (TextInputSystem as any).KeyboardOptions();
    options.enablePreview = true;
    options.onReturnKeyPressed = () => sys.dismissKeyboard();
    let typed = "";
    options.onTextChanged = (text: string) => {
      typed = text;
    };
    options.onKeyboardStateChanged = (isOpen: boolean) => {
      if (!isOpen && typed) this.submitCode(typed);
    };
    sys.requestKeyboard(options);
  }

  /** Accepts the bare code or the whole redirected address. */
  public async submitCode(input: string): Promise<void> {
    if (this.spotify && this.spotify.bridge) {
      this.setStatus("Spotify: signing in...");
      const r: any = await this.spotify.bridge.loginFinish(input);
      this.setStatus(r.ok ? "Spotify: signed in as " + r.user : "Spotify: " + r.message);
      return;
    }
    const match = /[?&]code=([^&\s]+)/.exec(input);
    const code = match ? decodeURIComponent(match[1]) : input.trim();
    if (!code || !this.verifier) {
      this.setStatus("Spotify: start the login first");
      return;
    }
    const body =
      "grant_type=authorization_code" +
      "&code=" + encodeURIComponent(code) +
      "&redirect_uri=" + encodeURIComponent(this.redirectUri) +
      "&client_id=" + encodeURIComponent(this.clientId) +
      "&code_verifier=" + encodeURIComponent(this.verifier);
    await this.tokenRequest(body);
  }

  // ---- Sign-in through the laptop bridge (SpotifyController.bridge set) ----
  // The bridge makes the link and keeps the sign-in; the Lens holds no Spotify token.

  private async checkBridgeSignIn(): Promise<void> {
    const r: any = await this.spotify.bridge.health();
    if (!r.ok) this.setStatus("Spotify: " + r.message);
    else if (r.signedIn) this.setStatus("Spotify: signed in as " + (r.user || "?"));
    else this.setStatus("Spotify: press Log in to sign in");
  }

  private async startBridgeLogin(): Promise<void> {
    const r: any = await this.spotify.bridge.loginStart();
    if (!r.ok) {
      this.setStatus("Spotify: " + r.message);
      return;
    }
    print("[SpotifyLogin] Open on your phone: " + r.url);
    this.setStatus("Open the link on your phone, log in, then enter the code");
    if (this.onLoginLink) this.onLoginLink(r.url);
  }

  private async refresh(): Promise<void> {
    const body =
      "grant_type=refresh_token" +
      "&refresh_token=" + encodeURIComponent(this.refreshToken) +
      "&client_id=" + encodeURIComponent(this.clientId);
    await this.tokenRequest(body);
  }

  private async tokenRequest(body: string): Promise<void> {
    try {
      const res = await this.internetModule.fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (res.status !== 200) {
        this.setStatus("Spotify: login failed (" + res.status + ")");
        return;
      }
      const json = await res.json();
      this.spotify.setAccessToken(json.access_token);
      this.expiresAt = getTime() + (json.expires_in || 3600);
      if (json.refresh_token) {
        this.refreshToken = json.refresh_token;
        this.saveRefreshToken(this.refreshToken);
      }
      this.setStatus("Spotify: logged in");
    } catch (e) {
      this.setStatus("Spotify: login error " + e);
    }
  }

  private loadRefreshToken(): string {
    try {
      return global.persistentStorageSystem.store.getString(KEY_REFRESH) || "";
    } catch (e) {
      return "";
    }
  }

  private saveRefreshToken(token: string): void {
    try {
      global.persistentStorageSystem.store.putString(KEY_REFRESH, token);
    } catch (e) {
      print("[SpotifyLogin] could not save login: " + e);
    }
  }

  private setStatus(message: string): void {
    print("[SpotifyLogin] " + message);
    if (this.statusText) this.statusText.text = message;
  }
}

// ---- PKCE helpers (no crypto module in the Lens runtime) ----

function randomString(length: number): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  let out = "";
  for (let i = 0; i < length; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
  return out;
}

function base64Url(bytes: number[]): string {
  const tbl = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    out += tbl[b0 >> 2];
    out += tbl[((b0 & 3) << 4) | ((b1 || 0) >> 4)];
    if (i + 1 < bytes.length) out += tbl[((b1 & 15) << 2) | ((b2 || 0) >> 6)];
    if (i + 2 < bytes.length) out += tbl[b2 & 63];
  }
  return out;
}

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

// SHA-256 of an ASCII string, returned as 32 bytes.
function sha256(ascii: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < ascii.length; i++) bytes.push(ascii.charCodeAt(i) & 0xff);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);

  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + w[i]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
  }
  const out: number[] = [];
  for (const v of h) out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  return out;
}
