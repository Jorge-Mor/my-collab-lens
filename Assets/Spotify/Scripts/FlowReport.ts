/**
 * Where the phone-album flow is, for the FlowStatus panel. Any script can call reportFlow();
 * with no FlowStatus in the scene it costs nothing.
 */

/** The flow's steps, in order. */
export enum FlowStep {
  Scan = 0, // the camera looks for an album on a phone
  Match = 1, // Gemini named one; waiting until it is sure
  Spotify = 2, // finding it on Spotify and loading it
  Card = 3, // the card is up: pinch it
  Room = 4, // inside the track
}

export type FlowTone = "info" | "good" | "warn" | "error"

export interface FlowNews {
  step: FlowStep
  words: string
  tone: FlowTone
  at: number // getTime() when it was reported
}

let latest: FlowNews | null = null
let cardUp = false

/** Tells the status panel what the flow is doing now. */
export function reportFlow(step: FlowStep, words: string, tone: FlowTone = "info"): void {
  latest = {step, words, tone, at: getTime()}
  if (step === FlowStep.Card) cardUp = true
}

/** The last thing reported, or null before anything was. */
export function latestFlow(): FlowNews | null {
  return latest
}

/** True while the card is shown. */
export function cardShown(): boolean {
  return cardUp
}

/** The card is hidden again, to swap it for another album. */
export function reportCardHidden(): void {
  cardUp = false
}
