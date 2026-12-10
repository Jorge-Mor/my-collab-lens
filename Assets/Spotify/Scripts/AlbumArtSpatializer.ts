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

  private internetModule: InternetModule = require("LensStudio:InternetModule");
  private remoteMediaModule: RemoteMediaModule = require("LensStudio:RemoteMediaModule");
  private lastUrl: string = "";
  private elapsed: number = 0;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      this.spotify.onNowPlaying = (_title, _artist, _playing, url) => this.onTrack(url);
    });
    this.createEvent("UpdateEvent").bind(() => {
      this.elapsed += getDeltaTime();
      if (this.elapsed >= this.pollSeconds) {
        this.elapsed = 0;
        if (this.spotify.isLoggedIn()) this.spotify.refreshNowPlaying();
      }
    });
  }

  private onTrack(url: string): void {
    if (!url || url === this.lastUrl) return;
    this.lastUrl = url;
    const resource = this.internetModule.makeResourceFromUrl(url);
    this.remoteMediaModule.loadResourceAsImageTexture(
      resource,
      (texture) => {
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
