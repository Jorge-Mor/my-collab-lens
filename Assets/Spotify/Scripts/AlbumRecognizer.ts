// Recognizes the album or song showing on someone's phone and plays it in the glasses.
// Flow: SPECS color camera -> a JPEG every few seconds -> Gemini (through the Remote Service
// Gateway) names the artist / album / track it sees -> once the same answer comes back
// `confirmMatches` times (or once, at instantConfidence if that is on), search Spotify through the bridge and
// play the best hit. Frames are high-quality JPEGs (Image Size, at most 756 px on SPECS).
// Everything after that already exists: playback lands on the laptop's Spotify app, the bridge
// streams it and SpotifyAudioStream plays it in the glasses; refreshNowPlaying() makes SpotifyController report
// the new album art, so AlbumArtSpatializer turns it into the 3D spatial image right away.
// With autoPlay off, it stops after finding the track and only fires onRecognized (AlbumThrowFlow
// then plays it when the cover is thrown at the glasses).
// Needs the Google token in RemoteServiceGatewayCredentials (Gemini uses it), and SPECS (or Preview
// with a camera).
// Camera frames only go to the Remote Service Gateway, the path SPECS allows for camera + AI.

import { Gemini } from "RemoteServiceGateway.lspkg/HostedExternal/Gemini";
import { GoogleGenAITypes } from "RemoteServiceGateway.lspkg/HostedExternal/GoogleGenAITypes";
import { SpotifyClient, SpotifyFailure, SpotifyTrack } from "./SpotifyClient";
import { SpotifyController } from "./SpotifyController";
import { FlowStep, FlowTone, reportFlow } from "./FlowReport";

const LOG_TAG = "[AlbumRecognizer]";

const PROMPT = `This photo is from the camera of smart glasses. The wearer is holding up a phone
(usually an iPhone) whose screen shows an album cover, about an arm's length away.

Expect the phone to be small in the frame, tilted, partly covered by fingers, and the screen to
have glare, reflections, moire or a dark border. The cover may fill the screen, or sit inside a
music app (Spotify, Apple Music, a now-playing screen, a search result or a photo of the cover).
Treat any square artwork on a phone or screen as a likely album cover.

Identify the album from the artwork itself: you know the covers of well-known albums, so name it
even when no text is readable. Use any readable text (artist, album or song title) to confirm.

Answer with JSON only:
{"cover_visible": boolean, "found": boolean, "artist": string, "album": string, "track": string, "confidence": number}
- "cover_visible": true if any album artwork is visible on a phone or screen, even if you can't name it.
- "found": true if you can name the artist and the album (or the song).
- "album": the album the cover belongs to; "" if unknown.
- "track": only if a song title is readable on screen; otherwise "".
- "confidence": 0..1 that the artist and album/track are right. Give your best guess with an honest
  confidence rather than "found": false when you are fairly sure.
- No artwork in view: {"cover_visible": false, "found": false, "artist": "", "album": "", "track": "", "confidence": 0}.`;

/** Scans that see nothing usable before the matches so far are dropped. */
const MAX_MISSES = 3;

/** One scan: what it named, if anything, and whether album art was in view at all. */
type Scan = { seen: Recognition | null; coverVisible: boolean };

export interface Recognition {
  artist: string;
  album: string;
  track: string;
  confidence: number;
}

@component
export class AlbumRecognizer extends BaseScriptComponent {
  @input
  @hint("SpotifyController that plays the match and reports it to the 3D spatializer.")
  spotify: SpotifyController;

  @input
  @allowUndefined
  @hint("Optional: the bridge client used for search. Found in the scene if empty.")
  bridge: SpotifyClient;

  @input
  @allowUndefined
  @hint("Optional: a Text that shows what the scanner sees.")
  statusText: Text;

  @input
  @hint("Start scanning as soon as the Lens starts.")
  autoStart: boolean = true;

  @input
  @hint("Seconds between camera frames sent for recognition.")
  scanIntervalSeconds: number = 2.5;

  @input
  @hint("Same answer this many times before playing (stops false triggers). Scans that see nothing in between don't reset it.")
  confirmMatches: number = 2;

  @input
  @hint("Minimum model confidence (0..1) that counts as a match.")
  minConfidence: number = 0.5;

  @input
  @hint("One answer at or above this confidence (0..1) confirms on its own. Above 1 (the default) it is off: the model says 0.9 for wrong guesses too, while right answers come back scan after scan.")
  instantConfidence: number = 2;

  @input
  @hint("Camera frame size (smaller side, px). A phone at arm's length is small in the frame, so it needs detail. SPECS gives at most 756.")
  imageSize: number = 756;

  @input
  @hint("Share of the frame's width and height sent to the model, from its middle, where the phone is held: the cover gets more of the model's attention. 1 sends the whole frame.")
  cropToCentre: number = 0.6;

  @input
  @hint("Gemini model used through the Remote Service Gateway.")
  model: string = "gemini-2.5-flash";

  @input
  @hint("Play the match right away. Off: only find it and fire onRecognized (e.g. for AlbumThrowFlow).")
  autoPlay: boolean = true;

  // Fired once a match is confirmed and found on Spotify (and, with autoPlay, playback was requested).
  public onRecognized: ((seen: Recognition, track: SpotifyTrack) => void) | null = null;

  private cameraModule: CameraModule = require("LensStudio:CameraModule");
  private cameraTexture: Texture | null = null;
  private scanning = false;
  private busy = false;
  private sinceLastScan = 0;
  private candidateKey = "";
  private candidateHits = 0;
  private playedKey = "";
  private frames = 0;
  private noFrameWait = 0;
  private scans = 0;
  private misses = 0; // scans in a row with no usable answer since the last match
  private candidateTrack = ""; // a song title read on screen by any answer that agreed
  private cropped: Texture | null = null; // the middle of the frame, reused while the size holds
  private cropPixels: Uint8Array | null = null;
  private cropNoted = false;
  private cropBroken = false;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      if (!this.bridge) this.bridge = findSpotifyClient();
      if (this.autoStart) this.start();
    });
    this.createEvent("UpdateEvent").bind(() => this.tick());
  }

  // Start looking for album art. Safe to call more than once.
  public start(): void {
    if (!this.cameraTexture) {
      const request = CameraModule.createCameraRequest();
      request.cameraId = CameraModule.CameraId.Default_Color;
      // A phone held at arm's length covers a small part of the frame, so more pixels help, but
      // SPECS cameras give at most 756: a bigger request throws and the recognizer never starts.
      request.imageSmallerDimension = Math.min(this.imageSize, 756);
      this.cameraTexture = this.cameraModule.requestCamera(request);
      // Scan only real frames. On Specs a Lens that also uses the internet gets no camera frames
      // until the wearer allows it (permission prompt, or Extended Permissions in the Spectacles app).
      (this.cameraTexture.control as CameraTextureProvider).onNewFrame.add(() => {
        if (this.frames === 0) print(`${LOG_TAG} camera frames arriving`);
        this.frames++;
      });
    }
    this.scanning = true;
    this.sinceLastScan = this.scanIntervalSeconds; // scan on the next frame
    this.resetCandidate();
    this.status("Show an album cover on your phone");
    print(`${LOG_TAG} scanning`);
  }

  public stop(): void {
    this.scanning = false;
    this.resetCandidate();
    print(`${LOG_TAG} stopped`);
  }

  // Lets the same album play again (e.g. after a reset in the demo).
  public forgetLastMatch(): void {
    this.playedKey = "";
  }

  // Treats `seen` as a confirmed match, without the camera (testing in Preview).
  public async injectRecognition(seen: Recognition): Promise<void> {
    print(`${LOG_TAG} injected: ${seen.track || seen.album} - ${seen.artist}`);
    await this.onConfirmed(seen, normalize(`${seen.artist}|${seen.album || seen.track}`));
  }

  private tick(): void {
    if (!this.scanning || this.busy || !this.cameraTexture) return;
    if (this.frames === 0) {
      this.noFrameWait += getDeltaTime();
      if (this.noFrameWait >= 5) {
        this.noFrameWait = 0;
        print(`${LOG_TAG} no camera frames yet: on Specs, accept the camera permission or turn on Extended Permissions in the Spectacles app`);
        this.status("Camera is off: allow camera access for this Lens", FlowStep.Scan, "error");
      }
      return;
    }
    this.sinceLastScan += getDeltaTime();
    if (this.sinceLastScan < this.scanIntervalSeconds) return;
    this.sinceLastScan = 0;
    this.scanFrame();
  }

  private scanFrame(): void {
    this.busy = true;
    Base64.encodeTextureAsync(
      this.frameToSend(),
      (jpeg) => {
        if (!jpeg) {
          this.busy = false;
          return;
        }
        this.recognize(jpeg)
          .then((seen) => this.onScanResult(seen))
          .catch((e) => {
            print(`${LOG_TAG} recognition failed: ${describeError(e)}`);
            this.status(`Recognition failed: ${describeError(e)}`, FlowStep.Scan, "error");
          })
          .then(() => (this.busy = false));
      },
      () => {
        print(`${LOG_TAG} could not encode camera frame`);
        this.busy = false;
      },
      CompressionQuality.HighQuality, // the screen's artwork survives; intermediate smeared it
      EncodingType.Jpg
    );
  }

  private async recognize(jpegBase64: string): Promise<Scan> {
    const request: GoogleGenAITypes.Gemini.Models.GenerateContentRequest = {
      model: this.model,
      type: "generateContent",
      body: {
        contents: [
          {
            role: "user",
            parts: [{ text: PROMPT }, { inlineData: { mimeType: "image/jpeg", data: jpegBase64 } }],
          },
        ],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      },
    };
    const response = await Gemini.models(request);
    const text = response?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    try {
      // Some replies wrap the JSON in a code fence despite the JSON mime type.
      const json = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      const coverVisible = !!json.cover_visible || !!json.found;
      if (!json.found) return { seen: null, coverVisible };
      const seen: Recognition = {
        artist: String(json.artist || "").trim(),
        album: String(json.album || "").trim(),
        track: String(json.track || "").trim(),
        confidence: Number(json.confidence) || 0,
      };
      if (!seen.artist || (!seen.album && !seen.track)) return { seen: null, coverVisible };
      return { seen, coverVisible: true };
    } catch (e) {
      print(`${LOG_TAG} unexpected model reply: ${text.slice(0, 200)}`);
      return { seen: null, coverVisible: false };
    }
  }

  private async onScanResult({ seen, coverVisible }: Scan): Promise<void> {
    this.scans++;
    if (seen) print(`${LOG_TAG} sees ${seen.track || seen.album} - ${seen.artist} (${seen.confidence.toFixed(2)})`);
    else if (coverVisible) {
      print(`${LOG_TAG} sees album art on a screen but can't name it yet (scan ${this.scans})`);
      this.status("Seeing a cover: hold the phone still, a little closer", FlowStep.Scan, "warn");
    } else {
      if (this.scans % 5 === 1) print(`${LOG_TAG} no album in view (scan ${this.scans})`);
      this.status(`Looking for an album... (scan ${this.scans})`);
    }

    if (seen && seen.confidence < this.minConfidence) {
      this.status(`Not sure: ${seen.track || seen.album}? (${pct(seen.confidence)})`, FlowStep.Match, "warn");
    }
    if (!seen || seen.confidence < this.minConfidence) {
      // A blurry or angled frame in between doesn't undo the matches so far; only a
      // different answer does. Too many misses in a row and it starts over.
      this.misses++;
      if (this.misses >= MAX_MISSES) this.resetCandidate();
      return;
    }
    this.misses = 0;
    // Answers are counted by album: one scan may read the song title ("See You Again") and the
    // next only know the cover ("Flower Boy"); they are the same album and agree.
    const key = normalize(`${seen.artist}|${seen.album || seen.track}`);
    if (key === this.playedKey) return; // already playing this one
    if (key === this.candidateKey) this.candidateHits++;
    else {
      this.candidateKey = key;
      this.candidateHits = 1;
      this.candidateTrack = "";
    }
    if (seen.track) this.candidateTrack = seen.track;
    const needed = seen.confidence >= this.instantConfidence ? 1 : this.confirmMatches;
    this.status(
      `Seeing ${seen.track || seen.album} - ${seen.artist} (${pct(seen.confidence)}, ${this.candidateHits}/${needed})`,
      FlowStep.Match
    );
    // An answer has to come back confirmMatches times (or be over instantConfidence, if that is on):
    // when the cover is unclear the model names a different famous album each scan, all at ~0.9.
    if (this.candidateHits < this.confirmMatches && seen.confidence < this.instantConfidence) return;

    // A song title read by an earlier agreeing answer picks the song; otherwise the album's top hit.
    const best: Recognition = seen.track || !this.candidateTrack ? seen : { ...seen, track: this.candidateTrack };
    print(`${LOG_TAG} confirmed ${key}${best.track ? ` (song: ${best.track})` : ""} (${seen.confidence.toFixed(2)})`);
    this.status(`Got it: ${best.track || best.album} - ${best.artist}`, FlowStep.Match, "good");
    this.resetCandidate();
    await this.onConfirmed(best, key);
  }

  private async onConfirmed(seen: Recognition, key: string): Promise<void> {
    if (!this.bridge) this.bridge = findSpotifyClient();
    this.status(`Finding ${seen.track || seen.album} on Spotify...`, FlowStep.Spotify);
    const track = await this.findTrack(seen);
    if (!track) {
      this.status(`Couldn't find "${seen.track || seen.album}" on Spotify`, FlowStep.Spotify, "error");
      return;
    }
    this.playedKey = key;
    if (!this.autoPlay) {
      print(`${LOG_TAG} found ${track.name} - ${track.artists} (waiting to play)`);
      if (this.onRecognized) this.onRecognized(seen, track);
      return;
    }
    this.status(`Playing ${track.name} - ${track.artists}`, FlowStep.Spotify, "good");
    await this.spotify.playUri(track.uri);
    // Give Spotify a moment to switch, then push the new album art to the 3D spatializer now
    // instead of waiting for the next poll.
    const delayed = this.createEvent("DelayedCallbackEvent");
    delayed.bind(() => this.spotify.refreshNowPlaying());
    delayed.reset(1.0);
    if (this.onRecognized) this.onRecognized(seen, track);
  }

  // Most specific query first; falls back to looser ones.
  private async findTrack(seen: Recognition): Promise<SpotifyTrack | null> {
    if (!this.bridge) {
      print(`${LOG_TAG} no SpotifyClient (bridge) in the scene`);
      return null;
    }
    const queries: string[] = [];
    if (seen.track) queries.push(`track:${seen.track} artist:${seen.artist}`);
    if (seen.album) queries.push(`album:${seen.album} artist:${seen.artist}`);
    queries.push(`${seen.track || seen.album} ${seen.artist}`);
    for (const q of queries) {
      const res = await this.bridge.search(q, 5);
      if (!res.ok) {
        print(`${LOG_TAG} search failed: ${(res as SpotifyFailure).message}`);
        continue;
      }
      const tracks = res.tracks;
      if (tracks.length === 0) continue;
      // For an album cover, prefer a track that is actually on that album.
      const onAlbum = seen.album ? tracks.find((t) => normalize(t.album) === normalize(seen.album)) : undefined;
      return onAlbum || tracks[0];
    }
    return null;
  }

  private resetCandidate(): void {
    this.candidateKey = "";
    this.candidateHits = 0;
    this.candidateTrack = "";
    this.misses = 0;
  }

  /**
   * The middle of the camera frame (cropToCentre of its width and height), where the phone is held,
   * so the model spends its attention on the cover. The whole frame if cropping is off or fails.
   */
  private frameToSend(): Texture {
    const whole = this.cameraTexture as Texture;
    const share = Math.min(Math.max(this.cropToCentre, 0.2), 1);
    if (share >= 0.999 || this.cropBroken) return whole;
    try {
      const copy = ProceduralTextureProvider.createFromTexture(whole);
      const w = copy.getWidth();
      const h = copy.getHeight();
      const cw = Math.round(w * share);
      const ch = Math.round(h * share);
      if (!this.cropped || this.cropped.getWidth() !== cw || this.cropped.getHeight() !== ch) {
        this.cropped = ProceduralTextureProvider.createWithFormat(cw, ch, TextureFormat.RGBA8Unorm);
        this.cropPixels = new Uint8Array(cw * ch * 4);
      }
      (copy.control as ProceduralTextureProvider).getPixels(Math.round((w - cw) / 2), Math.round((h - ch) / 2), cw, ch, this.cropPixels);
      (this.cropped.control as ProceduralTextureProvider).setPixels(0, 0, cw, ch, this.cropPixels);
      if (!this.cropNoted) print(`${LOG_TAG} sending the middle ${cw}x${ch} of each ${w}x${h} camera frame`);
      this.cropNoted = true;
      return this.cropped;
    } catch (e) {
      print(`${LOG_TAG} cropping failed, sending whole frames: ${e}`);
      this.cropBroken = true;
      return whole;
    }
  }

  private status(message: string, step: FlowStep = FlowStep.Scan, tone: FlowTone = "info"): void {
    if (this.statusText) this.statusText.text = message;
    reportFlow(step, message, tone);
  }
}

/** A readable reason: gateway errors are often objects, which printed as nothing. */
function describeError(e: unknown): string {
  if (e instanceof Error) return e.message || String(e);
  if (typeof e === "string") return e || "(empty error)";
  try {
    const json = JSON.stringify(e);
    return json && json !== "{}" ? json : String(e);
  } catch {
    return String(e);
  }
}

function pct(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^a-z0-9|]+/g, " ").trim();
}

function findSpotifyClient(): SpotifyClient | null {
  const count = global.scene.getRootObjectsCount();
  for (let i = 0; i < count; i++) {
    const found = searchClient(global.scene.getRootObject(i));
    if (found) return found;
  }
  return null;
}

function searchClient(obj: SceneObject): SpotifyClient | null {
  const client = obj.getComponent(SpotifyClient.getTypeName()) as SpotifyClient;
  if (client) return client;
  for (let i = 0; i < obj.getChildrenCount(); i++) {
    const found = searchClient(obj.getChild(i));
    if (found) return found;
  }
  return null;
}
