// Recognizes the album or song showing on someone's phone and plays it in the glasses.
// Flow: SPECS color camera -> a JPEG every few seconds -> Gemini (through the Remote Service
// Gateway) names the artist / album / track it sees -> once the same answer comes back
// `confirmMatches` times in a row, search Spotify through the bridge and play the best hit.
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

const LOG_TAG = "[AlbumRecognizer]";

const PROMPT = `You are looking through smart glasses. Is there a phone, screen or printed item in view
showing music: an album cover, or a music player's now-playing screen?
Answer with JSON only:
{"found": boolean, "artist": string, "album": string, "track": string, "confidence": number}
- "track" only if a song title is actually readable on screen (a now-playing screen); otherwise "".
- "album" is the album the cover belongs to, if you can read or recognize it; otherwise "".
- "confidence" is 0..1 for the artist + album/track being right.
- If there is no music artwork in view, return {"found": false, "artist": "", "album": "", "track": "", "confidence": 0}.`;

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
  @hint("Same answer this many scans in a row before playing (stops false triggers).")
  confirmMatches: number = 2;

  @input
  @hint("Minimum model confidence (0..1) that counts as a match.")
  minConfidence: number = 0.6;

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
      request.imageSmallerDimension = 512; // enough to read a cover; keeps the upload small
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
    this.status("Point at an album cover");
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
    await this.onConfirmed(seen, normalize(`${seen.artist}|${seen.track || seen.album}`));
  }

  private tick(): void {
    if (!this.scanning || this.busy || !this.cameraTexture) return;
    if (this.frames === 0) {
      this.noFrameWait += getDeltaTime();
      if (this.noFrameWait >= 5) {
        this.noFrameWait = 0;
        print(`${LOG_TAG} no camera frames yet: on Specs, accept the camera permission or turn on Extended Permissions in the Spectacles app`);
        this.status("Camera is off: allow camera access for this Lens");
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
      this.cameraTexture,
      (jpeg) => {
        if (!jpeg) {
          this.busy = false;
          return;
        }
        this.recognize(jpeg)
          .then((seen) => this.onScanResult(seen))
          .catch((e) => print(`${LOG_TAG} recognition failed: ${e}`))
          .then(() => (this.busy = false));
      },
      () => {
        print(`${LOG_TAG} could not encode camera frame`);
        this.busy = false;
      },
      CompressionQuality.IntermediateQuality,
      EncodingType.Jpg
    );
  }

  private async recognize(jpegBase64: string): Promise<Recognition | null> {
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
      const json = JSON.parse(text);
      if (!json.found) return null;
      const seen: Recognition = {
        artist: String(json.artist || "").trim(),
        album: String(json.album || "").trim(),
        track: String(json.track || "").trim(),
        confidence: Number(json.confidence) || 0,
      };
      if (!seen.artist || (!seen.album && !seen.track)) return null;
      return seen;
    } catch (e) {
      print(`${LOG_TAG} unexpected model reply: ${text.slice(0, 200)}`);
      return null;
    }
  }

  private async onScanResult(seen: Recognition | null): Promise<void> {
    this.scans++;
    if (seen) print(`${LOG_TAG} sees ${seen.track || seen.album} - ${seen.artist} (${seen.confidence.toFixed(2)})`);
    else if (this.scans % 5 === 1) print(`${LOG_TAG} no album in view (scan ${this.scans})`);
    if (!seen || seen.confidence < this.minConfidence) {
      this.resetCandidate();
      return;
    }
    const key = normalize(`${seen.artist}|${seen.track || seen.album}`);
    if (key === this.playedKey) return; // already playing this one
    if (key === this.candidateKey) this.candidateHits++;
    else {
      this.candidateKey = key;
      this.candidateHits = 1;
    }
    this.status(`Seeing: ${seen.track || seen.album} - ${seen.artist}`);
    if (this.candidateHits < this.confirmMatches) return;

    print(`${LOG_TAG} confirmed ${key} (${seen.confidence.toFixed(2)})`);
    this.resetCandidate();
    await this.onConfirmed(seen, key);
  }

  private async onConfirmed(seen: Recognition, key: string): Promise<void> {
    if (!this.bridge) this.bridge = findSpotifyClient();
    const track = await this.findTrack(seen);
    if (!track) {
      this.status(`Couldn't find "${seen.track || seen.album}" on Spotify`);
      return;
    }
    this.playedKey = key;
    if (!this.autoPlay) {
      print(`${LOG_TAG} found ${track.name} - ${track.artists} (waiting to play)`);
      if (this.onRecognized) this.onRecognized(seen, track);
      return;
    }
    this.status(`Playing ${track.name} - ${track.artists}`);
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
  }

  private status(message: string): void {
    if (this.statusText) this.statusText.text = message;
  }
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
