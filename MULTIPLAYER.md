# Inside the Track, together: co-located multiplayer (handoff)

Branch `experiment/multiplayer-colocated`, code HEAD `3d11e74` (2026-12-11). Lens Studio 5.25.2, SyncKit 4.0.1, scene `Assets/Scene 2.scene`.
Built by a four-agent loop (PM, Engineer, Reviewer, Tester) in one morning (05:24–09:20 CET). **Everything was verified in Lens Studio's two- and three-Preview simulation only, never on two pairs of Specs.**

## Status at a glance
**Final test (07:50–08:10, Tester):** 26 PASS, 0 FAIL, 1 PARTIAL on `a8deedb`, then 8 of 8 PASS on `3d11e74`, which includes L7 with the host's pane closed abruptly. The Tester and Reviewer both signed off, and the Reviewer has no important findings open. Full reports are in the loop notes (`test-final.md`, `review-final.md`), not in the repo.

| Feature | What a wearer gets | Verified in Preview | Not verified / caveats |
|---|---|---|---|
| **Join / leave** | A small glass "Together" pill under the cover. States: "Joining…", "Together · N", "Leave?" (two pinches), "Back on your own" | J1–J8 pass (J7's cancel while Joining not run) | Failed join and "Reconnecting…" are checked by code review only (Preview can't produce them) |
| **Listen together** | The host's Spotify drives both cards and both pairs of glasses. A guest's Play/Pause/Next goes through the host | L1–L8 pass, including L7 with the host's pane closed abruptly (the survivor logs `now host` 0.4 s later and owns all three stores) | B5 (a guest's press also pressed the button to its right) was fixed in `c46acd7` and re-tested: 5 of 5 presses send one command |
| **Same room, same place** | The world/portal opens at one spot in the room for both. Either wearer closes it for both. A later release joins the open world | W1–W6, W8, W9 pass. W10 passes for a plain portal | W7 (opens at the same moment) and W10 with Flower Boy: not run. Real alignment between two Specs: device only |
| **Hand the cover over** | Aim the pulled cover at the other wearer: their dot lights up, and "Let go to hand it to …" shows. It waits beside their card as a glass parcel ("From … · pinch to open"). They pinch it and open it | H0–H9 and H2b pass | Real distances and real hands: device only |
| **Presence and polish** | A glass dot over each other wearer; "<name> is here / left"; "<A> opened <album>", "<B> put it back", "You joined …"; "put it back for both" | P2, P4, P6, P6b, P7, P8, D19 and H3 pass in the final regression | P1: "Reconnecting…" and the failed-join reason are checked by code review only. The P5 validator was not run, though screenshots show no extra UI. In Preview, a Hover followed by a Pinch more than 0.6 s later on the pill still leaves, because the tool's Hover presses it. On Specs this is expected to count as one press, but check it |
| **Solo (never joined)** | Today's Lens, with no menu | S1–S4 pass (S4 from the logs) | Intended changes in solo: one press per button row per 0.4 s; button presses ignored for 1 s after a cover gesture; no Gemini scanner in the editor with the stand-in cover |

## How to try it on two Specs
Tried in Preview only. The device steps come from the Snap docs and the SyncKit package.

**The laptop (once)**, per `Docs/Phone-Album-Flow.md` "Setup":
1. Start the bridge: `node tools/spotify-bridge/bridge.mjs`. The first time, sign in to Spotify Premium at `http://127.0.0.1:8888/login`.
2. Run the tunnel: `tools/spotify-bridge/tunnel.sh`.
3. Set the Spotify Mac app's output to **BlackHole 2ch** (you need `ffmpeg` and `blackhole-2ch`). The bridge serves several `/stream` listeners, so both pairs of glasses get the sound.
4. In Lens Studio, on **SpotifyBridgeClient**, set Base Url to the tunnel address and Bridge Key to your key.
5. On **RemoteServiceGatewayCredentials**, set the Google token.

**The glasses:**
1. **Push the Lens to both Specs.**
   - With one Lens Studio, push to one device at a time and keep the other asleep or unplugged.
   - With two Lens Studios, first set the same Session ID in each Connected Lens Module.
2. **On each phone, in the Spectacles app:** turn on **Extended Permissions**, or accept the camera prompt at every launch.
   - Optional for demos: under Developer Settings > Skip Session Selection, enter the same Session ID (a UUID) on both phones. Together then joins that session without asking.
3. **Where to stand:** the same well-lit room, 1–3 m apart. The hand-over needs the other wearer 0.6–4 m away. Start side by side, so the guest sees what the host maps.
4. **Launch the Lens on both glasses before any music plays.** Each launch pauses the shared Spotify once (see Known limits). The Lens opens solo, exactly as before, with no menu.
5. **Host presses Together first.** The host is the wearer whose phone shows the album.
   1. Show the album on the phone; the card appears.
   2. Pinch the glass **Together** pill under the playback controls. It reads "Joining…".
   3. Pick "Start New" if the system asks.
   4. Look slowly around the room while the glasses map it.
   5. The pill reads "Together · 1".
6. **The guest presses Together second.**
   1. Pinch Together and pick the host's session. Or launch from **Active Nearby**, which joins straight away.
   2. Look at the same part of the room the host mapped until the pill reads "Together · 2".
   3. The host's label says "<guest> is here", and each of you sees a small glass dot over the other's head.
   4. The guest's card now shows the host's cover.
7. **Listen together:** Play, Pause and Next work from either pair. Only the host's glasses talk to the laptop.
8. **Same room, same place:**
   1. Either wearer pinches the cover, pulls it out at least 7 cm and opens their fingers. The world opens there, for both.
   2. The other wearer's label says "<name> opened <album>".
   3. Inside, the hint reads "Pinch here to put it back for both"; pinching either cover closes it for both.
9. **Hand the cover over:**
   1. With nothing open, pinch the cover and pull it out.
   2. Move your hand toward the other wearer's head: hand at least 8 cm in front of your eyes, within about 25° of them.
   3. Their dot lights up and your hint reads "Let go to hand it to <name>". Open your fingers.
   4. The dots fly to a spot beside their card. They see "From <you> · pinch to open" and "<you> handed you the cover".
   5. They pinch it, pull it out at least 7 cm (not back toward you) and let go. The world opens where they dropped it, for both. A short pull puts it back.
10. **Leave:** pinch the pill ("Leave?"), then pinch again within 3 s. You'll see "Back on your own".

**Tips.**
- Wait about 1 s after a pull or a close before pressing Play/Pause/Next or the pill. Presses while the cover moves are ignored on purpose.
- "Couldn't join: <reason>": check the Wi-Fi and pinch the pill again.
- Guest never sees the host's session: put device 1 to sleep, start the session on device 2, then wake device 1 and join from Active Nearby (Snap's tip).

## Untested or known broken
**Device only (no one has tried these):**
- **Real co-location.** In Preview every pane's shared frame is the AR origin, so alignment is exact by construction. On glasses it depends on SyncKit mapping and relocalization (in Off mode, after Together). That covers the mapping cues, the accuracy, and the head-dot placement over real heads.
- **Connected Lens restricted APIs.** Snap's list disables `ProceduralTextureProvider.getPixels` and ML output `.data` in Connected Lenses. We use them in the AlbumRecognizer centre crop and the PhoneFinder. Both catch the error and degrade: the whole frame is sent, and the card waits ahead instead of riding the phone. Whether the restriction applies on Specs is unknown.
- **`startSilent()` on a second pair.** Each launch pauses the shared Spotify, at launch and again 4 s later. A device that hasn't joined can also scan and load albums into the shared Spotify. Mitigations:
  - The host plays again 5 s after a join into an open world, unless the last command was Pause (D16).
  - Launch both pairs first.
- **Display names.** Preview uses pane titles ("Preview 1"). Real Specs names are untested; names fall back to a non-empty default.
- **Network problems.**
  - A real network drop ("Reconnecting…") and a failed join with its reason are untested.
  - The failure reason shows on the cover's label, so a device whose cover is still hidden won't show it.
  - Suspension and rejoin, the system session selector, and how fast an abrupt quit is noticed (H8) are untested.
- **Guest without a scan.** A guest who never scanned gets the deck (verified in Preview). After leaving, that device keeps the host's cover (review n6).
- **Audio.** Each device streams on its own, so wearers may hear up to about 0.5 s apart.

**Not run in Preview:**
- W7 (two opens at the same moment; the tool ran them one after the other).
- W10 with a world album (Spotify couldn't be steered to Flower Boy without the phone).
- J7's "cancel while Joining" (joins take under 1 s in Preview).
- The P5 SyncKit validator and "Reconnecting…" (it needs a dropped connection).

**Known minor behaviour:**
- Crossed opens followed by a fast close can leave the world open (review m1). That is harmless.
- A same-session resume with a world open replays the open and says "You joined …" again (m4).
- A double tap within 0.4 s counts once.
- Lens Studio reset every preview twice after an OAuth refresh during tests, so the panes had to rejoin. That came from the environment, not the Lens.
- Preview tool tips:
  - Use camera layouts at yaw ±90°: a flipped yaw of 180° ignores pinches.
  - Hover the pill before pinching it.
- **Product limits:**
  - Bees are per wearer (D5).
  - Guests don't scan or take in songs (D4).
  - There is one Spotify account.
  - Passing a parcel back on works but is untested.

## Where the code is
- **`Assets/Together/Scripts/`** (new):
  - `TogetherJoin.ts`: the pill, join and two-step leave, the "is here / left" lines. It runs on the root object `TogetherJoin`.
  - `TogetherMusic.ts`: `itt_music`, the host/guest role, the guest relay, the catch-up play.
  - `TogetherWorld.ts`: `itt_world`, mirrored open and close, the "opened / put it back / You joined" lines.
  - `TogetherParcel.ts`: `itt_parcel`, the aim, give, take and return, and the glass parcel.
  - `TogetherPresence.ts` and `TogetherHead.ts`: one `itt_head_<connectionId>` per wearer, the head dots and the aim glow.
  - `TogetherSpace.ts`: conversions to and from ColocatedWorld, and the list of peers.
  - `TogetherRole.ts`: the role and the wearer count, readable by any script.
- **Scene 2:**
  - The SyncKit prefab sits last at the root, with start mode `OFF` and Examples deleted.
  - Synced scripts live under `ColocatedWorld [CONFIGURE_ME]/EnableOnReady/Together/` (TogetherMusic, TogetherWorld, TogetherPresence, TogetherParcel).
- **Hooks in `Assets/InsideTheTrack/Scripts/InsideTheTrackInteraction.ts` (Jorge's).** All of them are null or 0 in solo.
  - `onOpened` and `onClosed`
  - `openFromAfar` and `closeFromAfar` (`SharedOpen`)
  - `handOver` (`HandOver`: aimed, give, parcelDone)
  - `takeParcel` and `parcelReleased`
  - `buttonRows` and `ownTargets` (no air pull near UI)
  - the shared Inside hint
  - `CoverBusy.ts` (presses ignored while the cover moves)
- **Spotify scripts:**
  - `SpotifyController`: `relay`, `onShared` and `onCommand`.
  - `SpotifyPanel`: fixed button centres, one press per row per 0.4 s, the busy guard, no LoginButton in bridge mode.
  - `CameraCoverSource`, `AlbumRecognizer` and `FlowStatus`: guest gates via `isTogetherGuest()`.
- **`RevealOnDrop.ts`:** uses the opener's eye for mirrored opens.
- **The bridge** (`tools/spotify-bridge/bridge.mjs`) is unchanged.
- **Loop records:** `ENGINEER_LOG.md`, the review and test reports, and the PM notes in the session's `mp-loop/` folder.

## Goal and feasibility (short)
- **Goal.** Two wearers in one room share one "Inside the Track" moment: the same song, one world at one physical spot, and the cover handed from one to the other. Anyone who never joins gets today's Lens.
- **F1.** Camera + Gemini (RSG) + InternetModule (fetch, WSS) + SyncKit is the supported Transparent Permission combination "Internet + Connectivity + Sensitive Sensor". On launch it costs a prompt and the LED, as today.
- **F2.** In Preview, SyncKit sets the shared frame to the AR origin (colocated == world). Spatial tests therefore move Preview 2's camera first.
- **F3.** Constraints:
  1. Only the host talks to the bridge.
  2. Guests don't scan.
  3. Audio is streamed per device.
  4. State lives in storage properties; events carry only requests.
  5. Solo content stays at the scene root.

## Decisions
- **D1** Start mode `OFF` plus our own Together pill: no SyncKit start menu, so solo stays exactly as today.
- **D2** Host = owner of the claim-on-create entity `itt_music`. A survivor re-claims it. `isHost()` isn't used as the gate.
- **D3** Guests' music actions are forwarded to the host: open → play, close → pause, the panel buttons.
- **D4** Guests don't scan while joined. The fist take-in is off for guests.
- **D5** No shared bees. Each wearer's swarm leaves the same shared portal and circles that wearer.
- **D6** World spot = the opener's head and drop point (colocated). Every pane runs the same `open()`. Either wearer opens; either closes for both.
- **D7** Hand-over = a release aimed (level angle ≤ 25°) at another wearer 60–400 cm away, with the hand ≥ 8 cm from the eyes. Otherwise a normal open.
- **D8** Parcel: 45 cm from the receiver, at card height (8 cm below eye), 30° toward the giver's side (right when within 10° of straight ahead), facing them. It doesn't overlap their deck. If the receiver leaves, the parcel just goes.
- **D9** Presence is quiet: a count on the pill, one label line, small glass dots. No avatars or name tags.
- **D10** Leaving takes two pinches ("Leave?" for 3 s).
- **D11** No Gemini in Preview tests: with the stand-in cover in the editor, the scanner doesn't auto-start.
- **D12** "Follows within N s" counts from the host's `track changed` line, not from the button press.
- **D13** Pass-2 cut order: P6, then the remote dot flight, then H9. Never cut H2b or H8. (Nothing had to be cut.)
- **D14** An open shared world stays where it is: a release by a wearer who isn't Inside joins it. The first open wins.
- **D15** Each pane opens the opener's kind of world (world or portal, which album), never its own still-loading cover's.
- **D16** The host's catch-up play after a join happens only if the last command was play.
- **D17** No Spotify LoginButton in bridge mode.
- **D18** Buttons don't move under the finger.
- **D19** The pill shows only in Ready, with the controls. It never floats over a shared world or a phone.

## Acceptance criteria (two visible Preview panes unless noted)
**T0 setup:**
- Panes A = "Preview 1" and B = "Preview 2" (C = late joiner): Specs device, Interactive room.
- Stand-in cover; Session ID fresh; joins ≥ 2 s apart.
- B's camera ≥ 100 cm from A's and turned toward A, at yaw ±90°.
- Evidence comes from `[Together]` log lines, the Connected Lens Monitor (one store per custom id), and per-pane runtime queries.

**Join**
- **J1** Solo start: no menu, nothing under `EnableOnReady` enabled, the card and pill shown.
- **J2** Join A, then B: 2 users within 20 s; `joined as host` / `joined as guest`; exactly one host, who owns `itt_music`.
- **J3** "Together · 2" in both panes.
- **J4** No errors.
- **J5** "Leave?" reverts after 3 s. A second pinch → `solo again`, and the other pane's count drops. Rejoining resumes.
- **J6** A ≥ 0.6 s pinch on the pill or a button never lifts the cover.
- **J7** The pill is ≥ 1.5 cm below the grown buttons. A pinch while joining cancels.
- **J8** A guest gets the deck without scanning.

**Listen together**
- **L1** Guest polls = 0; the host polls ≥ 10/min.
- **L2** B shows the new title within 4 s of A's `track changed`.
- **L3** Pause/Play follow via `playing`.
- **L4** A guest's Pause/Next → `asked host` → the host's `bridge:` line. The guest never logs `bridge:`.
- **L5** Both panes' audio connects.
- **L6** Late joiner: current state within 5 s, polls 0.
- **L7** Host leaves → the survivor is `now host` within 10 s.
- **L8** Guest leaves → the host carries on, "Together · 1".

**Same room**
- **W1** A's open is mirrored in B within 2 s: the same `world open at …` line, Portal within 2 cm, forward dot ≥ 0.999.
- **W2** B's portal is > 50 cm from B's own "ahead" spot.
- **W3** World album: the world shows in both panes (same `world:` value), never a world in one and a portal in the other.
- **W4** Close from the guest: both panes go to Ready within 3 s; one `bridge: pause`.
- **W5** One `bridge: play` per open; no burst or music in mirroring panes.
- **W6** A late joiner is Inside at the same spot within 5 s, with no gesture.
- **W7** Opens at the same moment: one spot, the first wins.
- **W8** The world survives any pane leaving.
- **W9** A late release joins the open world: the store is unchanged, A's Portal moves < 1 cm, no second play.
- **W10** The late joiner's kind of world matches the host's (plain portal and world album).

**Hand-over**
- **H0** One owned `itt_head_*` per pane: updated within 1 s, gone on leave.
- **H1** Aim hint "Let go to hand it to <B>".
- **H2** Toss: no Opening. The parcel is at the same spot in both panes: 35–55 cm from B, 3–13 cm below eye, 20–40° toward A, facing B.
- **H2b** The parcel doesn't intersect B's card, label, controls or pill. B's buttons still work.
- **H3** B: glass frame, rim light, "From <A> · pinch to open", "<A> handed you the cover". A: "For <B>".
- **H4** Only B can take it: A's pinch logs `parcel is for <B>`. B's pinch → `Carrying … parcel`, the art hides everywhere, phase carried. A short pull puts it back.
- **H5** B's release opens the world for both (W1, roles swapped).
- **H6** A is back in Ready with the same cover.
- **H7** A release not aimed at anyone is a normal open.
- **H8** If B leaves, the parcel is gone in A within 5 s (`parcel returned`).
- **H9** A late joiner sees the waiting parcel, "For <B>".

**Solo**
- **S1** The same flow and log lines as before.
- **S2** Only the pill is new, and it overlaps nothing.
- **S3** No `[Together]` lines and no SyncKit errors.
- **S4** Leaving restores solo: polling resumes, no relay remains.

**Polish** (Specs UIKit glass as CoverFrame/CoverLabel; words on the existing label line, 3 s)
- **P1** Pill states as in Status. "Reconnecting…", never "Together · 0". `Couldn't join: <reason>`. "Leave". "Back on your own".
- **P2** "is here" / "left": never for the monitor or for yourself, and no repeat on a resume.
- **P3** Guest controls look and work the same.
- **P4** The parcel arrives as dots in ≤ 1.2 s, grows in, and pulses.
- **P5** No Examples, menu or debug text. The validator flags only the `OFF` start mode.
- **P6** One ≤ 3 cm dot ~18 cm above each other wearer, none for yourself, gone within 2 s of a leave.
- **P6b** The target's dot lights and grows 1.3× while aimed, in the giver's pane only.
- **P7** Mirroring panes get "<A> opened <album>" and "<B> put it back"; a late joiner gets "You joined <A>'s <album>". The actor never gets its own line.
- **P8** Joined and Inside, the hint reads "…put it back for both". Solo is unchanged.

## History
- `cec5c2a`: setup (SyncKit, `OFF`, pill)
- `3f3a67a`: listen together
- `78c12d7`: same room
- `fe3ef3f`: pass-1 fixes
- `1ff169e`: hand-over and presence
- `c46acd7`: pass-2 fixes
- `47fe21b`: pass-3 polish
- `a8deedb`: busy guard

The PM notes are in `mp-loop/`:
- `pm-iter0.md`: feasibility with sources
- `pm-iter1.md`
- `pm-pass2-design.md`
- `pm-pass3.md`
- `pm-final.md`
