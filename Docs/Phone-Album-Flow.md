# Phone Album → Inside the Track: user flow (for OT)

What the person wearing the Specs does, what happens, and how to set it up and debug it.
Jorge's Inside the Track scripts (`Assets/InsideTheTrack/`) are unchanged. The phone part
lives in `Assets/Spotify/Scripts/` (`AlbumRecognizer.ts`, `CameraCoverSource.ts`).

## The flow

| # | Wearer does | What happens |
|---|---|---|
| 1 | Launches the lens | **Nothing on screen.** The cover card and Spotify controls are hidden. The camera starts looking for an album. |
| 2 | Holds up an iPhone showing an album (e.g. Tyler, The Creator) about 30–50 cm in front of the glasses, still, for ~5 s | Gemini reads the cover from the camera and Spotify finds the album. It is loaded into the Spotify account **paused** (there may be a split second of sound). |
| 3 | — | ~1.5 s later the **card appears** with that album's cover, about 45 cm ahead and a little below eye level (roughly where the phone is held). It doesn't track the phone itself. |
| 4 | **Pinches** the card | The cover **breaks into pixels** that follow the hand (Jorge's animation). |
| 5 | Brings it **to their face** and **lets go** | The pixels form Jorge's **immersive room** around them, and **the phone's album starts playing**. |
| 6 | Pinches the cover inside the room | The room closes and the music pauses; the card comes back. |

Notes:
- Letting go anywhere after pulling the card at least 7 cm opens the room. It doesn't have to be at the face (that's Jorge's rule).
- While the room is open, other albums the camera sees are ignored.
- Jorge's fist gesture still works too: make a fist at the phone and pull it to your eyes.
- **In the Lens Studio editor/Preview** the card shows from the start (stand-in mode), so Preview behaves as before. The phone flow only runs on Specs. To try camera mode in Preview, untick **Stand In In Editor** on the `CameraCoverSource` object (and tick it back before committing).

## Setup on OT's Mac (the Spotify server)

1. `git pull` on `main`, then open the project in Lens Studio and open **Scene 2**.
2. Start the bridge: `node tools/spotify-bridge/bridge.mjs`
   - First time: open `http://127.0.0.1:8888/login` and sign in to Spotify (Premium).
   - Note the **bridge key** it prints (stored in `tools/spotify-bridge/.bridge-key`, never commit it).
3. Open the tunnel: `tools/spotify-bridge/tunnel.sh` (needs `PINGGY_TOKEN=<token>` in `tools/spotify-bridge/.env`; with a Pinggy Pro persistent subdomain the address never changes). Without Pro: `ssh -p 443 -R0:localhost:8888 free.pinggy.io` (the address changes every time).
4. In Lens Studio, on **SpotifyBridgeClient**: set **Base Url** to the tunnel address and **Bridge Key** to your key.
5. On **RemoteServiceGatewayCredentials**: make sure the **Google Token** is set (needed for recognizing the album).
6. Sound in the glasses: `brew install blackhole-2ch ffmpeg`, set the Spotify Mac app's output (or System Settings > Sound > Output) to **BlackHole 2ch**, and run the bridge from Terminal (allow microphone access the first time). Without this, music plays out of the Mac's Spotify app only.
7. Push the lens to the Specs.

## Camera permission (most likely reason recognition "does nothing")

A Specs lens that also uses the internet gets **no camera frames** until the wearer allows it.
- Accept the **camera permission prompt** when the lens launches (relaunch if it was dismissed), or
- Turn on **Extended Permissions** in the Spectacles phone app's settings, then relaunch the lens.

## Reading the logs (Lens Studio → Logger, while the Specs are connected)

| Log line | Meaning / fix |
|---|---|
| `[AlbumRecognizer] no camera frames yet…` | Camera is blocked. See *Camera permission* above. |
| `[AlbumRecognizer] camera frames arriving` | Camera works. |
| `[AlbumRecognizer] no album in view (scan N)` | Camera works but sees no cover. Hold the phone closer, brighter, steadier, and fill the screen with the cover. |
| `[AlbumRecognizer] sees <album> - <artist> (0.xx)` | Recognized. It needs a couple of matching scans to confirm. |
| `Proxy error: token is not valid` | Google token wrong or revoked. Fix it on RemoteServiceGatewayCredentials. |
| `[CameraCover] Loaded into Spotify, paused: …` | Album is queued. |
| `[CameraCover] Couldn't load it into Spotify` | Bridge/tunnel down, wrong Base Url or Bridge Key, or the Spotify app isn't open on the Mac. |
| `[CameraCover] Card shown: pinch it` | The card is up. Go to step 4. |
| `[InsideTheTrack] Opening …` | The room is opening and the music should start. |

## If something's off

- **Plays the wrong song (whatever was already on):** the album never loaded. Look for the `[CameraCover]` lines above.
- **Card never appears:** no recognition yet. Check the AlbumRecognizer lines.
- **No sound in the glasses:** Spotify on the Mac isn't playing into BlackHole 2ch, or ffmpeg isn't installed (the bridge logs \"sound in the glasses is off\").
- **Bridge unreachable:** the tunnel dropped. `tunnel.sh` reconnects on its own; free pinggy tunnels expire, so restart and update Base Url.
