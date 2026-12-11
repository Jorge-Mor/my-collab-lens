# Music Drop

Collapse the song's album-art scene into a pixel orb with one pinch (the music stops), then let go of
the orb: in the air (it resumes), on your iPhone (stowed; pull a new song out of it), or toward the
receiver's iPhone while looking at it (a real AirDrop of the song's Spotify link).

- **Lens:** `Assets/MusicDrop/` (one component, `MusicDrop`, builds everything). Scene: `Assets/MusicDrop/MusicDrop.scene`.
- **Mac bridge:** `tools/music-drop/bridge.py` (Python, spotipy) + `AirDropSend.swift` (NSSharingService) +
  `click_airdrop.applescript` (clicks the receiver's name).
- **Receiver iPhone:** no app. It shows `Assets/MusicDrop/Textures/ReceiverScreen.png` full screen in Photos.

```
SPECS Lens --HTTPS (tunnel)--> bridge.py on the Mac --Spotify Web API--> sender's phone (pause/resume/next)
                                                    \--NSSharingService + AppleScript click--> AirDrop --> receiver's iPhone
```

## Run it

```bash
tools/music-drop/run.sh              # first run makes .venv, installs spotipy, builds the AirDrop helper
tools/spotify-bridge/tunnel.sh       # HTTPS address for the glasses (or: ssh -p 443 -R0:localhost:8888 free.pinggy.io)
```

In Lens Studio, select the **MusicDrop** object and set:

| Input | Value |
|---|---|
| Base Url | the tunnel address, e.g. `https://xyplopernf.a.pinggy.link` (empty = simulated bridge) |
| Bridge Key | printed by the bridge at start (same key as the team's Node bridge) |
| Receiver Name | what the wearer sees, e.g. `Alex's iPhone` |
| Airdrop Name | the receiver **exactly as the Mac's AirDrop window shows it** |
| Show Debug | on for rehearsal |

The Node Spotify bridge (`tools/spotify-bridge/bridge.mjs`) uses the same port 8888: run one or the other.

### Which player
`PLAYER=auto` (default) uses the Spotify Web API (controls the **sender's phone**). If Spotify is refusing the
Web API (HTTP 429 rate limit, which happened on 11 Dec: the team's client ID was blocked for ~2 h) it falls back to
the **Spotify app on this Mac** via AppleScript: no rate limits, no Premium check, music plays from the Mac.
Force one with `PLAYER=web tools/music-drop/run.sh` or `PLAYER=mac tools/music-drop/run.sh`.

## One-time setup

1. **Spotify** (Web API player). The bridge reuses the team app's client ID and the sign-in in
   `tools/spotify-bridge/.tokens.json`, so normally there is no login. Otherwise a browser opens once.
   Development Mode: the app owner must have Premium; up to 5 users added on the app's dashboard.
   For your own app: create one at developer.spotify.com, Redirect URI `http://127.0.0.1:8888/callback`,
   put `SPOTIFY_CLIENT_ID=<id>` in `tools/music-drop/.env`, delete `tools/music-drop/.spotify-cache`.
   The sender's phone must have Spotify open and playing (the active device). `SENDER_DEVICE=<part of its name>`
   in `.env` picks it when nothing is active.
2. **Accessibility** (the automatic click on the receiver's name): System Settings > Privacy & Security >
   Accessibility > turn on the app you run the bridge from (Terminal / iTerm). Without it the bridge reports
   `needs_click` and a teammate clicks the name in the AirDrop window. The Lens shows the send either way.
3. **Receiver's Contacts** (no AirDrop code, iOS/macOS 26.2+): on the receiver's iPhone, save a contact with the
   **Mac owner's Apple Account email or phone number**. Receiver: AirDrop on (Contacts Only works once saved;
   otherwise Everyone for 10 Minutes), phone unlocked, Wi-Fi and Bluetooth on, within a few metres of the Mac.
4. **Receiver's marker:** AirDrop `Assets/MusicDrop/Textures/ReceiverScreen.png` to the receiver's iPhone, open it in
   Photos, tap once to hide the bars, brightness up. The square is 6.5 cm wide on a 6.1" iPhone. On a different
   phone measure the square and set `MARKER_HEIGHT_CM` in `Assets/MusicDrop/Scripts/Config.ts`. Backup: print
   `ReceiverMarker.png` at 6.5 cm (it is saved at 400 dpi) and tape it to the phone case.

## M0 go/no-go (before anything else)

```bash
tools/music-drop/run.sh --check-spotify                  # shows the song; Enter to pause, resume, skip
tools/music-drop/run.sh --dump-airdrop                   # opens the AirDrop window, lists the names it shows
tools/music-drop/run.sh --check-airdrop "Alex's iPhone"  # AirDrops the playing song's link and clicks that name
```
Pass: the phone pauses/resumes/skips; the receiver gets Apple's prompt, Accept opens Spotify on the song.

## M1 bridge alone

```bash
KEY=$(cat tools/spotify-bridge/.bridge-key)
curl -s localhost:8888/md/nowPlaying -H "X-Bridge-Key: $KEY"
curl -s -X POST localhost:8888/md/cmd -H "X-Bridge-Key: $KEY" -d '{"id":"t1","type":"pause"}'
curl -s -X POST localhost:8888/md/cmd -H "X-Bridge-Key: $KEY" -d '{"id":"t2","type":"airdrop","airdropName":"Alex"}'
```
Every command and result is printed with a timestamp. A repeated `id` is answered from memory, never run twice.

## Preview in Lens Studio (no glasses, no bridge needed)

Open `Assets/MusicDrop/MusicDrop.scene`, leave Base Url empty, press Preview:
- **Collapse:** click and hold anywhere, drag the mouse **down** (toward your chest): the scene streams into the orb.
- **Resume:** let go in empty space. **Stow:** let go on the dark phone low on the left.
- **New song:** with the orb stowed, click the dark phone and drag away.
- **AirDrop:** collapse, then hold the mouse on the stand-in phone to the right until the ring closes, let go.

## Messages

```
Lens -> bridge  POST /md/cmd       {id, type: pause|resume|next|airdrop, airdropName?, trackUrl?, sentAtMs}
bridge -> Lens  (answer)           {type: "cmdResult", id, status: ok|sent|needs_click|error, detail?}
                GET /md/nowPlaying {type: "nowPlaying", title, artist, artworkUrl, trackUrl, progressMs, durationMs, isPlaying}
```
The Lens polls nowPlaying every second, so either side can restart and the other recovers by itself.
(The spec's Snap Cloud Realtime relay was swapped for this: no Supabase project or package was set up, and this
path, the team's tunnel plus `fetch`, already works on these glasses.)

## Tuning

Every threshold is in `Assets/MusicDrop/Scripts/Config.ts`: collapse pull 15 cm, phone drop 12 cm, pull-out 10 cm,
gaze lock 12 deg for 250 ms / unlock 18 deg, release ignore 300 ms, send timeout 15 s. Accidental collapses:
raise `COLLAPSE_PULL_CM`. Phone-in-hand unreliable: set `AIR_PULL_WITHOUT_PHONE: true` (or cut stow from the demo).
