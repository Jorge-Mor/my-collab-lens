# Inside the Track, together (co-located multiplayer): working spec

Owner: PM agent. Branch `experiment/multiplayer-colocated`. Status: spec v4 (pass 3 defined). No new work after 08:55 CET.
Loop notes (feasibility sources, per-pass judgements): `mp-loop/pm-iter0.md`, `pm-iter1.md`, `pm-pass2-design.md`, `pm-pass3.md`.

## Goal
Two Specs wearers in the same room share one "Inside the Track" moment:
- They hear the same song from the host's laptop Spotify bridge.
- The album's world opens at one physical spot that both see.
- One wearer can pull the cover off the phone and hand it to the other, who opens it.

A wearer who never joins gets exactly today's solo Lens.

**What it feels like.**
- You and a friend wear Specs. You pinch a small glass "Together" pill under your cover, they do the same, and the pill says "Together · 2". A small glass dot floats above your friend's head.
- Your track is now on their card too, and the music in both pairs of glasses follows your Spotify.
- You pull the cover off your phone and move your hand toward your friend. Their dot lights up and the hint says "Let go to hand it to …". You let go.
- The cover flies over as glowing dots and waits beside their card as a glass parcel: "From you · pinch to open". They pinch it, pull, and let go.
- The Flower Boy world opens between you, at the same place for both of you, and your label says "<friend> opened Flower Boy". Either of you can pinch the cover to put it back for both.

## Feasibility (iteration 0; sources and quotes in pm-iter0.md)
- **F1. Allowed.** Camera + Gemini (RSG) + InternetModule (fetch, WSS) + SyncKit together is the supported Transparent Permission row "Internet + Connectivity + Sensitive Sensor" (docs example: InternetModule + SyncKit + ASR).
  - Cost: the launch prompt and camera LED, as today; Extended Permissions skips the prompt.
  - The bridge is HTTPS/WSS, so it needs no Experimental flag.
  - Whether joining a session changes permissions is not documented (unknown).
- **F1 risk (device only, unknown).** The Connected Lenses restriction list disables `ProceduralTextureProvider.getPixels` and ML `OutputPlaceholder.data`. We use them in the AlbumRecognizer crop and the PhoneFinder. Both catch and degrade (the whole frame is sent; the card waits ahead instead of riding the phone).
- **F2. Co-location.**
  - Content under SyncKit's `ColocatedWorld` shares one frame. On device the first joiner maps, and later joiners relocalize through nearby location stores.
  - **In Preview, SyncKit sets that frame to the AR origin, so colocated == world in every pane.** Spatial tests must therefore move Preview 2's camera first.
  - Start mode `OFF` starts solo with no menu. Our own control calls `StartModeController.getInstance().startMultiplayer()`.
- **F3. Constraints.**
  1. One talker to the bridge: only the host polls and sends play/pause/next.
  2. Guests don't scan.
  3. Audio is not synced through SyncKit: every device streams `/stream` itself, and the bridge serves several listeners.
  4. State lives in storage properties (late joiners get them; events are only for requests).
  5. Existing content stays at the scene root, so solo is untouched.

## Decisions (PM calls, user away)
- **D1 Start mode `OFF` plus our own "Together" pill.** There is no SyncKit start menu, so solo stays exactly as today.
  This deviates on purpose from the SyncKit skill's menu-first default.
- **D2 Host = the owner of the claim-on-create music entity `itt_music`.** A survivor re-claims it if the host leaves.
  Ownership is a reliable gate; `isHost()` is null before election.
- **D3 Guests' music actions are forwarded to the host:** open → play, close → pause, panel buttons.
- **D4 Guests don't scan while joined.** The fist take-in is off for guests; "let out" still works.
- **D5 No shared bees.** Each wearer's own swarm comes out of the same shared portal and circles them.
  Shared bees would mean host-simulated motion with ownership on pinch: too costly for the time box.
- **D6 World spot = the opener's head and drop point**, synced in colocated coordinates. Every pane runs the same
  `open()` geometry; the portal faces the opener. Either wearer may open, and a pinch on either cover closes it for both.
- **D7 Hand-over = a release aimed at the other wearer.** The aim counts when it is within 25° of the direction to their head and they are 60–400 cm away.
  Angles and distances are measured level, and the hand must be ≥ 8 cm out from the eyes.
  Otherwise the release opens as today. One parcel at a time; only its receiver can pinch it.
- **D8 Parcel place: at the receiver's card distance (45 cm) and card height (8 cm below eye), turned 30° toward the giver's side, facing them.**
  It is not straight ahead and lower, because that spot lands on the receiver's own controls and pill.
  If the receiver leaves, the parcel just goes: the giver has been Ready with the same cover since the toss.
- **D9 Presence is quiet.** The pill shows a count; the label line shows "<name> is here / left"; a 2.4 cm glass dot floats over each other wearer. No avatars or name tags.
- **D10 Leaving takes two pinches** ("Leave?" for 3 s), so one stray pinch never drops a wearer out.
- **D11 No Gemini in Preview tests:** with the stand-in cover in the editor, the scanner doesn't auto-start.
- **D12 "Follows within N s" counts from the host's `track changed` line.** The host learns a new track only at its next 4 s poll.
- **D13 Pass-2 cut order:** P6 dots, then the dot flight in non-giver panes, then H9's test. Never cut H2b or H8. (Pass 2 shipped without cuts.)
- **D14 An open shared world stays where it is.** A release by a wearer who isn't Inside bursts their dots and joins the open world.
  It writes no new world and triggers no extra play. The first open wins (W7, W9).
- **D15 Each pane opens the opener's kind of world** (world or plain portal, and which album), never one based on its own still-loading cover.
- **D16 The host's catch-up play after a join respects a pause:** it plays only if the last command was play.
- **D17 Bridge mode shows no Spotify LoginButton** (it caught pill pinches and started a login on a guest).
- **D18 Buttons don't move under the finger:** the row may grow on approach, but button centres stay put.
- **D19 The pill shows only in Ready (and with the controls).** It is hidden while carrying, while the world is open, and while the card rides a phone.
  Nothing should float over a shared world; leaving happens from Ready. This replaces the earlier "compact pill while Inside".

## Roles, ids, test setup
- **Roles.**
  - Host: owns `itt_music`; the laptop bridge (the same one for everyone) plays.
  - Guest: any other joined wearer.
  - Solo: never joined, or left.
- **Panes:** A = "Preview 1", B = "Preview 2", C = "Preview 3" (late joiner).
- **Log tag:** `[Together]`.
- **Stores:** `itt_music`, `itt_world`, `itt_parcel`, and one `itt_head_<connectionId>` per wearer.
- **T0 setup:**
  - Two visible panes A and B: same Specs device, Interactive room, Device Type Override Specs.
  - Stand-in cover ticked, and no `[AlbumRecognizer]` scan lines (D11).
  - Session ID fresh.
  - Join the panes ≥ 2 s apart. The monitor (ConnectedLensMonitorTool) should show one store per custom id.
  - Spatial tests: move B's camera ≥ 100 cm sideways and turn it toward A. Shared coordinates are ColocatedWorld's frame (`EnableOnReady` sits at +40 cm z).
  - Bridge evidence: `[Together] bridge: <cmd> (for <name>)` on the device that really sends each command, and `[Together] track changed: <title>` on the host. Pause the previews when done.

## Acceptance criteria
### Join
- **J1 Solo start.** No start menu or colocation UI, and nothing under `EnableOnReady` enabled. `[InsideTheTrack] Ready`; the card is shown with the "Together" pill under the controls.
- **J2 Join.** Pill in A, then in B. Within 20 s the monitor shows 2 users (the `STUDIO_CONNECTED_LENS_MONITOR` user excluded). Each pane logs `joined as host` or `joined as guest`, exactly one host, and `itt_music` is owned by the host.
- **J3** Both pills read "Together · 2".
- **J4** No SyncKit or `[Together]` errors (the mock's "Host requires authentication" warning is allowed).
- **J5 Two-step Leave.**
  - One pinch → "Leave?"; it reverts to "Together · N" after 3 s.
  - A second pinch while "Leave?" shows → `solo again: polling and scanning`, and the other pane's count drops within 10 s.
  - Together again → the pane rejoins (resumes) and L2 holds.
- **J6** A pinch held ≥ 0.6 s on the pill or on Play/Pause/Next never logs `[InsideTheTrack] Carrying`.
- **J7** The pill sits ≥ 1.5 cm below the grown buttons. A pinch during "Joining…" cancels the join.
- **J8** A new guest's deck (card, controls, pill) shows the host's cover without ever scanning (device check).

### Listen together (pass 1)
- **L1 One poller.** `role=<host|guest> polls=<n>` every ~20 s: a guest's n stays 0, and the host's grows by ≥ 10/min (counted from the join).
- **L2 Track follows.** Next in A → A logs `track changed: <title>`. Within 4 s of that line, B logs `Now playing: <title>`, and B's label shows the same title and artist. `itt_music` matches.
- **L3 Play/pause follows.** Pause in A → `playing` "0" in the store within 4 s, and B logs `following: paused`. Play restores it.
- **L4 Guest control is forwarded.** Pause in B → B `asked host: pause` → A `request from <B>: pause` and `bridge: pause (for <B>)`. The store reads "0" within 4 s, and B logs no `bridge:` line. The same goes for Next.
- **L5** Both panes log `[SpotifyAudio] connected`, with no `disconnected; retrying` in 60 s.
- **L6 Late joiner.** C shows the current title, cover and playing state within 5 s; its polls stay 0.
- **L7 Host leaves.** Within 10 s the survivor logs `now host`, owns `itt_music`, and starts polling.
- **L8 Guest leaves.** The host's polling and music go on; its pill reads "Together · 1".

### Same room, same place (pass 1)
- **W1 Mirror open.** A pulls ≥ 10 cm (not toward B) and lets go. Within 2 s B logs `Opening: opened by <A>`.
  Both panes log the same `world open at (x, y, z) by <A>, world: <album|none>`. The Portal positions are equal within 2 cm, and the forward dot product is ≥ 0.999.
- **W2** B's portal is > 50 cm from B's own "straight ahead" spot (it is anchored to the room, not to B).
- **W3** For a world album, both panes show the world at the same spot within 5 cm, with the same `world:` value. There is never a world in one pane and a portal in the other.
- **W4 Close from the guest.** Both panes go `Closing` → `Ready` within 3 s; exactly one `bridge: pause`.
- **W5 Music once.** One `bridge: play` per open, from the host; no burst or music in mirroring panes.
- **W6 Late joiner** while open: Inside at the same spot within 5 s, with no gesture.
- **W7 Opens at the same moment:** one store value, one spot. The first open wins (D14).
- **W8** The world stays open, unchanged, when any pane leaves.
- **W9 A late release joins, never moves (D14).** B's long carry ends after A has opened. B bursts and joins at A's spot.
  `itt_world` is unchanged, A's Portal moves < 1 cm, and there is no second play and no `Closing`.
- **W10 Same kind of world (D15).** Run W6 with a world album and again with a plain-portal album: the joiner's `world:` value and its visible kind match the host's.
  The same holds for a guest right after a track change.

### Hand the cover over (pass 2)
- **H0 Presence.** One owned `itt_head_*` per pane. It updates within 1 s of a camera move (≤ 5 Hz) and is gone when the wearer leaves.
- **H1 Aim cue.** While A carries toward B (D7), A's hint reads "Let go to hand it to <B>"; when aimed elsewhere, the normal hint shows.
- **H2 Toss.** A release aimed at B: no `Opening` anywhere; A logs `parcel sent to <B>`. Within 2 s both panes show the parcel at the same spot (within 2 cm):
  - 35–55 cm from B's head
  - 3–13 cm below B's eye
  - 20–40° level toward A's side
  - facing B (dot ≥ 0.9)
- **H2b Clear of B's deck.** The parcel's art, label and collider don't intersect B's card, label, controls or pill, and B's Play/Pause still work.
- **H3 What each sees.** In B: the cover in a glass frame, a rim light running (B's pane only), the label "From <A> · pinch to open", and the label line "<A> handed you the cover". In A: "For <B>", unlit, with no prompt.
- **H4 Only the receiver.** A's pinch → `parcel is for <B>`, nothing else.
  B's pinch → `Carrying: … parcel`: the pieces rise off the parcel, the art disappears in both panes within 1 s, and `phase = carried`.
  A short pull puts it back.
- **H5** B pulls and lets go (not aimed): W1 holds with the roles swapped.
- **H6** A is back in Ready with the same cover after the toss (`Returning: handed to <B>`).
- **H7** A release aimed at nobody: a normal open, no parcel.
- **H8 Receiver leaves.** The parcel is gone in A within 5 s (`parcel returned: <B> left`); A is Ready.
- **H9 Late joiner.** C sees a waiting parcel at the same spot, labelled "For <B>".

### Solo stays as today (every pass)
- **S1** One pane, never joined: the same log lines and flow as before (`Carrying`, `Opening`, `Inside`, close), polling every 4 s.
- **S2** The only visible solo change is the pill, and its bounds don't intersect the card, the label or the controls.
- **S3** No `[Together]` lines in solo beyond startup, and no SyncKit errors.
- **S4** Leaving returns a pane to solo: role = solo, no relay left, polling (and on device, scanning) resumed.

### Polish (pass 3; Specs UI: UIKit glass as CoverFrame/CoverLabel; words on the existing label line, 3 s)
- **P1 Pill.** A glass capsule ≤ 3 cm tall under the controls (D19). Its states are "Together", "Joining…", "Together · N", "Leave?", and "Couldn't join" for 3 s, plus:
  - "Reconnecting…" while connected with 0 users or no host. Never "Together · 0".
  - The reason for a failed join on the label line (`Couldn't join: <reason>`).
  - "Leave" (was "Solo · leave").
  - After leaving, `Back on your own`.
- **P2 Arrivals.** "<name> is here" and "<name> left" never appear for the monitor or the local user, and don't repeat on a resume.
- **P3** Guest controls look and work the same (forwarded) and are never greyed out.
- **P4 Parcel arrival.** Dots from the giver's hand reach the spot in ≤ 1.2 s in every pane, then the parcel grows in and pulses gently. Nothing else floats in front of the receiver.
- **P5 Nothing extra.** No Examples, start menu, debug text or colocation UI. `ls-clad:specs-sync-kit-validator` flags only the intentional `OFF` start mode.
- **P6 Head dots.** One ≤ 3 cm glass dot about 18 cm above each *other* joined wearer, none for yourself. Each dot goes within 2 s of that wearer's leave.
- **P6b Aim glow.** While A is aimed at B, B's dot in A's pane lights with the hover colours and grows 1.3×. It is back to normal when un-aimed, and B's own pane shows no change.
- **P7 Told what happened.**
  - Mirroring panes show `<A> opened <album>` (or `the cover`) and `<B> put it back`.
  - A late joiner sees `You joined <A>'s <album>`.
  - Each line is logged as `[Together] told: …`. The actor never gets its own line.
- **P8 Shared hint.** Joined and Inside, the hint reads "Pinch here to put it back for both" ("for everyone" with 3 or more). The solo text is unchanged.

## Plan and status
1. **Pass 1** (`3f3a67a`, `78c12d7`, fixes `fe3ef3f`): join, Listen together, Same room.
   - Tester: 23/25 must criteria passed. J6 and J7 failed, then were fixed in `fe3ef3f`.
   - Re-test list: pm-iter1.md (including W9, W10).
2. **Pass 2** (`1ff169e`, 06:36): hand-over and presence, with D8 revised and P6 included. The Engineer's smoke run passed H0–H8 and H2b; the Tester is verifying.
3. **Pass 3** (07:25–08:30): polish per `pm-pass3.md`.
   - Above the cut line: P7, P6b, P1, P8.
   - Below the cut line: head-dot names, the n6 restore, the pass-on check.
   - Final regression by 08:50. A FAIL there goes to Known limits, not into a fix.

## How to try it on two Specs (draft: flows verified in Preview; device steps from the docs, not yet tried on glasses)
**Before you start.**
- One laptop runs the bridge and tunnel (Docs/Phone-Album-Flow.md "Setup"), with Spotify's output on BlackHole. The bridge serves several `/stream` listeners.
- SpotifyBridgeClient has the Base Url and bridge key, and RemoteServiceGatewayCredentials has its token.
- Both wearers are in the same well-lit room.

**Steps.**
1. **Push to both Specs.** From one Lens Studio, push to one device at a time with the other asleep or unplugged. From two Lens Studios, set the same Session ID in each Connected Lens Module first.
2. **In the Spectacles app on each phone:** turn on Extended Permissions, or accept the camera prompt at every launch.
   Optional: set the same Session ID (a UUID) under Developer Settings > Skip Session Selection, so Together joins it directly.
3. **Launch on both glasses before any music plays.** A launch pauses the shared Spotify once (Known limits). The Lens opens solo, with no menu.
4. **Host** (the phone with Spotify):
   1. Show the album on the phone; the card appears.
   2. Pinch the glass **Together** pill under the controls. It reads "Joining…".
   3. Pick "Start New" if asked.
   4. Look slowly around the room while it maps.
   5. The pill reads "Together · 1".
5. **Guest:**
   1. Pinch Together.
   2. Pick the host's session, or launch from **Active Nearby**, which joins at once.
   3. Look at the same part of the room until the pill reads "Together · 2". "<host> is here" shows on the host's label, and a small glass dot appears over each other's head.
   4. The guest's card shows the host's cover, and both hear the host's Spotify.
6. **Listen together:** Play, Pause and Next work from either pair; only the host's glasses talk to the laptop.
7. **Same room, same place:** either wearer pulls the cover and lets go; the world opens there for both. The other wearer's label says "<name> opened <album>".
   Inside, the hint says "Pinch here to put it back for both". A wearer who lets go while a world is open joins it.
8. **Hand the cover over:**
   1. Pull the cover and move your hand toward the other wearer until their dot lights up and the hint says "Let go to hand it to <name>".
   2. Let go. The cover waits beside their card: "From <you> · pinch to open".
   3. They pinch it, pull and let go, and the world opens for both.
9. **Leave:** pinch the pill ("Leave?"), then pinch again within 3 s; you'll see "Back on your own".

**If it goes wrong.**
- "Couldn't join: <reason>": check Wi-Fi and pinch again.
- The guest never sees the host's session: put device 1 to sleep, start the session on device 2, then wake device 1 and join from Active Nearby.
- TODO after a device run: timings, mapping cues, and how far apart the wearers can stand.

## Known limits / untested
- Preview's shared frame is the AR origin in every pane. Real alignment between two Specs is only provable on device.
- F1 restrictions (getPixels, ML output data) are untested on device; fallbacks exist.
- **Device only:**
  - A guest who never scanned now gets the deck (J8 passes in Preview; unverified on glasses). After leaving, that device keeps the host's cover (review n6).
  - Each launch runs `startSilent()`, which pauses the shared Spotify, and an unjoined device's scanner can load albums into it. Mitigations so far:
    - The host plays again 5 s after a join into an open world (D16).
    - Launch both pairs before starting the music.
  - Suspension and rejoin, the Specs session selector, and how fast an abrupt quit is noticed (H8 timing) are untested.
- Lens Studio reset every preview twice during the pass-1 tests, after an OAuth refresh. That comes from the environment; panes must rejoin.
- The host polls now-playing about 30–36 times/min, the same as solo; guests poll 0. The bridge load is unchanged.
- Join cancel (J7) and a failed join (P1) can't be produced in Preview: joins take under 1 s there.
- Audio is streamed per device, so wearers may hear up to ~0.5 s apart. Bees are per wearer (D5).
- Guests can't take in a song with the fist while joined (D4). "Passing on" a parcel (the receiver aims it back) works but is untested.
