// Plays the Spotify music in the glasses. The laptop bridge records the
// Spotify Mac app (through the BlackHole loopback) and streams its sound here
// over a WebSocket at <bridge>/stream as mono 16-bit PCM. This script buffers it briefly and
// feeds it to an Audio Output asset played by an AudioComponent.
// Needs Specs (or Preview with Device Type Override set to Specs).

import { SpotifyClient } from "./SpotifyClient";

// Busy Wi-Fi (hackathon networks spike to over half a second) and the tunnel stall now and
// then, so the stream comes in bursts: a bigger cushion rides them out, at the cost of the
// music in the glasses trailing the Mac by about a second.
const PREBUFFER_SECONDS = 1.2; // how much sound to collect before starting, and after a gap
const MAX_BUFFER_SECONDS = 4; // beyond this, the oldest sound is dropped to keep the delay short
const RECONNECT_SECONDS = 3;

@component
export class SpotifyAudioStream extends BaseScriptComponent {
  @input
  @hint("The SpotifyClient whose Base Url and Bridge Key point at the bridge")
  bridge: SpotifyClient;

  @input
  @hint("An Audio Output asset (Asset Browser > + > Audio Output)")
  audioOutput: AudioTrackAsset;

  @input
  @hint("The AudioComponent that plays the Audio Output")
  audio: AudioComponent;

  private internet: InternetModule = require("LensStudio:InternetModule");
  private socket: WebSocket | null = null;
  private provider: AudioOutputProvider | null = null;
  private sampleRate = 44100;
  private ring = new Float32Array(1);
  private readPos = 0;
  private count = 0;
  private playing = false;
  private closed = false;
  private open = false;
  // Until this time (getTime) the sound that arrives is dropped: see hushFor.
  private static quietUntil = 0;

  /**
   * Keeps the glasses silent for the next `seconds`; 0 lets the sound through again at once.
   * For the moments Spotify plays something the wearer isn't meant to hear, e.g. while a song
   * is only being loaded behind the cover. It always ends by itself.
   */
  public static hushFor(seconds: number): void {
    SpotifyAudioStream.quietUntil = seconds > 0 ? getTime() + seconds : 0;
  }

  /** True while the audio stream from the bridge is connected. */
  public get connected(): boolean {
    return this.open;
  }

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => this.start());
    this.createEvent("UpdateEvent").bind(() => this.pump());
    this.createEvent("OnDestroyEvent").bind(() => {
      this.closed = true;
      if (this.socket) this.socket.close();
    });
  }

  private start(): void {
    if (!this.bridge || !this.audioOutput || !this.audio) {
      print("[SpotifyAudio] bridge / audioOutput / audio input missing");
      return;
    }
    this.provider = this.audioOutput.control as AudioOutputProvider;
    this.setFormat(this.sampleRate);
    this.audio.audioTrack = this.audioOutput;
    this.audio.play(-1);
    this.connect();
  }

  private setFormat(rate: number): void {
    this.sampleRate = rate;
    if (this.provider) this.provider.sampleRate = rate;
    this.ring = new Float32Array(Math.ceil(rate * MAX_BUFFER_SECONDS));
    this.readPos = 0;
    this.count = 0;
    this.playing = false;
  }

  private connect(): void {
    if (this.closed || !this.bridge.baseUrl) return;
    const url = this.bridge.baseUrl.replace(/^http/, "ws") + "/stream";
    const socket = this.internet.createWebSocket(url);
    socket.binaryType = "blob";
    this.socket = socket;
    socket.onopen = () => {
      this.open = true;
      print("[SpotifyAudio] connected");
      socket.send(JSON.stringify({ type: "hello", key: this.bridge.bridgeKey }));
    };
    socket.onmessage = async (event: WebSocketMessageEvent) => {
      if (event.data instanceof Blob) {
        this.push(await event.data.bytes());
        return;
      }
      try {
        const msg = JSON.parse(event.data as string);
        if (msg.type === "format" && msg.sampleRate) this.setFormat(msg.sampleRate);
        else if (msg.type === "error") print("[SpotifyAudio] bridge: " + msg.message);
      } catch (e) {
        // not JSON: ignore
      }
    };
    socket.onerror = () => print("[SpotifyAudio] connection error");
    socket.onclose = () => {
      if (this.socket !== socket || this.closed) return;
      this.socket = null;
      this.open = false;
      print("[SpotifyAudio] disconnected; retrying");
      const retry = this.createEvent("DelayedCallbackEvent");
      retry.bind(() => this.connect());
      retry.reset(RECONNECT_SECONDS);
    };
  }

  // 16-bit little-endian mono samples into the ring buffer.
  private push(bytes: Uint8Array): void {
    if (getTime() < SpotifyAudioStream.quietUntil) {
      this.count = 0; // what was waiting to be played goes too
      this.playing = false;
      return;
    }
    const n = bytes.length >> 1;
    const cap = this.ring.length;
    for (let i = 0; i < n; i++) {
      let v = bytes[2 * i] | (bytes[2 * i + 1] << 8);
      if (v >= 32768) v -= 65536;
      if (this.count === cap) {
        this.readPos = (this.readPos + 1) % cap; // full: drop the oldest sample
        this.count--;
      }
      this.ring[(this.readPos + this.count) % cap] = v / 32768;
      this.count++;
    }
  }

  // Each frame, hand the audio system as much as it asks for.
  private pump(): void {
    if (!this.provider) return;
    if (!this.playing) {
      if (this.count < this.sampleRate * PREBUFFER_SECONDS) return;
      this.playing = true;
    }
    const size = this.provider.getPreferredFrameSize();
    if (size <= 0) return;
    if (this.count < size) {
      this.playing = false; // ran dry: collect again before resuming
      return;
    }
    const frame = new Float32Array(size);
    const cap = this.ring.length;
    for (let i = 0; i < size; i++) frame[i] = this.ring[(this.readPos + i) % cap];
    this.readPos = (this.readPos + size) % cap;
    this.count -= size;
    this.provider.enqueueAudioFrame(frame, new vec3(size, 1, 1));
  }
}
