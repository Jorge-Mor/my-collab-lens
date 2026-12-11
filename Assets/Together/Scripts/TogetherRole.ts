/**
 * Who this device is in a Together session, readable by any script without a scene lookup.
 *
 *   solo   never joined, or left: everything works exactly as without Together
 *   host   owns the shared music (itt_music): the only device that talks to the Spotify bridge
 *   guest  joined, not the host: follows the host's music and asks the host to play/pause/skip
 *
 * TogetherMusic sets the role; TogetherJoin the count of wearers (P8); TogetherWorld holds the
 * pill back while a shared world is about to open here (D19). The Spotify scripts and Inside the
 * Track only read.
 */
export type TogetherRole = "solo" | "host" | "guest"

let role: TogetherRole = "solo"
let wearers = 0
let pillHeldUntil = -1

export function togetherRole(): TogetherRole {
  return role
}

export function setTogetherRole(next: TogetherRole): void {
  role = next
}

/** True while joined as a guest: this device doesn't poll, scan or play; the host does it for everyone. */
export function isTogetherGuest(): boolean {
  return role === "guest"
}

/** P8: wearers in the session, this one included (Lens Studio's monitor not counted). 0 or 1: on your own. */
export function togetherCount(): number {
  return wearers
}

export function setTogetherCount(n: number): void {
  wearers = n
}

/** D19: keeps the pill hidden for `seconds` more (a lease, renewed each frame while needed: it can never stick). */
export function holdPill(seconds: number): void {
  pillHeldUntil = Math.max(pillHeldUntil, getTime() + seconds)
}

export function pillHeld(): boolean {
  return getTime() < pillHeldUntil
}
