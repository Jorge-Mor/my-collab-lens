# Inside the Track, together (co-located multiplayer) — working spec

Owner: PM agent. Branch `experiment/multiplayer-colocated`. Status: spec v3 (pass 1 judged; pass 2 design checked). Time box: no new work after 08:55 CET.

## Goal
Two Specs wearers in the same room share one "Inside the Track" moment. They hear the same song from the
host's laptop Spotify bridge, the album's world opens at one physical spot that both see, and one wearer can
pull the cover off the phone and hand it to the other, who opens it. A wearer who never joins gets exactly
today's solo Lens.

**What it feels like.** You and a friend wear Specs. You tap a small glass "Together" pill under your cover;
they do the same; the pill now says "Together · 2". The track on your phone is now on their card too, and
the music in both pairs of glasses follows your Spotify. You pull the cover off your phone and, instead of
opening it, toss it toward your friend: it waits in front of them as a glowing glass parcel saying it is from
you. They pinch it, pull, let go, and the Flower Boy world opens on the floor between you, at the same place
for both of you. Either of you can pinch the cover to close it for both.

## Feasibility findings (iteration 0)
Sources: KB = `QueryLensStudioKnowledgeBase`; SK = skill `specs-sync-kit` (SKILL.md, references/docs/*.mdx);
CAM = skill `specs-camera/references/docs/{transparent-permission,permissions-and-privacy}.mdx`; PKG = installed
`Cache/TypeScript/Src/Packages/SyncKit.lspkg` (read only).

**F1. Camera + Gemini (RSG) + InternetModule (fetch, WebSocket) + SyncKit in one Lens: allowed.**
- Transparent Permission compatibility table lists "Internet Descriptor + Connectivity type + Sensitive Sensor"
  as supported, example `InternetModule + SyncKit + AsrModule` (CAM transparent-permission.mdx; KB
  spectacles/permission-privacy/transparent-permission#compatibility). `CameraModule` is a Sensitive Sensor,
  `ConnectedLensModule` the Connectivity type, `InternetModule` the Internet Descriptor: our combination is
  that row. The unsupported row is SyncKit + sensor *without* InternetModule; we have InternetModule.
- Cost: the wearer gets the Transparent Permission prompt at launch (camera LED blinks) unless Extended
  Permissions is on in the Spectacles app — same as today (Docs/Phone-Album-Flow.md "Camera permission").
- RSG "doesn't count as external connectivity" (CAM permissions-and-privacy.mdx). The bridge is reached over
  HTTPS/WSS (Pinggy tunnel), so no Experimental APIs flag is needed for it.
- Before vs during a session: the docs describe permissions per Lens, declared at build and granted at launch;
  nothing says joining a session changes them. **Unknown** (not documented either way).
- **Risk, unknown on Specs:** the Connected Lenses "Restrictions" list (KB lens-studio/.../connected-lenses-overview
  #restrictions; Specs "Building Connected Lenses > Restrictions" links to it) disables
  `ProceduralTextureProvider.getPixels` and ML `OutputPlaceholder.data`, among others. We use both:
  `AlbumRecognizer.frameToSend()` (centre crop) and `PhoneFinder.onLoaded()` (phone detector). That list was
  written for phone Lenses; whether it applies on Specs, and whether it applies to the whole Lens or only
  while joined, is **unknown**. Both call sites already catch and fall back (whole frame sent; card waits
  45 cm ahead instead of riding the phone), so the worst case is degraded, not broken. Preview will not show
  this: check on device (see Known limits).
- Not used by us and restricted anyway: hitTestWorldMesh, raycastWorldMesh, getDepth, getAudioFrame (none in Assets/).

**F2. Co-location.**
- Everything under SyncKit's `ColocatedWorld [CONFIGURE_ME]` is in the shared frame; synced transforms use
  Location space (KB sync-transform#sync-settings, storage-properties "PropertyType.Location").
- On device the first joiner maps; later joiners discover the nearby shared location
  (`LocationCloudStorageModule.getNearbyLocationStores`) and align; the session is ready only when the
  `LocatedAtComponent` reports found (SK using-connected-lenses.mdx, connected-lenses-overview.mdx).
- In Lens Studio, discovery is skipped: `SessionController._startColocated()` sets
  `locatedAtComponent.location = LocationAsset.getAROrigin()` when `isEditor()` (PKG Core/SessionController.ts
  ~l.960). So **in Preview every pane's colocated frame is the AR origin: colocated coords == world coords**
  (identity, assuming `ColocatedWorld` sits at identity). Each pane is a separate user; panes must be visible
  (hidden previews don't join) and set to the same Specs device and Interactive room (SK §2, §11).
- Consequence for testing: panes start at the same camera pose, so a naive per-pane open lands on the same
  spot by accident. **Every spatial test first moves Preview 2's camera ≥ 100 cm sideways** (MovePreviewCamera).
- Start modes (PKG StartModeController.ts; KB start-menu-and-single-player): `START_MENU`, `MULTIPLAYER`,
  `OFF`. `OFF` starts solo with no menu and lets our own control call `StartModeController.getInstance().startMultiplayer()`
  later (documented "Manual Multiplayer Mode Button"). Active Nearby launches still auto-join (launch param).

**F3. Design constraints that follow.**
1. One talker to the bridge: in a session only the music authority (host) polls now-playing and sends
   play/pause/next; guests follow synced state and forward their requests. Keeps the bridge's Spotify load at
   solo level (it backs off on 429s).
2. Recognition (camera + Gemini) runs on the host only while joined; guests' scanner idles (Gemini is already
   rate-limited; one Spotify account cannot follow two phones).
3. Audio is not synced through SyncKit (events cap ~1 KB): every device opens its own `/stream` WebSocket;
   the bridge already serves several listeners. Expect up to ~0.5 s offset between wearers.
4. Shared state lives in storage properties (late joiners get properties, never past events); events only for
   one-shot requests. Shared managers use fixed custom network ids.
5. Existing content stays where it is (scene root), so solo is untouched; only the sync glue lives under
   `ColocatedWorld / EnableOnReady`, and positions cross into/out of the colocated frame explicitly.

## Decisions (PM calls, user away)
- **D1 Start mode `OFF` + our own "Together" pill**, not SyncKit's start menu. Reason: solo must stay exactly as
  today; a menu at launch would add a step and hide the card. (Deliberate deviation from SK §2.3, which assumes
  a menu-first Lens.) Testers join panes by pressing our pill, not "Multiplayer".
- **D2 Host = music authority = owner of a claim-on-create music entity** (normally the session host; a survivor
  re-claims if it leaves). Reason: ownership is the reliable gate in SyncKit; `isHost()` is null before
  election and flaky in two-pane mock (SK §8, §10).
- **D3 Guests' music actions are forwarded**: guest open → host plays; guest close → host pauses; guest panel
  buttons → request event to host. Reason: one talker (F3.1).
- **D4 Guests don't scan** while joined (F3.2). The fist "take-in" gesture is off for guests in a session
  (it needs the camera); "let out" still works and opens like a normal drop.
- **D5 Shared bees: no.** Each wearer keeps their own local swarm, flying out of the same shared portal and
  circling *them*. Reason: bees are host-simulated multi-entity motion (throttled snapshots, ownership on pinch):
  high cost and rate-limit risk for little extra value in a 3-hour box. Revisit only if everything else passes.
- **D6 World spot = the opener's head and drop point**, synced in colocated coordinates; every device runs the
  same `open()` geometry from them, so portal/world position and facing are identical; the portal faces the
  opener. Either wearer may open; a pinch on either cover while open closes it for both.
- **D7 Hand-over trigger = release aimed at the other wearer**: while Carrying, if the drop direction from the
  giver's head is within 25° of the direction to another wearer's head 60–400 cm away, letting go hands over
  instead of opening. Otherwise today's open. One parcel at a time; only its receiver can pinch it.
  *Refined (pass-2 design review):* angles and distances are measured level (horizontal), and the hand must be
  ≥ 8 cm out from the eyes. Reason: a hand at chest height toward a head is ~20° below the eye line and would miss
  a 3D cone.
- **D8 Parcel place (revised at pass-2 design review)**: at the receiver's card distance (45 cm) and card height
  (8 cm below eye), turned 30° from their level forward toward the giver's side (≈ 22 cm sideways), facing their
  eyes. Reason: the first spot (25 cm below eye, straight ahead) lands on the receiver's own playback controls
  (≈ 22 cm below eye) and pill (≈ 26 cm), so pinches would hit the wrong thing; beside the card on the giver's
  side it also reads as "it came from them". It waits until taken. If the receiver leaves, it simply goes: the
  giver's card is back in Ready with the same cover since the toss (H6), so nothing needs to fly back.
- **D9 Presence is quiet**: a count in the pill plus one-line "<name> is here / left" on the existing label.
  No avatars or name tags in passes 1–2.
- **D10 Leaving takes two pinches** (pill → "Leave?" for 3 s → pinch again). Reason: the pill sits near the media
  buttons; one stray pinch must not drop a wearer out (review I2).
- **D11 No Gemini in Preview tests**: with the stand-in cover in the editor, the album scanner does not auto-start.
  Reason: two panes double an already rate-limited quota, and tests use the stand-in (test-plan G).
- **D12 Timing counts from what the host knows**: the host learns a new track only at its next poll (4 s), so
  "follows within N s" counts from the host's `track changed` line, not from the button press.
- **D13 Pass-2 cut order** (if it can't land by ~07:45): first P6 (head dots), then the dot flight in panes other
  than the giver's (the parcel just grows in over 0.4 s), then H9's dedicated test. Never cut H2b (no overlap) or H8.
- **D14 (review M10, coordinator's call) An open shared world stays where it is**: while a shared world is open, a
  release by a wearer who isn't Inside (e.g. was still Carrying when the other opened) doesn't move it. Their dots
  burst and they join the open world where it stands; no new world write, no extra play. Reason: last-writer-wins
  would yank the world from under the wearer who is already in it. Also settles W7: the first open wins.
- **D15 Each pane opens the opener's kind of world**: a mirrored open uses the opener's decision (world or plain
  portal, and which album), never this device's own cover, which may still be loading (review iter-1 I1).
- **D16 The host's catch-up play respects a pause**: the host's play 5 s after someone joins an open world
  happens only if the wearers' last command was play (review M5). An explicit pause stays paused.
- **D17 Bridge mode shows no Spotify login**: while the laptop bridge is in use (always, in a session), the
  LoginButton is hidden for everyone. Reason: it caught pill pinches and started a login on a guest (test B3).
- **D18 Buttons don't move under the finger**: the Spotify row may grow on approach, but each button's centre
  stays put (or it grows on hover only). Reason: in a session a mis-hit reaches the host's Spotify (test B2).

## Roles and vocabulary
- **Host**: owns the music entity; its laptop bridge plays (the same bridge for everyone, configured in the Lens).
- **Guest**: any other joined wearer. **Solo**: never pressed Together (or left).
- Panes: A = "Preview 1", B = "Preview 2", C = "Preview 3" (late joiner). Log tag for all new lines: `[Together]`.
- Proposed custom network ids (Engineer may rename; record in ENGINEER_LOG): `itt_music`, `itt_world`,
  `itt_parcel`, per-player `itt_head_<connectionId>`.

## Test setup (all multi-pane criteria)
T0: Two visible panes A, B (PreviewPanelTool openPreview), same Specs device + Interactive room, Device Type
Override Specs (WebSocket needs it); `CameraCoverSource.standInInEditor` ticked and no `[AlbumRecognizer]` scan
lines (D11); Session ID randomized before the run; join panes ≥ 2 s apart (near-simultaneous joins can each create
a store); monitor via ConnectedLensMonitorTool after both panes joined, showing exactly one store per custom id.
Spatial tests: move B's camera ≥ 100 cm sideways and turn it to face A's start. Shared coordinates = ColocatedWorld's
frame (not `EnableOnReady`, which sits at +40 cm z). Pause previews when done.
Bridge evidence: every command a device really sends to the bridge logs `[Together] bridge: <cmd> (for <name>)`;
the host logs `[Together] track changed: <title>` when its poll sees a new track.

## User stories and acceptance criteria

### Join (foundation)
*As a wearer I tap "Together" and know I'm in, without anything else in my way.*
- **J1 Solo start** — fresh refresh, nobody presses Together: no SyncKit start menu or colocation UI renders in
  any pane; nothing under `EnableOnReady` is enabled; A logs `[InsideTheTrack] Ready` and shows the card; the
  "Together" pill is visible below the playback controls.
- **J2 Join** — press the pill in A, then B. Within 20 s: monitor `userCount ≥ 2` (excluding
  `STUDIO_CONNECTED_LENS_MONITOR`); each pane logs `[Together] joined as host` or `joined as guest`; exactly one
  pane says host; `itt_music` has a non-empty owner equal to the host pane's connectionId.
- **J3 Indicator** — after J2 the pill text in both panes reads "Together · 2" (QueryRuntimeSceneTool Text).
- **J4 Clean logs** — no exception/Error lines from SyncKit or `[Together]` in either pane during J1–J3
  (the "Host requires authentication" mock warning is allowed).
- **J5 Two-step Leave** (D10) — one pinch on the joined pill shows "Leave?" and nothing else changes; after 3 s it
  reverts to "Together · N". A pinch while "Leave?" shows leaves: the pane logs `[Together] solo again: polling and
  scanning`, and the other pane's count drops within 10 s. Pressing Together again rejoins (in Preview this resumes
  the same session, `onSessionResumed`): role and following come back (L2 holds again) with no refresh.
- **J6 The pill never lifts the cover** — a pinch held ≥ 0.6 s on the pill (join, "Leave?", leave) while Ready logs no
  `[InsideTheTrack] Carrying` line, and the stage stays Ready. Same for Play/Pause/Next.
- **J7 Pill clear of the buttons** — the pill's bounds are ≥ 1.5 cm below the media buttons at their grown (hover)
  size. A pinch during "Joining…" cancels the join (pill back to "Together").
- **J8 Guest sees a card** — on becoming guest, the deck (card, controls, pill) is shown with the host's cover even if
  this device never scanned an album. (Preview can't show the hidden-deck case; check in code review and on device.)

### Listen together (pass 1)
*As a guest I hear and see what the host's Spotify plays, and my play/pause still works.*
- **L1 One poller** — for 60 s after join, B (guest) makes zero now-playing calls and A keeps polling: each pane
  logs every ~20 s `[Together] role=<host|guest> polls=<n>` (n = all now-playing calls from this device, FlowStatus
  included, counted from the join); B's n stays 0, A's grows by ≥ 10 per minute.
- **L2 Track follows** — the monitor's `itt_music` store holds title, artist, album, imageUrl, playing matching
  A's latest now-playing. Press NextButton in A; A logs `[Together] track changed: <title>` at its next poll. Within
  4 s of that line (D12), B logs `[InsideTheTrack] Now playing: <same title>` and B's CoverLabel text shows the same
  title and artist as A's.
- **L3 Play/pause follows** — PauseButton in A: `playing` becomes "0" in the store within 4 s of A's bridge line and
  B logs `[Together] following: paused`; PlayButton in A restores "1" the same way.
- **L4 Guest control forwarded** — PauseButton in B: B logs `[Together] asked host: pause`; the monitor shows
  B's request message; A logs `[Together] request from <B name>: pause` and `[Together] bridge: pause (for <B name>)`;
  store `playing` = "0" within 4 s. B logs no `bridge:` line. Same for NextButton.
- **L5 Both hear** — both panes log `[SpotifyAudio] connected` and neither logs `disconnected; retrying` in 60 s.
- **L6 Late joiner** — open C after a track plays, set up as T0, press Together: within 5 s C shows the current
  title and cover, its `playing` matches the store, and C's polls stay 0.
- **L7 Host leaves** — run with B joined first (B = host), then `closePreview` B: within 10 s A logs
  `[Together] now host`, `itt_music` owner = A, A's polls start growing; the track keeps updating in A.
- **L8 Guest leaves** — close B (guest): A's polling and music continue without a gap; A's pill reads
  "Together · 1". (The "<B name> left" label line is P2, pass 3.)
- (L9 retired: pass 1 ships world mirroring, so a guest's open is covered by W1/W5 with roles swapped.)

### Same room, same place (pass 1)
*As either wearer I see the world open at one real spot, the same for both of us.*
- **W1 Mirror open** — B's camera moved per T0. In A, pinch the stand-in card, drag ≥ 10 cm (not toward B), release.
  Within 2 s B logs `[InsideTheTrack] Opening: opened by <A name>`; both panes log
  `[Together] world open at (x, y, z) by <A name>, world: <album|none>` with equal values; the Portal object's world
  position in B equals A's within 2 cm and its forward vectors agree (dot ≥ 0.999) (QueryRuntimeSceneTool per pane).
- **W2 Anchored to the room, not to B** — B's portal is > 50 cm from (B's head + B's forward × portal distance).
- **W3 Album world** — with Flower Boy or Dreamland as the shared track, W1 shows the world in both panes
  (Fynn's reveal / HeatWaves objects enabled in B) at the same spot within 5 cm; both panes' `world open` line
  names the same album (`worldOpen` itself is a getter, not queryable). Never a world in one pane and a portal in the other.
- **W4 Close from the guest** — in B pinch the cover while Inside: both panes log `Closing` then `Ready` within
  3 s; `itt_world` open = "0"; exactly one `[Together] bridge: pause` line across both panes.
- **W5 Music once** — on W1 (and on W1 opened from B), exactly one `[Together] bridge: play` line across both panes,
  from the host; no dust burst or music in a pane that only mirrors.
- **W6 Late joiner** — C joins while the world is open: within 5 s C is Inside with the portal/world at the same
  spot (within 2 cm), with no gesture in C.
- **W7 Near-simultaneous opens** — A and B release in the same message (parallel calls): the store ends with one
  value; both panes show one portal at one spot (within 2 cm). By D14 that is the first open's spot.
- **W8 Leaving keeps the world** — closing either pane leaves the world open, unchanged, for the other.
- **W9 A late release joins, never moves** (D14) — B starts a long carry (Drag ≥ 4 s, pulled ≥ 10 cm, not aimed at A);
  meanwhile A opens the world. When B lets go: B's dots burst; B logs `Opening`/`Inside` at A's spot (`world open
  at` values equal to A's); the `itt_world` state (id, position) is unchanged on the monitor; A's Portal position is
  unchanged within 1 cm; no second `bridge: play`; no `Closing` anywhere.
- **W10 Same kind of world everywhere** (D15) — W6 run twice: host Inside a world album (Flower Boy) and host Inside a
  plain-portal album (e.g. BEST INTEREST). Each time the late joiner's `world:` value and its visible kind (world vs
  portal) match the host's, and so does a guest after a track change within 2 s of the open.

### Hand the cover over (pass 2)
*As the giver I toss the cover to my friend; as the receiver I find it waiting for me and open it.*
- **H0 Presence** — each joined pane writes its head position (colocated, ≤ 5 Hz) to its own owner-scoped store;
  moving B's camera changes B's store within 1 s; a pane that leaves loses its store.
- **H1 Aim cue** — in A, carrying the cover with the hand moving toward B's head (within 25°): A's label hint
  reads "Let go to hand it to <B name>"; aimed elsewhere, the normal hint.
- **H2 Toss** — release while aimed at B: no `Opening` in either pane; A logs `[Together] parcel sent to <B name>`;
  within 2 s both panes show the parcel enabled at the same position (within 2 cm), 35–55 cm from B's head,
  3–13 cm below B's eye level, 20–40° (level) from B's forward toward A's side, facing B (parcel forward ·
  direction to B's head ≥ 0.9) (D8 revised).
- **H2b Clear of B's own deck** — the parcel's bounds (art, label and collider) don't intersect B's card, label,
  playback controls or pill at the moment it lands (GetBoundingBox / runtime AABB in B's pane); a pinch on B's
  Play/Pause still hits the button, not the parcel.
- **H3 What the receiver sees** — B's parcel: the shared cover's picture in a glass frame (BeveledPrism, as
  `CoverFrame`), a slow light running round the rim (only in B's pane), and a glass label "From <A name> · pinch
  to open". A sees the same parcel labelled "For <B name>", no rim light, no pinch prompt. Should: B's label line
  says "<A name> handed you the cover" for ~3 s as it lands (the P2 mechanism).
- **H4 Only the receiver** — pinch on the parcel in A: nothing happens, A logs `[Together] parcel is for <B name>`.
  Pinch in B: B logs `[InsideTheTrack] Carrying: … parcel` and the pieces rise from the parcel (B's own card stays
  put); the parcel art disappears in both panes within 1 s; `itt_parcel` phase = carried. A short pull sends the
  pieces back and the parcel shows again.
- **H5 Receiver opens** — B pulls ≥ 10 cm and releases (not aimed at A): W1 holds with roles swapped.
- **H6 Giver after the toss** — A's card is back in Ready with the same cover; A can still pinch it.
- **H7 Miss** — release aimed at nobody: today's open (W1). No parcel.
- **H8 Receiver leaves** — close B while the parcel waits: within 5 s the parcel is gone in A (A logs
  `[Together] parcel returned: <B name> left`) and A is Ready with the same cover. Same if the owner of `itt_parcel` was B.
- **H9 Late joiner** — C joining while a parcel waits sees it at the same spot (within 2 cm), labelled "For <B name>".

### Solo stays as today (every pass)
- **S1** — one pane, never joined: pinch-pull-release opens the portal/world exactly as before (same log lines:
  `Carrying`, `Opening`, `Inside`), close works, polling every 4 s, recognition flow unchanged on device.
- **S2** — the only visible solo change is the Together pill: its bounds don't intersect the card, the label or the
  playback controls (GetBoundingBox / runtime AABB); it never covers the portal or world.
- **S3** — no `[Together]` lines in solo other than one startup line; no SyncKit errors (e.g. "Location Cloud
  Storage Module must be set!").
- **S4** — Leave (J5) returns the pane to solo: a former guest resumes its own polling (and scanning on device);
  role = solo, no relay left attached (a tap while solo never reaches another device later).

## Polish criteria (Specs UI style: UIKit glass, as CoverFrame / CoverLabel)
- **P1 Pill** — a BeveledPrism glass pill ≤ 3 cm tall under the playback controls, child of the deck (follows the
  card). States: "Together" → "Joining…" → "Together · N" → "Leave?"; on failure "Couldn't join" (reason on the
  label line) for 3 s, then "Together"; "Reconnecting…" while the connection is lost (never "Together · 0").
  Visible in Ready and (compact) Inside; hidden while Carrying, Opening, Closing.
- **P2 Arrivals** — "<name> is here" / "<name> left" for ~3 s on the existing label line; no new panels or toasts;
  never for the Connected Lens Monitor's own connection.
- **P3 Guest controls look and work the same** (forwarded), never greyed out.
- **P4 Parcel** — as H3; arrives as the cover's glowing dots flying from the giver's hand to the parcel spot
  (≤ 1.2 s) in every pane; pulses gently while it waits; nothing else floats in front of the receiver.
  (The flight in panes other than the giver's may be cut per D13: then the art just grows in over 0.4 s.)
- **P5 Nothing extra on screen** — no SyncKit Examples, start menu, debug text or colocation UI in Preview; the
  validator (`ls-clad:specs-sync-kit-validator`) reports no issues except the intentional `OFF` start mode.
- **P6 (optional, last)** — a faint glass dot above each other wearer's head (≤ 3 cm), only while joined.

## Priority and plan (Engineer passes, to ~08:55)
1. **Pass 1: join + Listen together + Same room.** SyncKit (OFF), pill with count and two-step Leave, music
   entity, guests follow and forward, mirrored world open/close at the shared spot, late joiner.
   Check: J1–J8, L1–L5, L8, W1–W6, W8, S1–S4. Stretch: L6, L7, W7.
   *06:20: 23 of 25 must pass, J6 and J7 fail (test-iter1); L6 and L7 (Leave variant) pass. Fix commit before pass 2:
   review-iter1 I1 and I2, test B1–B3. After it, re-test per `mp-loop/pm-iter1.md`, including the new W9 and W10.*
2. **Pass 2: Hand the cover over + presence.** Head presence, aim test, parcel store + glass parcel, receiver pinch
   → Carrying. Check: H0–H8 incl. H2b (H9 stretch); re-check W1, L2, S1. Cut order: D13.
3. **Pass 3: polish, fixes, docs.** P1–P5, review/test fixes, fill the two sections below. P6 only if all green.
Rule: if a pass misses its box, ship what passes, record the rest under Known limits, move on.

## How to try it on two Specs (draft; Preview-verified flows, device steps from the docs, not yet tried on glasses)
**Before.** One laptop runs the bridge and tunnel (Docs/Phone-Album-Flow.md "Setup"), with the Spotify app's output
on BlackHole. The bridge serves several `/stream` listeners, so both pairs of glasses get the sound. In Lens Studio
the SpotifyBridgeClient has the tunnel's Base Url and the bridge key, and RemoteServiceGatewayCredentials has its
token. Both wearers stand in the same, well-lit room.
1. **Push to both Specs.** One Lens Studio: push to one device at a time, with the other asleep or unplugged.
   Two Lens Studios: set the same Session ID in each Connected Lens Module before pushing.
2. **Spectacles app, on each phone.** Turn on Extended Permissions, or accept the camera prompt at every launch.
   Optional: under Developer Settings > Skip Session Selection, paste the same Session ID (a UUID) on both, so
   Together joins that session directly.
3. **Launch on both glasses before any music plays.** Each launch pauses the shared Spotify once (Known limits).
   The Lens opens as today, solo, with no menu.
4. **Host** (the phone with Spotify): show the album on the phone. When the card appears, pinch the small glass
   **Together** pill under the playback controls. It reads "Joining…". Pick "Start New" if the system asks, then
   look slowly around the room while the glasses map it. The pill reads "Together · 1".
5. **Guest**: pinch Together. Pick the host's session (their name or Bitmoji) if asked, or launch from **Active
   Nearby**, which joins straight away. Look at the same part of the room until the pill reads "Together · 2". The
   guest's card now shows the host's cover. Both hear the host's Spotify.
6. **Listen together**: Play, Pause and Next work from either pair of glasses. Only the host's glasses talk to the
   laptop; the guest's presses go through the host.
7. **Same room, same place**: either wearer pulls the cover and lets go. The world opens at that spot for both.
   Pinching either cover closes it for both. A wearer who lets go while a world is already open joins it instead.
8. **Hand the cover over** (pass 2, pending): pull the cover, move your hand toward the other wearer until the hint
   says "Let go to hand it to <name>", and let go. It waits beside their card; they pinch it, pull, and let go.
9. **Leave**: pinch the pill ("Leave?"), then pinch again within 3 s. You are back to solo.
If the pill says "Couldn't join", check Wi-Fi and pinch it again. If the guest never finds the host's session,
use the docs' tip: put device 1 to sleep, start the session on device 2, then wake device 1 and join from Active Nearby.
TODO after a device run: timings, mapping cues, how far apart the wearers can stand.

## Known limits / untested (stub — fill as we go)
- Preview's colocated frame is the AR origin in every pane (colocated == world at ColocatedWorld): real alignment
  between two Specs is only provable on device.
- F1 restriction risk (getPixels, ML output data under Connected Lenses) untested on device; fallbacks exist.
- Device only, hidden by the stand-in in Preview (review-iter0 I1): the deck stayed hidden until this device's camera
  recognized an album, so a fresh guest had no pill and no card. Fixed in pass 1 (the pill has its own root; a guest
  shows the deck); J8 passes in Preview, still to verify on device. A device that never scanned keeps the host's
  cover after leaving (review-iter1 n6).
- Device only (review m7): launching the Lens on a second pair of glasses runs `startSilent()`, which pauses the
  shared Spotify (at launch and 4 s later), and its scanner can load albums into it before joining. Mitigation: the
  host plays again 5 s after someone joins an open world (D16). Until verified on device, launch both pairs before
  starting the music.
- Preview resets: Lens Studio reset every preview twice during pass-1 tests, right after an OAuth refresh (test B4).
  The session drops and every pane must rejoin. This comes from the environment, not the Lens.
- The host polls now-playing about 30–36 times a minute (the stage machine, FlowStatus, and a refresh after each
  command). That is the same as solo, so the bridge load is unchanged; guests poll 0.
- Join cancel (J7) can't be tested in Preview: joins finish in under 1 s there.
- Device suspension / rejoin and the Specs session selector are device-only (SK §10).
- Audio is per-device streaming; wearers may hear up to ~0.5 s apart. Bees are per wearer (D5).
- Guests can't take in a song with the fist gesture while joined (D4).
