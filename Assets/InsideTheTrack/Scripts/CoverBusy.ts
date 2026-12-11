/**
 * Whether the cover's own gestures are under way, for the buttons below it (the Spotify row and
 * the Together pill). A hand pulling back from a pinch or a let-go passes through them, and that
 * must not press one (a stray Previous 0.7 s after letting go skipped the song back).
 *
 * Busy: in any stage but Ready and Inside, and for QUIET_S after the stage changes or the card's
 * pinch starts or ends. Inside the Track writes it; the buttons only read. No imports, so any
 * script may read it without a cycle (Inside the Track imports SpotifyPanel).
 */
const QUIET_S = 1.0

let busy = false
let quietUntil = -1

/** Inside the Track: whether a stage other than Ready or Inside is active. */
export function setCoverBusy(value: boolean): void {
  busy = value
}

/** Inside the Track: the card was pinched or let go, or the stage changed; buttons wait a moment. */
export function coverMoment(): void {
  quietUntil = getTime() + QUIET_S
}

/** True while a button press below the cover is more likely a hand passing through than a press. */
export function coverBusy(): boolean {
  return busy || getTime() < quietUntil
}
