# Phone Album → Inside the Track: user flow (for OT)

What the person wearing the Specs does, what happens, and how to set it up and debug it.
Jorge's Inside the Track scripts (`Assets/InsideTheTrack/`) are unchanged. The phone part
lives in `Assets/Spotify/Scripts/` (`AlbumRecognizer.ts`, `CameraCoverSource.ts`).

## The flow

| # | Wearer does | What happens |
|---|---|---|
| 1 | Launches the lens | **Nothing on screen.** The cover card and Spotify controls are hidden. The camera starts looking for an album. |
| 2 | Holds up an iPhone showing an album (e.g. Tyler, The Creator) about 30–50 cm in front of the glasses, still, for ~5 s | Gemini reads the cover from the camera and Spotify finds the album. It is loaded into the Spotify account **paused** (there may be a split second of sound). |
| 3 | Keeps the phone up, its screen toward the glasses | ~1.5 s later the **card appears** with that album's cover, **on the phone**. The glasses know where the phone is from the camera's first frames, before they know the album: an on-device model finds the phone itself, many times a second. Once they also track the cover on its screen, the card sits exactly on the cover, at its size, and moves with it. When they see no phone (lowered, turned away), the card waits about 45 cm ahead, a little below eye level, as before. |
| 4 | **Pinches** the cover on the phone (thumb and index finger, the other fingers loose) and pulls | The cover **breaks into pixels** that rise from between the fingers and follow the hand (Jorge's animation). The pinch works anywhere in front of the wearer once the card is up: the glasses don't have to know where the phone is. |
| 5 | Pulls at least 7 cm and **opens the fingers** | The pixels fly into Jorge's **portal**, a soft-edged window on the album's world about 1.8 m ahead, and **the phone's album starts playing**. |
| 6 | Pinches the card while the portal is open | The portal closes and the music pauses; the card comes back. |

Notes:
- Opening the fingers after pulling less than 7 cm puts the cover back; nothing opens (that's Jorge's rule).
- While the portal is open, other albums the camera sees are ignored.
- Jorge's fist gesture still works too: make a fist at the phone and pull it to your eyes. A fist is never taken for a pinch.
- **Three albums open into a world of their own instead of the portal.** Flower Boy: Fynn's spatial reveal, 1.8 m ahead and below eye level. Glass Animals' **Dreamland** (the album of "Heat Waves"; any album whose name has "dreamland" or "heat waves" in it): the cover's picture grows out to where the portal would stand and gives way to a wide, plain wall in the cover's colours, with the cover's pink waves running across it. The cover's things then pop forward one after another, each cut out whole and at its own depth (the picture frame, the cloud, the computer, the car, the tape, the bowl, the pool, the head, the two titles), and float there. It always shows the Dreamland cover, whichever edition is playing. The Beatles' **Abbey Road** (any album whose name has "abbey road" in it) is built as Flower Boy is, at the same distance and height: specks gather and burst, the road spreads out and the crossing's stripes come one by one, the four walkers form on it head first, then the two cars, the trees and houses, and last a clear sky.
- The phone is followed by its picture: the glasses track the album cover Spotify sent, wherever it shows on the phone's screen. They work out the phone's distance from how big that picture looks, so **Cover On Phone** on the `CameraCoverSource` object should be the picture's real height on the screen, in cm (6.5 fits Spotify's now-playing screen on an iPhone). Too big a number puts the card behind the phone, too small in front of it.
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
| `[PhoneFinder] Looking for a phone, 16 x 32 cells` | The on-device model is loaded and running on the camera's picture. |
| `[PhoneFinder] Sees a phone in the camera's picture (0.xx sure), N cm away` | The model found the phone; the card will ride on it. Under about 0.35 sure it may drop in and out. |
| `[PhoneFinder] Sees a phone in the hand, N cm away` | The model sees no phone, but the glasses say a hand is holding one: the card rides at that hand. |
| `[PhoneFinder] Lost the phone` | Neither sees a phone any more. Hold it upright, near the middle of your view. |
| `[PhoneCover] Looking for the picture on a phone…` | The glasses now try to track that album's cover on the phone. |
| `[PhoneCover] Sees the picture on the phone, N cm away` | The phone is tracked; the card rides on it. If N is far off the real distance, fix **Cover On Phone**. |
| `[PhoneCover] Can't track this picture: …` | Tracking that cover isn't possible; the card waits ahead of the wearer instead. |
| `[InsideTheTrack] Cover on the phone` / `Cover off the phone` | The card went onto the phone / back to its place ahead. |
| `[InsideTheTrack] Carrying: pinch #N, right hand in the air` | The pinch was seen and the cover taken. No line at all when you pinch: the pinching hand is not tracked (out of the glasses' view), or it was a fist, or it opened within a quarter of a second. |
| `[InsideTheTrack] Pinch in the air ignored: no cover is up to pull yet` | The pinch was seen, but the card is not up: the album was not recognized or Spotify did not load it (see the lines above). |
| `[InsideTheTrack] Returning: let go N cm from where it was pinched` | The fingers opened before the cover was pulled 7 cm, so it went back. Pinch again and pull further. |
| `[InsideTheTrack] Opening …` | The portal is opening and the music should start. |
| `[HeatWaves] Opening at …` | A Dreamland / Heat Waves cover was opened: its world is coming up. |
| `[HeatWaves] All there: the waves keep flowing` | Every piece of that world is up, about 5 s after the cover was let go. |
| `[AbbeyRoad] Opening, released at …` | An Abbey Road cover was opened: its world is coming up. |
| `[AbbeyRoad] All there` | Every piece of that world is up, 6.6 s after the cover was let go. |

## If something's off

- **Plays the wrong song (whatever was already on):** the album never loaded. Look for the `[CameraCover]` lines above.
- **Card never appears:** no recognition yet. Check the AlbumRecognizer lines.
- **No sound in the glasses:** Spotify on the Mac isn't playing into BlackHole 2ch, or ffmpeg isn't installed (the bridge logs "sound in the glasses is off").
- **Bridge unreachable:** the tunnel dropped. `tunnel.sh` reconnects on its own; free pinggy tunnels expire, so restart and update Base Url.
