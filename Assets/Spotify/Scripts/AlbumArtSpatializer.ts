// Shows the current Spotify album cover as a 3D spatial image.
// Flow: SpotifyController reports the now-playing album art URL -> download it as a texture ->
// hand it to the Spatial Image component (via the swapper, which shows the flat cover while
// the 3D version is being made, then swaps to the depth mesh).
// Needs the Snap token in RemoteServiceGatewayCredentials (set by a collaborator, not here).

import { SpotifyController } from "./SpotifyController";

@component
export class AlbumArtSpatializer extends BaseScriptComponent {
  @input
  @hint("The SpotifyController that reports what is playing.")
  spotify: SpotifyController;

  @input
  @hint("The SpatialImage component that turns the cover into a 3D mesh.")
  spatializer: ScriptComponent;

  @input
  @hint("The SpatialImageSwapper that shows the flat cover first, then the 3D one.")
  swapper: ScriptComponent;

  @input
  @hint("Seconds between now-playing checks.")
  pollSeconds: number = 5;

  @input
  @hint("Show whatever Spotify is playing. Off: only covers passed to showCover() (e.g. by AlbumThrowFlow).")
  followNowPlaying: boolean = true;

  // Fired with each downloaded cover texture, before it is spatialized.
  public onCoverTexture: ((texture: Texture) => void) | null = null;

  private internetModule: InternetModule = require("LensStudio:InternetModule");
  private remoteMediaModule: RemoteMediaModule = require("LensStudio:RemoteMediaModule");
  private lastUrl: string = "";
  private elapsed: number = 0;
  private loaded: boolean = false;
  private waited: number = 0;
  private retries: number = 0;
  private readonly timeoutSeconds = 45;
  private readonly maxRetries = 3;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      this.spotify.onNowPlaying = (_title, _artist, _playing, url) => {
        if (this.followNowPlaying) this.onTrack(url);
      };
      const spatializer: any = this.spatializer;
      spatializer.onLoaded.add((status: number) => {
        this.loaded = status === 1;
        print("[AlbumArt] spatial image loaded status=" + status);
      });
    });
    this.createEvent("UpdateEvent").bind(() => {
      // The package gives up silently after its own retries (flat cover stays): try again with a fresh download.
      if (this.lastUrl && !this.loaded) {
        this.waited += getDeltaTime();
        if (this.waited > this.timeoutSeconds && this.retries < this.maxRetries) {
          this.retries++;
          print("[AlbumArt] 3D not ready, retry " + this.retries);
          this.download(this.lastUrl);
        }
      }
      this.elapsed += getDeltaTime();
      if (this.followNowPlaying && this.elapsed >= this.pollSeconds) {
        this.elapsed = 0;
        if (this.spotify.isLoggedIn()) this.spotify.refreshNowPlaying();
      }
    });
  }

  // Downloads this cover and spatializes it, whatever is playing.
  public showCover(url: string): void {
    this.onTrack(url);
  }

  private onTrack(url: string): void {
    if (!url || url === this.lastUrl) return;
    this.lastUrl = url;
    this.retries = 0;
    this.download(url);
  }

  private download(url: string): void {
    this.loaded = false;
    this.waited = 0;
    const resource = this.internetModule.makeResourceFromUrl(url);
    this.remoteMediaModule.loadResourceAsImageTexture(
      resource,
      (texture) => {
        if (this.onCoverTexture) this.onCoverTexture(texture);
        const swapper: any = this.swapper;
        const spatializer: any = this.spatializer;
        swapper.setImage(texture);
        spatializer.setImage(texture);
        print("[AlbumArt] spatializing new cover");
      },
      (err) => print("[AlbumArt] cover download failed: " + err)
    );
  }
}
