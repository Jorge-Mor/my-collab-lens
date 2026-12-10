# Inside the Track | SPECS Hack Brussels build playbook
December 10–11, 2026 · Brussels local time · Reference-led, device-first

## The decision
Match the reference's handoff, not its literal pixels: **album cover on phone → pinch at the artwork → colored dust peels into a dense, palm-sized cloud → carry it across the gap → open fingers → dust spreads at the chosen spot → a horizontal sunflower world grows around one clear subject and the music lands.** The phone still shows the cover. The world now belongs to the room, not the phone or the hand. If the judge only remembers one thing, it should be that the thing they carried visibly became the world they placed.

Build one finished Flower Boy–inspired world first, with original/cleared art and an original/cleared audio cue unless exact use is confirmed by the organizer and rights holder or licence. The reference is inspiration, not a submission asset. Do not copy its third-party music player branding or claim you captured what you did not. No actual playback sync or extraction from the phone is needed: the phone is the visual source, the Lens plays the local cue. Further albums are stretch only after the whole loop passes on glasses. No Spotify/Apple Music integration, generative runtime content, room mesh reconstruction, custom native plugin, or cross-device pairing in the critical path.

## What the actual clip shows
I inspected the entire 58.37 s uploaded screen recording at half-second intervals, including a rotated close look at the first transfer. The output audio channel is effectively silent throughout, so the file does not establish music onset, sound effects or a beat match. The Story's visible music label is not evidence that the AR demo itself plays that track. These are elapsed reference timestamps, not lengths you must encode.

| Approx. elapsed | Visible behavior | Reproduce as |
| --- | --- | --- |
| 0–5.5 s | Real room and orange music player; small Cover Flow label by the phone; hand approaches the art. | Static, locally loaded phone player artwork; brief “Pinch the cover” label near the art that gets out of the way. |
| 5.5–6.5 s | Orange specks gather at the artwork and separate into a compact round cluster; the printed/on-screen cover remains. | Spawn source-colored particles at the cover plane, not already in the room. Transition from a flat seed to a rounded volume as the hand moves off the screen. |
| 6.5–8.5 s | View follows that dense cluster past the phone and toward the lamp. The cluster moves independently of the phone. | Direct pinch holds a single cloud at the tracked pinch point; animate a short elastic catch-up without lagging a full hand-width. Let the wearer take as long as they want. |
| 8.5–10 s | Cluster breaks into sparse dust; there is a short moment of anticipation before the flowers appear. | On valid release, freeze the destination in world coordinates, kick off a splay, briefly clear the center, then grow the scene from that exact point. |
| 10–13 s | Sunflowers spread horizontally across existing furniture; a small figure rises near the center. The real room stays visible. | A shallow, wide layered field, with a bright center subject behind the first flower row. Favor a clear growing silhouette and real parallax over dense pixel fidelity. |
| 15–22 s | A crossing-themed cover repeats the lift with pale dust. The release opens a rim and a striped scene replaces the flowers. | Evidence for same gesture across albums and distinct palettes; not required for the first submission. |
| 24–33 s | A pale pink cover repeats the carry with pale particles; a glowing contour and a soft, wide art world follow. | A brief feathered rim is a reusable visual transition, not a full-screen flash. |
| 45–55 s | Blue art sheds blue particles. After the carry and dispersal, a low green scene resolves with a car-like silhouette and blue backdrop. | The color of the cloud should preview the world it becomes. Anchor near eye-visible furniture rather than replacing the real room. |

The clip cannot tell us whether the original phone used an image marker, custom tracking, a composited shot, a network connection, or which input event fired. The implementation below is how to reproduce what is visible on SPECS, not a claim about how the source was built.

## One project, two pickup modes
1. Start in a **new SPECS Base Template**, not last night's cube rehearsal. Keep its World camera, SPECS target and Interaction Kit prefab. Use the event-approved Lens Studio build and firmware; the Intel Mac ran the 5.25-series rehearsal, but correct loanee firmware pairing is still unverified. If your Mac can't push with the event setup, have a mentor test on a teammate's supported Mac/Windows machine or ask for an event workstation. Do not spend the morning trying random builds.
2. First get a simple virtual cover floating at an easy near-hand height to pinch and release. This is the shipping fallback, not a throwaway. Use the included Interactable/Manipulation sample to confirm real pinch first. For the phone version, put your phone on a dark stand at a comfortable reach and show a static original or licensed cover with distinct asymmetric high-contrast detail. In the **Marker Tracking** workflow, import the exact displayed picture and enter its real displayed dimensions in cm. Use a single pose plus a known artwork-center offset. Turn off screen dimming during the demo if appropriate; test glare and white brightness at the table. Don't assume the older “Marker” template is compatible just because Marker Tracking is supported.
3. **Manual registration fallback:** if the displayed marker jitters or won't lock, place the phone physically in a fixed cradle and place the virtual card immediately above its top edge using a setup/recenter action. Keep the card anchored in the session, not head-locked. If you cannot align the cradle reliably, demo as a floating card and describe it honestly. In either version, you keep direct pinch, cloud-in-hand and world placement.
4. **Never parent the released result to the phone tracker, the hand, or the camera.** While idle, the cover follows its source. At grab, take a snapshot of source pose and detach the carried cloud. At release, freeze the last valid world pose into an independent scene root. Use world tracking for this one session; add World Query only if a real table snap adds value after free-space release works. If no surface hit, keep the free-space seed. No cross-session Spatial Anchors necessary.
5. Route marker loss, hand loss and duplicate releases explicitly. Idle loss hides/pauses the phone target; after grab, phone loss does not matter. Interaction Kit's canceled event is **not** release: clear without playing music, or restore Ready and show “Try again.” Keep one active interactor. Handle normal end and normal end outside the original target once; make any second trigger a no-op until reset. Expose one reliable “Reset” action after reveal and keep a laptop or Lens reload as operator backup. Don't reset by tethering the effect to where the phone is.

**Suggested scene tree**

    Main Camera [Device Tracking: World]
    Interaction Kit [template]
    InsideTheTrack
      SourceMarker [optional, visible cover pose only]
      FixedSource [world-space fallback]
      CoverHitTarget [collider + Interactable, near hand]
      CarryCloud [independent world root, effect follows active pinch]
      ReleaseBase [independent world root, latch at release]
        Scatter/VFX
        FieldRoot
          NearFlowers / MidFlowers / FarFlowers
          Hero / optional backdrop rim
        MusicCue
      ResetTarget

State machine: `Ready → Carrying → Reveal → Playing → Ready`. Cancel takes Carrying back to Ready. Set up one reset path that stops audio, clears the timers, hides the field, resets source/particle data and re-enables the cover. Log only state transitions: source ready, grab ID, release ID and world coordinates, canceled, cue started, reset. Avoid noisy per-frame logs.

## The look and timing
- **Grab:** in about 0.15–0.25 s, seed specks on the art and draw them toward a small cloud centered near the pinching fingers. As the hand moves, make the source-to-cloud bridge obvious for the first 10–20 cm. Keep the virtual particles sparse right at the fingertips so the judge can still see their hand. Start with a cloud about 10–14 cm across; make it bright orange/gold with red accents, not a diffuse smoke puff. Use a reusable small custom VFX graph if it compiles quickly, otherwise 24–48 pooled bright sprites with seeded positions and no per-frame instantiation. Start readable and cheap; tune in hardware, not by adding particle count blindly.
- **Carry:** follow the real pinch world position with a small smoothing window and a visible hand offset only if it improves finger visibility. No running music timer during the hold. A short pickup sound is optional. No scripted duration, no auto-drop, no dependence on viewing the old cover.
- **Drop:** timestamp release. For example, 0–180 ms compact cloud stretches into a dust arc; 180–400 ms splay and the center clears; 400–1100 ms a staggered left/right bloom fans across the room; by about 1.4 s the hero is up. These are tuning targets, not claims about the source's timing. For identity, carry the same warm palette into seed, arc and flower centers. Reuse geometries/materials; three depth bands of flower silhouettes plus two or three actual depth layers beat hundreds of independent 3D assets.
- **Music:** choose a 10–15 s cleared clip that begins right on a useful cue or contains a known short lead-in. Run one release sequence and start AudioComponent once; time the hero bloom against the measured cue. Test a dry tap with speakers at venue volume. No live beat detection or track streaming. Snap documents a script-set Low Latency mode if default playback demonstrably misses the cue; the safe fallback is to keep the visual timing musical without making your only proof of success sub-frame sync.
- **SPECS optics:** preview with Simulate Device Display enabled and test under event lighting. Black does not darken the room on this display. Use luminous flowers with warm highlights, not an opaque dark video sky. Keep early cue, cloud and central payoff inside the glasses' view and let field edges extend only as a reward when the judge looks sideways. Start with a ~1.1–1.5 m-wide shallow field for table setup at ~1.5–2 m viewing distance, then tune. Keep safe stationary demo space and no instruction to walk into a real obstacle. Judge should be able to turn their head and return to the same fixed field.
- **Fallback look:** compile-safe sprites plus one hero on a shallow world-space layout. If custom VFX fails, keep the live handoff with sprite pool, radial scatter, and layer-scale animation. If the phone is unreliable, drop the source marker, not spatial interaction. If movement handling is unstable but direct pinch is reliable, use a deliberate second pinch to plant the seed at a marked spot as an explicitly different fallback; do not present it as a tested drag.
- **Out of scope for Thursday:** cloned Apple or other player UI, exact optical occlusion of furniture, transparent video, runtime meshes generated from album images, multiple songs, full-room environmental masking.

## CLAD: cut-and-paste prompts, one checkpoint each
Open Claude from the new project's folder after Lens Studio is open, `~/.local/bin/claude`, and verify `/mcp` shows lens-studio connected. CLAD is already installed in user scope. The cube verified two manual Preview clicks and no cube-script errors, not simulated hands on hardware. LEAF timed out and is unnecessary for the critical path. Keep each prompt limited to the project; review changes and test the actual editor after each slice. Avoid auto-installing unrelated plugins, publishing, changes outside the project, or opening another project's folder.

**1. Interaction and world lock**
> Make the interaction skeleton for Inside the Track for SPECS in the currently open fresh Base Template. First list the actual Interaction Kit version and relevant installed APIs without changing anything. Then add one virtual cover Interactable, one hold object and one world-root drop marker. Use the installed Interaction Kit components and events, not invented API calls. Grab starts only on our cover; update from the grabbing hand or mouse interactor and accept one valid release. Handle release outside the original target; canceled or lost tracking must not act as release. Add one reset. No Marker Tracking, audio, particles, LEAF or publishing. Compile, give me exact manual SPECS 27 Preview steps and log expectations, then stop.

**2. Release and presentation**
> Keep the working input and reset code unchanged. Replace the hold object visual with one small warm particle cloud or a lightweight pooled sprite fallback. On valid release, keep the root world-locked and sequence scatter, three staggered sunflower bands, and one hero. Expose timings, world scale and asset references in Inspector. Wire one local audio asset reference to start once on release; if the asset is not assigned, log one warning and continue without audio. Use supplied/cleared assets or real placeholders; no external downloads, LEAF, publishing, or device push. Compile, list changed files, and stop for a manual run.

**3. Phone pickup, only once the release loop passes**
> Add an optional phone-artwork pickup source using SPECS-compatible Marker Tracking and the imported image asset, with configured physical dimensions. Keep the existing fixed world-space source independently selectable in the Inspector and keep all tested carry, release, audio and reset behavior. Hover shows a short cue; phone movement/loss after grabbing never moves the final field. Do not use the unsupported older marker template, Snapcode tracking, OCR, mobile motion-controller APIs, or any internet service. Compile and give an on-device test checklist. Do not replace the proven fallback.

If Claude runs for 10 minutes without a new verified result, stop it and ask for the next smallest change, referencing the component actually installed. Favor explicit local file diffs and manual Preview; prompt it to query the Logger instead of assuming tool output amounts to hardware confirmation. Save the project at each pass and keep a full working-project copy outside the current folder before the next change. Keep local MCP credentials out of anything shared. One teammate at a time changes scene wiring.

## Thursday/Friday run of show
All times CET. The hardware blocks below are goals; the [official schedule](https://devevents.specs.com/specshackbrussels26) governs. Bring charger/adapter, phone stand or folded card, charger, assets stored offline, and a short reference clip available without Wi-Fi.

| Time | Deliverable and cut line |
| --- | --- |
| Thu 09:00 doors / 09:30 rules / 10:00 teams | Show the 05.5–13 s section. Ask organizers what pre-event work is allowed and exact submission format. Assign one device/tracking owner, Fynn interaction/art/demo, optional third VFX/audio. Tonight's test Lens is rehearsal only. |
| 11:00–11:45 checkout | Verify device/account, firmware and supported editor. Push a fresh SPECS sample and do one real direct pinch on the glasses. If push/sign-in fails, get a mentor early or move to verified teammate machine. |
| 11:45–13:15 | Virtual cover, carry placeholder, release root, reset on-device. **Gate: 5 consecutive cycles** for one wearer; one dropped object stays fixed while they look away and back. Save full working project. |
| 13:15–14:30 | Put the first cloud and simple bloom into the working loop. In parallel prepare an original/cleared cover and audio. If no teammate, use the sprites first. |
| 14:30 Interaction Kit session | Ask Nick/Hogan to confirm release-vs-cancel routing and best phone marker workflow on event firmware. Allocate at most 45 minutes for phone tracking after the core loop. |
| 15:15–16:30 | Try marker placement at actual demo lighting, 5 pickups including 2 with phone pulled away after grab. If it misses more than once or drifts by an obvious amount, ship fixed source and only revisit with spare time. |
| 16:30 Alessio's capture session | Verify actual capture/export and audio workflow with him; capture one honest baseline immediately. Ask for the format/ingest requirements and retain a backup moment. |
| 17:00–19:15 | Refine the geometry, color and audio. Test two uncoached wearers; one deliberate slow carry and one tracking-loss reset. Save second known-good copy. |
| 19:30 feedback | Ask one specific question: “Where did you first realize the album was in your hand?” Fix only an observed UX problem. Capture a usable full take Thursday before 21:00; charge glasses overnight. |
| Fri 09:00–10:30 | Rerun cold start, five runs, two placement locations and room-light test. Nothing new after 10:30 unless it fixes a blocker. If no stable phone pickup, lock fallback now. |
| Fri 10:30–11:30 | Final capture and edit. Keep a second local copy, short MP4 and 3 stills/slides. Verify sound and playback offline. |
| Fri 11:30 freeze / 12:15 submit target | Verify project package, category, stage media, and receipt per event instructions. **Official hard deadline 13:00.** No new feature after freeze. |
| Fri 13:45 stage / 15:15 on-device | Stage uses slides/video only, no live demo. At hands-on, reset between wearers, keep phone fixed and glasses charged and loaded. |

## Acceptance and demo
- 5 consecutive grabs/drops/reset with zero duplicate or early audio; two fresh wearers complete without coaching beyond one short hint. Test a 3 s pause mid-carry and an intentional lost hand. Require actual release to drive cue.
- Phone artwork remains on the screen. Receiver sees particles originate at its artwork, not jump in from the side. Phone can leave the scene during carry and after release.
- Field appears at two clearly different intentional drop points; when the wearer turns away and back it is still there. When fixed-source fallback is chosen, be clear which input/output worked.
- Biggest shot: **one continuous wearer-view take** from cover → visible hand carry → release → spread. Optional external opening two seconds establishes physical phone and wearer; don't cut during the handoff. Sample 20 s edit: 0–3 setup, 3–8 carry, 8–17 release/bloom/music, 17–20 title. If capture clips the field, reposition the physical setup and retake; don't replace it with footage from the reference.
- Suggested category: **Hands-On**. Pitch: “You usually tap an album cover to play it. On SPECS, you pull it out of your phone and give the song a place in the room.” Keep a prepared slide alternative if recording fails but prioritize a real clip. Don't describe a staged or placeholder feature as implemented.

## Primary references
- [Official SPECS Hack agenda, rules briefing and submission](https://devevents.specs.com/specshackbrussels26)
- [SPECS Base Template](https://docs.lensstudio.com/get-started/set-up/set-up-lens-studio-for-specs) · [CLAD in Claude Code](https://docs.lensstudio.com/build-with-ai/clad/set-up/developer-mode-with-claude-code) · [CLAD skills](https://docs.lensstudio.com/build-with-ai/clad/about/agents-and-skills)
- [Interaction Kit setup and sample](https://docs.lensstudio.com/develop/frameworks/interaction-kit/get-started) · [Trigger/drag/cancel](https://docs.lensstudio.com/develop/frameworks/interaction-kit/interactionsystem) · [Hand tracking](https://docs.lensstudio.com/develop/frameworks/interaction-kit/handtracking)
- [SPECS Marker Tracking](https://docs.lensstudio.com/develop/capabilities/ar/world/marker-tracking) · [World Query](https://docs.lensstudio.com/develop/capabilities/ar/world/world-query) · [SPECS Preview limits](https://docs.lensstudio.com/get-started/connect-and-test/preview-lenses-for-specs)
- [VFX Graph Optimization](https://docs.lensstudio.com/develop/foundation/graphics-materials-and-particles/vfx-editor/vfx-graph-optimization) · [Audio Component](https://docs.lensstudio.com/develop/foundation/audio-and-voice/playing-audio) · [Additive display](https://docs.lensstudio.com/design/introduction/additive-display-and-color)
- [Intel Lens Studio 5.25.1 release](https://ar.snap.com/download/v5-25-1) · [Device connection](https://docs.lensstudio.com/get-started/connect-and-test/connect-lens-studio-to-specs)
