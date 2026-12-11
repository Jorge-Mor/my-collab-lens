/**
 * Who this device is in a Together session, readable by any script without a scene lookup.
 *
 *   solo   never joined, or left: everything works exactly as without Together
 *   host   owns the shared music (itt_music): the only device that talks to the Spotify bridge
 *   guest  joined, not the host: follows the host's music and asks the host to play/pause/skip
 *
 * TogetherMusic sets it; the Spotify scripts and Inside the Track only read it.
 */
export type TogetherRole = "solo" | "host" | "guest"

let role: TogetherRole = "solo"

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
