// Recognizes the album or song showing on someone's phone and plays it in the glasses.
// Flow: SPECS color camera -> the middle of a frame, scan after scan, as a JPEG -> Gemini (through the
// Remote Service Gateway) says what kind of screen it sees, copies the text it can read on it, and
// names the artist / album / song -> search Spotify through the bridge and play the best hit.
// Evidence decides, not the model's confidence (it said 0.9 for wrong guesses too): a name read off
// the screen, and found on Spotify under that name, is used after one scan; a name from the artwork
// alone needs `confirmMatches` scans in agreement, because an unsure model guesses famous albums.
// The song is used only from a now-playing screen; on an album page or a list it plays the album's
// top song, so a list doesn't pick a different song each scan.
// Spotify is searched as soon as a scan names something, while the next scans decide, and each
// answer is kept for the session: a confirmed album is then usually found already.
// Everything after that already exists: playback lands on the laptop's Spotify app, the bridge
// streams it and SpotifyAudioStream plays it in the glasses; refreshNowPlaying() makes SpotifyController report
// the new album art, so AlbumArtSpatializer turns it into the 3D spatial image right away.
// With autoPlay off, it stops after finding the track and only fires onRecognized (CameraCoverSource
// then shows the card, and the room plays it).
// Needs the Google token in RemoteServiceGatewayCredentials (Gemini uses it), and SPECS (or Preview
// with a camera).
// Camera frames only go to the Remote Service Gateway, the path SPECS allows for camera + AI.

import { Gemini } from "RemoteServiceGateway.lspkg/HostedExternal/Gemini";
import { GoogleGenAITypes } from "RemoteServiceGateway.lspkg/HostedExternal/GoogleGenAITypes";
import { SpotifyClient, SpotifyFailure, SpotifyTrack } from "./SpotifyClient";
import { SpotifyController } from "./SpotifyController";
import { FlowStep, FlowTone, reportFlow } from "./FlowReport";

const LOG_TAG = "[AlbumRecognizer]";

const SCREENS = ["now_playing", "album_page", "list", "cover_only", "other", "no_phone"];
const COVER_SCREENS = ["now_playing", "album_page", "list", "cover_only"];

// Text first, then the photo. The model describes before it names, and saying "unsure" is the easy answer.
const PROMPT = `This photo is from the camera of smart glasses. The wearer may be holding up a phone,
about an arm's length away, to show you a song or an album, usually in Spotify. The phone can be
small in the photo, tilted, partly covered by fingers, with glare or moire on the screen.

Answer in this order:
1. screen_type: what the phone shows.
   "now_playing": one big cover with the song title and artist under it.
   "album_page": an album's cover, title and artist at the top, its songs listed below.
   "list": rows of songs or albums (search results, a library, a home screen).
   "cover_only": artwork filling the screen, with no app text.
   "other": a phone or screen showing something else. "no_phone": no phone or screen in view.
2. visible_text: every title and name you can actually read on the phone, copied word for word, in
   reading order. Only what is legible in this photo: never fill in words from memory. [] if none.
3. glare_blocks_text: true if glare, blur or fingers stop you reading text that is there.
4. artwork: one short sentence describing the cover art you see ("" if none).
5. artist, album, track: what the screen shows ("" for anything you don't know).
   now_playing: the song title and artist under the cover decide. track is that song, album the
   album it is on.
   album_page: the album title and artist at the top decide. track is "".
   list: use the row marked as playing, else the row nearest the middle of the screen. Put the
   row's song in track if it is a song.
   cover_only: name it only if you know this exact cover for certain. track is "".
6. evidence: "text_read" if the artist and the album or song come from text in visible_text,
   "artwork_only" if you named them from the cover art alone, "none" if you named nothing.
7. status: "identified" if you named the artist and the album or song, "unsure" if you see a cover
   or a music app but cannot name it for certain, "no_cover" if neither is in view.

A wrong name is much worse than "unsure". Looking like a genre, an era or an artist's style is not
enough to name an album: answer "unsure". Never name a famous album just because it seems likely.

Answer with JSON only, with exactly these keys: screen_type, visible_text, glare_blocks_text,
artwork, artist, album, track, evidence, status.`;

// The same answer as a schema: the gateway's Gemini then can't answer anything else.
const ANSWER_SCHEMA: GoogleGenAITypes.Common.Schema = {
  type: "OBJECT",
  properties: {
    screen_type: { type: "STRING", enum: SCREENS },
    visible_text: { type: "ARRAY", items: { type: "STRING" } },
    glare_blocks_text: { type: "BOOLEAN" },
    artwork: { type: "STRING" },
    artist: { type: "STRING" },
    album: { type: "STRING" },
    track: { type: "STRING" },
    evidence: { type: "STRING", enum: ["text_read", "artwork_only", "none"] },
    status: { type: "STRING", enum: ["identified", "unsure", "no_cover"] },
  },
  required: ["screen_type", "visible_text", "glare_blocks_text", "artwork", "artist", "album", "track", "evidence", "status"],
  propertyOrdering: ["screen_type", "visible_text", "glare_blocks_text", "artwork", "artist", "album", "track", "evidence", "status"],
};

/** Scans that see nothing usable before the matches so far are dropped. */
const MAX_MISSES = 3;

/**
 * How long a scan waits for the model before giving up. Answers took 1.6-6.4 s on the glasses; one
 * lost on the network never comes, and the next scan asks again sooner than a long wait would.
 */
const MODEL_TIMEOUT_SECONDS = 8;

/** Spotify searches kept for the session, by the names they looked for. */
const MAX_LOOKUPS = 30;

/** One scan: what it named, if anything, and what it saw on the way. */
type Scan = {
  seen: Recognition | null;
  coverVisible: boolean; // album art or a music app on the phone
  screen: string; // one of SCREENS
  glare: boolean;
  visible: string[]; // the text it could read
  onScreen: boolean; // the artist and the album or song it named are in that text
  seconds: number; // the model's round trip
};

/** How a request is made: the model, its thinking, and the answer schema. A refused one steps down. */
type Setup = { model: string; thinking: boolean; schema: boolean };

/** A Spotify search's answer; `silent` means the bridge didn't answer at all. */
type Lookup = { track: SpotifyTrack | null; silent: boolean };

// An album that opens a world of its own starts with that world's song, when the screen
// shows the album and no song: Spotify's first track of "Dreamland" is "Tokyo Drifting",
// and the world it opens is Heat Waves. A song read off the screen still wins.
const ALBUM_SONGS: { album: string; track: string }[] = [
  { album: "dreamland", track: "Heat Waves" },
  { album: "abbey road", track: "Come Together" },
];

// A rate-limited scan is not tried again at once: asking once a second kept the limit in force
// for some 20 s (16 refusals in a row, seen in the log). The wait doubles up to the longest.
const RATE_WAIT_S = 4;
const RATE_WAIT_MAX_S = 12;

export interface Recognition {
  artist: string;
  album: string;
  track: string;
  /** 1 when read on screen, 0.75 from the artwork alone. */
  confidence: number;
  evidence?: "text_read" | "artwork_only";
  /** getTime() when the scans confirmed it, for the timing log. */
  confirmedAt?: number;
  /** Seconds the confirm waited for Spotify's search (about 0 when an earlier scan had already asked). */
  searchSeconds?: number;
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
  @hint("Seconds from one scan's answer to the next frame sent. Answers take 2-4 s on the glasses, so a short pause keeps scans back to back.")
  scanIntervalSeconds: number = 0.3;

  @input
  @hint("Scans that must agree on an album named from the artwork alone before it is used. A name read on the screen, and found on Spotify, needs one scan. Scans that see nothing in between don't reset it.")
  confirmMatches: number = 2;

  @input
  @hint("Camera frame size (smaller side, px). A phone at arm's length is small in the frame, so it needs detail. SPECS gives at most 756.")
  imageSize: number = 756;

  @input
  @hint("Share of the frame's width and height sent to the model, from its middle, where the phone is held: the cover gets more of the model's attention. 1 sends the whole frame.")
  cropToCentre: number = 0.6;

  @input
  @hint("Gemini model used through the Remote Service Gateway. Gemini 3 and later think briefly (low) before answering.")
  model: string = "gemini-3.6-flash";

  @input
  @hint("Model used if the gateway refuses Model (the log says why).")
  fallbackModel: string = "gemini-2.5-flash";

  @input
  @hint("Play the match right away. Off: only find it and fire onRecognized (e.g. for CameraCoverSource).")
  autoPlay: boolean = true;

  @input
  @hint("Print how long each scan took on the glasses: crop and encode, the JPEG's size, the model's answer and its tokens.")
  logTimings: boolean = true;

  // Fired once a match is confirmed and found on Spotify (and, with autoPlay, playback was requested).
  public onRecognized: ((seen: Recognition, track: SpotifyTrack) => void) | null = null;

  // Fired when a scan's name is found on Spotify, before it is confirmed (e.g. to download its cover early).
  public onLookedUp: ((track: SpotifyTrack) => void) | null = null;

  private cameraModule: CameraModule = require("LensStudio:CameraModule");
  private cameraTexture: Texture | null = null;
  private scanning = false;
  private busy = false;
  private sinceLastScan = 0;
  private waitAfterRefusal = 0; // seconds to leave before the next scan, after a rate limit
  private candidateKey = "";
  private candidateHits = 0;
  private playedKeys: string[] = []; // the album and song now playing (or on the card), under each name a scan may use
  private frames = 0;
  private noFrameWait = 0;
  private scans = 0;
  private misses = 0; // scans in a row with no usable answer since the last match
  private candidateTrack = ""; // a song title read on a now-playing screen by an answer that agreed
  private textMismatchKey = ""; // read on screen, but Spotify's hit didn't match: needs agreeing scans
  private cropped: Texture | null = null; // the middle of the frame, reused while the size holds
  private cropPixels: Uint8Array | null = null;
  private cropNoted = false;
  private cropBroken = false;
  private bridgeSilent = false; // the last search got no answer from the bridge
  private setupList: Setup[] = [];
  private setupIndex = 0;
  private answeredBy = ""; // the model version last printed
  private candidateSince = 0; // getTime() when the scan that started the current candidate answered
  private sent = 0; // frames sent to the model, for the timing log
  private lookups = new Map<string, Promise<Lookup>>(); // Spotify searches, asked or on their way

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      if (!this.bridge) this.bridge = findSpotifyClient();
      if (this.autoStart) this.start();
    });
    this.createEvent("UpdateEvent").bind(() => this.tick());
  }

  /** The camera's picture, once scanning has asked for it. Whatever else looks at the same frames shares it. */
  public get cameraFrame(): Texture | null {
    return this.cameraTexture;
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
    this.playedKeys = [];
  }

  // Treats `seen` as a confirmed match, without the camera (testing in Preview).
  public async injectRecognition(seen: Recognition): Promise<void> {
    print(`${LOG_TAG} injected: ${seen.track || seen.album} - ${seen.artist}`);
    await this.onConfirmed(seen, albumKey(seen), false);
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
    if (this.sinceLastScan < Math.max(this.scanIntervalSeconds, this.waitAfterRefusal)) return;
    this.sinceLastScan = 0;
    this.scanFrame();
  }

  private scanFrame(): void {
    this.busy = true;
    this.sent++;
    const began = getTime();
    Base64.encodeTextureAsync(
      this.frameToSend(),
      (jpeg) => {
        if (!jpeg) {
          this.busy = false;
          return;
        }
        this.recognize(jpeg, getTime() - began)
          .then((scan) => {
            this.waitAfterRefusal = 0;
            this.onScanResult(scan);
          })
          .catch((e) => {
            const why = describeError(e);
            if (/rate limit/i.test(why)) {
              this.waitAfterRefusal = Math.min(RATE_WAIT_MAX_S, this.waitAfterRefusal > 0 ? this.waitAfterRefusal * 2 : RATE_WAIT_S);
              print(`${LOG_TAG} recognition failed: ${why}; next scan in ${this.waitAfterRefusal} s`);
            } else {
              print(`${LOG_TAG} recognition failed: ${why}`);
            }
            this.status(`Recognition failed: ${why}`, FlowStep.Scan, "error");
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

  /** The ways to ask, best first: each later one drops what a refusal may have been about. */
  private setups(): Setup[] {
    if (this.setupList.length === 0) {
      const list: Setup[] = [];
      if (thinksFirst(this.model)) list.push({ model: this.model, thinking: true, schema: true });
      list.push({ model: this.model, thinking: false, schema: true });
      if (this.fallbackModel && this.fallbackModel !== this.model) list.push({ model: this.fallbackModel, thinking: false, schema: true });
      list.push({ model: list[list.length - 1].model, thinking: false, schema: false });
      this.setupList = list;
    }
    return this.setupList;
  }

  private async recognize(jpegBase64: string, encodeSeconds: number): Promise<Scan> {
    const setup = this.setups()[this.setupIndex];
    const generationConfig: { [key: string]: any } = { responseMimeType: "application/json" };
    if (setup.schema) generationConfig.responseSchema = ANSWER_SCHEMA;
    if (setup.thinking) generationConfig.thinkingConfig = { thinkingLevel: "low" };
    // Gemini 3 and later ignore temperature, and Google advises leaving it alone there.
    if (!thinksFirst(setup.model)) generationConfig.temperature = 0;
    const request: GoogleGenAITypes.Gemini.Models.GenerateContentRequest = {
      model: setup.model,
      type: "generateContent",
      body: {
        contents: [
          {
            role: "user",
            parts: [{ text: PROMPT }, { inlineData: { mimeType: "image/jpeg", data: jpegBase64 } }],
          },
        ],
        generationConfig,
      },
    };
    const started = getTime();
    let response: GoogleGenAITypes.Gemini.Models.GenerateContentResponse;
    try {
      // A request lost on the network never settles: give up so the scanner keeps going.
      const answered = await this.within(Gemini.models(request), MODEL_TIMEOUT_SECONDS);
      if (!answered) {
        this.noteTiming(encodeSeconds, jpegBase64.length, null, null);
        throw new Error(`the model didn't answer within ${MODEL_TIMEOUT_SECONDS} s`);
      }
      response = answered;
      if (response && response.error) throw response.error;
    } catch (e) {
      this.stepDownIfRefused(setup, e);
      throw e;
    }
    const seconds = getTime() - started;
    this.noteModel(response, setup, seconds);
    this.noteTiming(encodeSeconds, jpegBase64.length, seconds, response);

    const text = response?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    let json: any;
    try {
      // Some replies wrap the JSON in a code fence despite the JSON mime type.
      json = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
    } catch (e) {
      print(`${LOG_TAG} unexpected model reply: ${text.slice(0, 200)}`);
      return { seen: null, coverVisible: false, screen: "no_phone", glare: false, visible: [], onScreen: false, seconds };
    }
    const screen = SCREENS.indexOf(json.screen_type) >= 0 ? String(json.screen_type) : "other";
    const visible: string[] = Array.isArray(json.visible_text)
      ? json.visible_text.map((t: unknown) => String(t || "").trim()).filter((t: string) => !!t)
      : [];
    const scan: Scan = {
      seen: null,
      coverVisible: COVER_SCREENS.indexOf(screen) >= 0,
      screen,
      glare: !!json.glare_blocks_text,
      visible,
      onScreen: false,
      seconds,
    };
    const evidence = json.evidence === "text_read" || json.evidence === "artwork_only" ? json.evidence : null;
    const artist = String(json.artist || "").trim();
    const album = String(json.album || "").trim();
    // The song counts only where the screen is about one song; elsewhere the album's top song plays.
    const track = screen === "now_playing" || !album ? String(json.track || "").trim() : "";
    if (json.status !== "identified" || !evidence || !artist || (!album && !track)) return scan;
    scan.seen = { artist, album, track, evidence, confidence: evidence === "text_read" ? 1 : 0.75 };
    scan.onScreen =
      evidence === "text_read" && artistShown(artist, visible) && (shown(album, visible) || shown(track, visible));
    return scan;
  }

  /** A refused request (bad model name, unknown field) moves to the next setup; a network hiccup doesn't. */
  private stepDownIfRefused(setup: Setup, e: unknown): void {
    const reason = describeError(e);
    const refused = /INVALID_ARGUMENT|NOT_FOUND|not found|not supported|unsupported|Unknown name|Invalid JSON|invalid value|\b40[034]\b/i.test(reason);
    const list = this.setups();
    if (!refused || this.setupIndex >= list.length - 1) return;
    this.setupIndex++;
    print(`${LOG_TAG} the gateway refused ${describeSetup(setup)} (${reason.slice(0, 160)}); now asking ${describeSetup(list[this.setupIndex])}`);
  }

  /** Prints which model really answered (Google may serve an old name with another model), when it changes. */
  private noteModel(response: GoogleGenAITypes.Gemini.Models.GenerateContentResponse, setup: Setup, seconds: number): void {
    const version = String(response?.modelVersion || "(not reported)");
    if (version === this.answeredBy) return;
    this.answeredBy = version;
    const thoughts = response?.usageMetadata?.thoughtsTokenCount;
    print(
      `${LOG_TAG} answered by ${version} (asked for ${describeSetup(setup)}) in ${seconds.toFixed(1)} s` +
        (thoughts !== undefined ? `, ${thoughts} thinking tokens` : "")
    );
  }

  /**
   * One line per scan, timed on the glasses. The log's own times are when Lens Studio received a
   * line, and the glasses send lines in batches, so only these numbers time the steps.
   */
  private noteTiming(
    encodeSeconds: number,
    base64Length: number,
    seconds: number | null,
    response: GoogleGenAITypes.Gemini.Models.GenerateContentResponse | null
  ): void {
    if (!this.logTimings) return;
    const usage = response ? response.usageMetadata : undefined;
    const tokens = usage
      ? `; tokens ${usage.promptTokenCount ?? "?"} in, ${usage.candidatesTokenCount ?? "?"} out, ${usage.thoughtsTokenCount ?? 0} thinking`
      : "";
    const answer = seconds === null ? `no answer in ${MODEL_TIMEOUT_SECONDS} s` : `answered in ${seconds.toFixed(2)} s`;
    print(
      `${LOG_TAG} timing, frame ${this.sent}: crop and encode ${encodeSeconds.toFixed(2)} s, sent ${Math.round(base64Length / 1024)} KB, ${answer}${tokens}`
    );
  }

  private async onScanResult(scan: Scan): Promise<void> {
    this.scans++;
    const seen = scan.seen;
    if (!seen) {
      this.coach(scan);
      // A blurry or angled frame in between doesn't undo the matches so far; only a
      // different answer does. Too many misses in a row and it starts over.
      this.misses++;
      if (this.misses >= MAX_MISSES) this.resetCandidate();
      return;
    }
    this.misses = 0;
    const how = scan.onScreen ? "read on screen" : seen.evidence === "text_read" ? "text not all legible" : "from the artwork";
    print(`${LOG_TAG} sees ${seen.track || seen.album} - ${seen.artist} (${how}, ${scan.screen}, ${scan.seconds.toFixed(1)} s)`);
    // Answers are counted by album: one scan may read the song title ("See You Again") and the
    // next only know the cover ("Flower Boy"); they are the same album and agree.
    const key = albumKey(seen);
    if (this.playedKeys.some((played) => sameAlbum(played, key))) return; // already playing this one
    if (sameAlbum(key, this.candidateKey)) this.candidateHits++;
    else {
      this.candidateKey = key;
      this.candidateHits = 1;
      this.candidateTrack = "";
      this.candidateSince = getTime();
    }
    if (seen.track) this.candidateTrack = seen.track;
    // Ask Spotify now, while the next scans decide: a confirm then finds the answer ready.
    this.prefetch(seen);
    // A name read off the screen is used at once (once Spotify agrees); a name from the artwork
    // needs scans in agreement: when the cover is unclear the model names a different famous album each scan.
    const byText = scan.onScreen && !sameAlbum(key, this.textMismatchKey);
    const needed = byText ? 1 : Math.max(1, Math.round(this.confirmMatches));
    this.status(
      `Seeing ${seen.track || seen.album} - ${seen.artist} (${byText ? "read on screen" : "from the cover"}, ${this.candidateHits}/${needed})`,
      FlowStep.Match
    );
    if (this.candidateHits < needed) return;

    // A song title read by an earlier agreeing answer picks the song; otherwise the album's top hit.
    const best: Recognition = seen.track || !this.candidateTrack ? seen : { ...seen, track: this.candidateTrack };
    best.confirmedAt = getTime();
    const since = this.candidateHits > 1 ? `, ${(best.confirmedAt - this.candidateSince).toFixed(1)} s after the first of them` : "";
    print(`${LOG_TAG} confirmed ${key}${best.track ? ` (song: ${best.track})` : ""} (${byText ? "read on screen" : `${this.candidateHits} scans agree${since}`})`);
    this.status(`Got it: ${best.track || best.album} - ${best.artist}`, FlowStep.Match, "good");
    this.resetCandidate();
    await this.onConfirmed(best, key, byText);
  }

  /** Tells the wearer what would help when nothing could be named. */
  private coach(scan: Scan): void {
    const read = scan.visible.length ? `; read "${scan.visible.join(" / ").slice(0, 80)}"` : "";
    if (scan.coverVisible) {
      print(`${LOG_TAG} sees a cover but can't name it for certain (${scan.screen}${scan.glare ? ", glare" : ""}${read}; scan ${this.scans})`);
      if (scan.glare) this.status("Glare on the screen: tilt the phone a little", FlowStep.Scan, "warn");
      else if (scan.screen === "list") this.status("Seeing a list: open the song or album", FlowStep.Scan, "warn");
      else if (scan.visible.length === 0) this.status("Seeing a cover: hold the phone still, a little closer", FlowStep.Scan, "warn");
      else this.status("Seeing a cover: hold it still so I can read it", FlowStep.Scan, "warn");
    } else if (scan.screen === "other") {
      if (this.scans % 5 === 1) print(`${LOG_TAG} sees a screen without an album (scan ${this.scans}${read})`);
      this.status("Open a song or album in Spotify on the phone", FlowStep.Scan, "warn");
    } else {
      if (this.scans % 5 === 1) print(`${LOG_TAG} no album in view (scan ${this.scans})`);
      this.status(`Looking for an album... (scan ${this.scans})`);
    }
  }

  private async onConfirmed(seen: Recognition, key: string, checkSpotify: boolean): Promise<void> {
    if (!this.bridge) this.bridge = findSpotifyClient();
    this.status(`Finding ${seen.track || seen.album} on Spotify...`, FlowStep.Spotify);
    const searchStarted = getTime();
    const track = await this.findTrack(seen);
    seen.searchSeconds = getTime() - searchStarted;
    if (!track) {
      if (this.bridgeSilent) this.status("Spotify didn't answer: keep showing it", FlowStep.Spotify, "error");
      else this.status(`Couldn't find "${seen.track || seen.album}" on Spotify`, FlowStep.Spotify, "error");
      return;
    }
    // One scan is enough only if Spotify's hit is what the screen says; otherwise scans must agree.
    if (checkSpotify && !matchesSpotify(seen, track)) {
      print(`${LOG_TAG} Spotify's hit, ${track.name} - ${track.artists} (${track.album}), isn't what the screen says; waiting for scans to agree`);
      this.textMismatchKey = key;
      this.candidateKey = key;
      this.candidateHits = 1;
      this.candidateTrack = seen.track;
      this.candidateSince = getTime();
      this.status(`Checking ${seen.track || seen.album}: hold it still`, FlowStep.Match, "warn");
      return;
    }
    // A later scan may name it by the album or by the song: both mean this one.
    this.playedKeys = [key, normalize(`${seen.artist}|${track.album}`), normalize(`${seen.artist}|${track.name}`)];
    if (!this.autoPlay) {
      print(`${LOG_TAG} found ${track.name} - ${track.artists} (waiting to play; ${(seen.searchSeconds || 0).toFixed(1)} s waiting for Spotify's search)`);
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

  /** Spotify's best track for `seen`; an earlier scan with the same names may already have asked. */
  private async findTrack(seen: Recognition): Promise<SpotifyTrack | null> {
    const found = await this.lookUp(seen);
    this.bridgeSilent = found.silent;
    return found.track;
  }

  /** Starts finding `seen` on Spotify without waiting for it. */
  private prefetch(seen: Recognition): void {
    this.lookUp(seen);
  }

  /**
   * The Spotify search for these names, asked once: later calls share the answer, for the rest of
   * the session. One that found nothing, or got no answer, is asked again next time.
   */
  private lookUp(seen: Recognition): Promise<Lookup> {
    const key = lookupKey(seen);
    const known = this.lookups.get(key);
    if (known) return known;
    let asked: Promise<Lookup> | null = null;
    const forget = () => {
      if (this.lookups.get(key) === asked) this.lookups.delete(key);
    };
    asked = this.search(seen).then(
      (found) => {
        if (!found.track) forget();
        else if (this.onLookedUp) this.onLookedUp(found.track);
        return found;
      },
      (e) => {
        print(`${LOG_TAG} search failed: ${describeError(e)}`);
        forget();
        return { track: null, silent: true };
      }
    );
    this.lookups.set(key, asked);
    if (this.lookups.size > MAX_LOOKUPS) this.lookups.delete(this.lookups.keys().next().value as string);
    return asked;
  }

  // Most specific query first; falls back to looser ones.
  private async search(seen: Recognition): Promise<Lookup> {
    if (!this.bridge) this.bridge = findSpotifyClient();
    if (!this.bridge) {
      print(`${LOG_TAG} no SpotifyClient (bridge) in the scene`);
      return { track: null, silent: false };
    }
    const queries: string[] = [];
    if (seen.track) queries.push(`track:${seen.track} artist:${seen.artist}`);
    const song = seen.track ? undefined : ALBUM_SONGS.find((s) => normalize(seen.album).indexOf(s.album) >= 0);
    if (song) queries.push(`track:${song.track} album:${seen.album} artist:${seen.artist}`);
    if (seen.album) queries.push(`album:${seen.album} artist:${seen.artist}`);
    queries.push(`${seen.track || seen.album} ${seen.artist}`);
    for (const q of queries) {
      const res = await this.bridge.search(q, 5);
      if (!res.ok) {
        const failure = res as SpotifyFailure;
        print(`${LOG_TAG} search failed: ${failure.message}`);
        // No answer at all: the next query would wait as long. Scanning goes on and tries again.
        if (failure.code === "timeout" || failure.code === "offline") return { track: null, silent: true };
        continue;
      }
      const tracks = res.tracks;
      if (tracks.length === 0) continue;
      // For an album cover, prefer a track that is actually on that album.
      const onAlbum = seen.album ? tracks.find((t) => normalize(t.album) === normalize(seen.album)) : undefined;
      return { track: onAlbum || tracks[0], silent: false };
    }
    return { track: null, silent: false };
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

  /** The promise's value, or null if it hasn't settled within `seconds`. */
  private within<V>(promise: Promise<V>, seconds: number): Promise<V | null> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = this.createEvent("DelayedCallbackEvent");
      timer.bind(() => {
        if (settled) return;
        settled = true;
        resolve(null);
      });
      timer.reset(seconds);
      const finish = () => {
        settled = true;
        this.removeEvent(timer);
      };
      promise.then(
        (value) => {
          if (settled) return;
          finish();
          resolve(value);
        },
        (e) => {
          if (settled) return;
          finish();
          reject(e);
        }
      );
    });
  }

  private status(message: string, step: FlowStep = FlowStep.Scan, tone: FlowTone = "info"): void {
    if (this.statusText) this.statusText.text = message;
    reportFlow(step, message, tone);
  }
}

/** Gemini 3 and later: these take a thinking level and ignore temperature. */
function thinksFirst(model: string): boolean {
  return /^gemini-([3-9]|\d\d)/.test(model);
}

function describeSetup(setup: Setup): string {
  return `${setup.model}${setup.thinking ? ", thinking low" : ""}${setup.schema ? "" : ", no answer schema"}`;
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

function normalize(s: string): string {
  return s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^a-z0-9|]+/g, " ").trim();
}

/** The key answers are counted by: artist and album (the song when no album is known). */
function albumKey(seen: Recognition): string {
  return normalize(`${seen.artist}|${seen.album || seen.track}`);
}

/** What a Spotify search looks for: the same names, give or take case and "(feat. ...)", give the same search. */
function lookupKey(seen: Recognition): string {
  return `${normalize(seen.artist)}|${normalize(seen.album)}|${normalize(seen.track)}`;
}

/**
 * Two keys name the same album: the same title, and one artist list holds the other. A scan may or
 * may not read the featured artist ("Tyler, The Creator" or "Tyler, The Creator, Kali Uchis"), and
 * splitting at commas would break names like "Tyler, The Creator".
 */
function sameAlbum(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const [artistA, titleA] = a.split("|");
  const [artistB, titleB] = b.split("|");
  if (!artistA || !artistB || !titleA || titleA !== titleB) return false;
  return ` ${artistA} `.indexOf(` ${artistB} `) >= 0 || ` ${artistB} `.indexOf(` ${artistA} `) >= 0;
}

/** Lower-case words with a space on each side, so containment means whole words. */
function words(s: string): string {
  const w = s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  return w ? ` ${w} ` : "";
}

/** True if the name is in the text the model read. */
function shown(name: string, visible: string[]): boolean {
  const n = words(name);
  return n.length > 3 && words(visible.join(" / ")).indexOf(n) >= 0;
}

/** The artist, or the first of several ("A & B", "A feat. B"), is in the text the model read. */
function artistShown(artist: string, visible: string[]): boolean {
  if (shown(artist, visible)) return true;
  const first = artist.split(/\s+(?:&|and|feat\.?|ft\.?|x|with)\s+/i)[0];
  return first !== artist && shown(first, visible);
}

/** Spotify's hit has the named artist and the named song (or, with no song, the named album). */
function matchesSpotify(seen: Recognition, track: SpotifyTrack): boolean {
  const overlap = (a: string, b: string) => !!a && !!b && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0);
  const named = words(seen.artist.split(/\s+(?:&|and|feat\.?|ft\.?|x|with)\s+/i)[0]);
  const artistOk = overlap(named, words(track.artists)) || overlap(named, words(track.artists.split(",")[0]));
  const titleOk = seen.track ? overlap(words(seen.track), words(track.name)) : overlap(words(seen.album), words(track.album));
  return artistOk && titleOk;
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
