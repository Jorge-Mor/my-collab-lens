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
| 7 | Or, while the portal is open: **pinches the picture itself** (pointing at it and pinching, or with the fingers over it; a mouse click on it in the Preview) | The picture comes off as its pixels again and follows the hand; the portal (or the album's world) is put away. **Let go at once** and the picture goes straight back on the cover, on the phone when it is in view: the music pauses. **Or carry it:** the card goes onto the phone, dim, and lights up when the hand is over it; let go there and it is put back, let go anywhere else and the portal opens again there, so the same gesture also moves it. With no phone in view, the card ahead is where to let go. **On Flower Boy, while the bees fly,** a pinch out there may be meant for a bee: there the picture only comes off once the pinch has pulled it 7 cm, and a pinch that lets go before that changes nothing. |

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
| `[AlbumRecognizer] found <song> - <artist>` | Spotify has it. The song is the one read off the phone's screen. With only the album on screen it is Spotify's first track of that album, except for the albums with a world of their own: Dreamland starts with Heat Waves, Abbey Road with Come Together. |
| `[AlbumRecognizer] recognition failed: Proxy error: Rate limited; next scan in N s` | The recognizer's gateway is refusing scans for a while (too many in a row, e.g. several albums shown one after another). It waits 4, 8, then 12 s between tries; keep the phone in view, the next album shows up to half a minute later. |
| `Proxy error: token is not valid` | Google token wrong or revoked. Fix it on RemoteServiceGatewayCredentials. |
| `[CameraCover] Loaded into Spotify, paused: …` | Album is queued. Loading is "play, then pause", and on a slow network the pause lands seconds late: the glasses stay silent while it loads, so the song is not heard before the portal opens. |
| `[CameraCover] Couldn't load it into Spotify` | Bridge/tunnel down, wrong Base Url or Bridge Key, or the Spotify app isn't open on the Mac. |
| `[CameraCover] Card shown: pinch it` | The card is up. Go to step 4. |
| `[PhoneFinder] Looking for a phone, 16 x 32 cells, up to 10 times a second` | The on-device model is loaded. It looks at the camera's picture only while the card can ride on the phone and the cover on its screen is not tracked yet. |
| `[PhoneFinder] N looks a second, answered M ms after each began` | Every 5 s while the model looks: how often it really looks, and how long an answer takes. On the glasses M is what one look costs. |
| `[PhoneFinder] Sees a phone in the camera's picture (0.xx sure), N cm away` | The model found the phone; the card will ride on it. Under about 0.35 sure it may drop in and out. |
| `[PhoneFinder] Sees a phone in the hand, N cm away` | The model sees no phone, but the glasses say a hand is holding one: the card rides at that hand. |
| `[PhoneFinder] Lost the phone` | Neither sees a phone any more. Hold it upright, near the middle of your view. |
| `[PhoneCover] Looking for the picture on a phone…` | The glasses now try to track that album's cover on the phone. |
| `[PhoneCover] Sees the picture on the phone, N cm away` | The phone is tracked; the card rides on it. If N is far off the real distance, fix **Cover On Phone**. |
| `[PhoneCover] Can't track this picture: …` | The glasses refused to start tracking that cover. It is tried again for a few seconds; a `Looking for the picture on a phone` line after it means it then worked. If none follows, the card rides on the phone finder alone for that run. |
| `[PhoneCover] predictive: 28 poses in 1.0 s, 35 ms apart (longest 70), moving 24 cm/s, …` | Only with **Log Tracking** ticked, once a second: how the cover is keeping to the phone. See "Making the cover stick to the phone" below. |
| `[InsideTheTrack] Cover on the phone` / `Cover off the phone` | The card went onto the phone / back to its place ahead. |
| `[InsideTheTrack] Carrying: pinch #N, right hand in the air` | The pinch was seen and the cover taken. No line at all when you pinch: the pinching hand is not tracked (out of the glasses' view), or it was a fist, or it opened within a quarter of a second. |
| `[InsideTheTrack] Pinch in the air ignored: no cover is up to pull yet` | The pinch was seen, but the card is not up: the album was not recognized or Spotify did not load it (see the lines above). |
| `[InsideTheTrack] Returning: let go N cm from where it was pinched` | The fingers opened before the cover was pulled 7 cm, so it went back. Pinch again and pull further. |
| `[InsideTheTrack] Carrying: picked the picture up, …` | With the portal open, a pinch on the picture took it. `RightHand` / `Mouse`: by pointing at it; `right hand in the air, N deg off its middle (within M)`: with the fingers over it. |
| `[InsideTheTrack] Pinch on the picture, …: pull it 7 cm to pick it up` | Bees are flying, so the pinch was only noted. Keep pinching and pull; let go and nothing happens. |
| `[InsideTheTrack] Pinch in the air ignored: N deg off the picture` | With the portal open, a pinch was seen but the hand was not over the picture as you see it, and not pointing at it. |
| `[InsideTheTrack] Returning: put back, let go where the picture was pinched` / `Returning: put back on the cover` | The picture is back on the cover and the music pauses: the fingers opened at once, or over the phone (or the card). If instead `Opening …` follows, they opened somewhere else and the portal opened again there. |
| `[InsideTheTrack] hand lost: the room opens again` (also `pinch canceled`, `trigger lost`) | The pinch carrying the picture was lost from view, not let go: the portal opens again where the pixels were, nothing is closed. |
| `[InsideTheTrack] Opening …` | The portal is opening and the music should start. |
| `[InsideTheTrack] Spotify still says paused: pressing play again (2 of 3)` | The request that starts the music was lost or is late: play is pressed again, up to three times, until Spotify says it plays. Three of these and still no music: the bridge or its tunnel is not answering. |
| `[HeatWaves] Opening at …` | A Dreamland / Heat Waves cover was opened: its world is coming up. |
| `[HeatWaves] All there: the waves keep flowing` | Every piece of that world is up, about 5 s after the cover was let go. |
| `[AbbeyRoad] Opening, released at …` | An Abbey Road cover was opened: its world is coming up. |
| `[AbbeyRoad] All there` | Every piece of that world is up, 6.6 s after the cover was let go. |

## Making the cover stick to the phone

The cover on the phone is drawn where the glasses track the album's picture. The settings are on the **CameraCoverSource** component, and can be changed while the Lens runs in Lens Studio.

| Setting | What it does | When to change it |
| --- | --- | --- |
| **Mode** | *Predictive* (the default) steadies each pose and leads the cover ahead along the phone's movement. *Adaptive* steadies without leading. *Raw* shows each pose as the tracker gives it. *Existing* is the follow from before, kept to compare with. | Switch between them on the glasses to see what each adds. |
| **Lead Ms**, **Turn Lead Ms** | How far ahead the cover is led, to make up for the tracker's delay. | Cover trails the moving phone: raise by 10. Cover runs past the phone when it stops: lower by 10. |
| **Max Lead Cm**, **Max Lead Deg** | The most the lead may ever move or turn the cover. | Lower if a fast move throws the cover off the phone. |
| **Jitter Cutoff**, **Turn Jitter Cutoff** | How hard a still phone's pose is steadied. | Cover trembles on a still phone: lower. Cover is slow to start moving: raise. |
| **Speed Gain**, **Turn Speed Gain** | How fast the steadying lets go as the phone moves. | Cover trails in mid-movement: raise. Cover trembles while moving: lower. |
| **Camera Pose Age Ms** | A pose is placed in the room with the head's pose this long ago. | Cover swims on a still phone when only your head turns: raise in steps of 10. |
| **Align To Phone** | The cover is turned as the phone is. Off: it always faces you. | Off if the tracked turn is too unsteady. |
| **Phone Turn** | Turns the cover on the picture, in degrees. | Only if the cover sits turned on the phone, for instance `0, 0, 90` if it lies on its side. |
| **Cover On Phone** | Height of the album's picture on the phone's screen, in cm. | Measure it with a ruler. Too big a number puts the cover behind the phone, too small in front of it, and it then slides off as you move your head. |
| **Log Tracking** | Prints the line below once a second. | While tuning. |

**Cover Opacity On Phone** is on the **InsideTheTrackInteraction** component: 0.7 draws the cover 70 % solid while it sits on the phone. Pulled off the phone it is whole again.

The log line reads: the mode; how many poses the tracker gave in the last second and how far apart they came; how fast the phone moves and turns; the filter's cutoff; how far the cover is led right now; how long the latest pose has been held. If the poses come as often as the picture is drawn (about 17 ms apart), the tracker updates every frame and **Lead Ms** makes up for its delay alone.

`bun tools/tracking/bench.ts [tracker Hz] [pose age ms] [lead ms] [most lead cm]` measures the four modes against a simulated hand, off the glasses.

## Frame rate on the glasses

The Lens writes its frame rate to the Logger every 5 s and at each change of stage: `[InsideTheTrack] 42 fps, longest frame 31 ms, Ready` is the rate over the time just ended, the longest single frame in it, and the stage it was in. So any run on the glasses, with Lens Studio connected, says what each stage costs. Tick **Show Frame Rate** on the **InsideTheTrackInteraction** component to also see it in the view, once a second; untick it for a Lens to show.

What looks at the camera's picture costs frame time for as long as it looks, so each thing looks only while it is of use:

| What | Looks while |
| --- | --- |
| Phone finder (on-device model) | the card waits or is carried, and the cover on the phone's screen is not tracked. At most ten looks a second, never waited for by a frame. |
| Tracker of the cover on the phone | the card waits or is carried. It rests while the portal is open. |
| Album recognizer (camera frame to the model in the cloud) | the card waits. With a card up it scans every **Rescan Seconds** (CameraCoverSource, 4 by default) instead of as fast as answers come; it stops while the portal is open. |

If the frame rate is low only with the portal open, it is what is drawn there (the world's pieces, the bees), not the camera's picture. To see what the bees cost, untick **Show Bees** on the **InsideTheTrackInteraction** component: the twenty bees of the Flower Boy portal and the bees of its field are then left out, and the frame rate lines end in `, no bees`. Tick it again for a Lens to show.

## If something's off

- **Plays the wrong song (whatever was already on):** the album never loaded. Look for the `[CameraCover]` lines above.
- **Card never appears:** no recognition yet. Check the AlbumRecognizer lines.
- **No sound in the glasses:** Spotify on the Mac isn't playing into BlackHole 2ch, or ffmpeg isn't installed (the bridge logs "sound in the glasses is off").
- **Bridge unreachable:** the tunnel dropped. `tunnel.sh` reconnects on its own; free pinggy tunnels expire, so restart and update Base Url.
