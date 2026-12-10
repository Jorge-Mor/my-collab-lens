/**
 * Starts Fynn's Flower Boy spatial reveal where the wearer lets go of the Flower Boy card.
 *
 * Jorge's InsideTheTrackInteraction opens the card when it is dropped (or let out of the fist):
 * its stage becomes "Opening" and the drop point is frozen. At that moment this calls
 * `reveal.playAt(dropPoint)`, so the reveal's particle cluster forms where the card was let go.
 * When the card is closed, or anything else takes over, the reveal is reset and hidden.
 *
 * Neither Jorge's nor Fynn's script is changed: the drop point is read from Jorge's script as it is.
 */
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"
import {FlowerBoySpatialReveal} from "./FlowerBoySpatialReveal"

const LOG_TAG = "[RevealOnDrop]"

@component
export class RevealOnDrop extends BaseScriptComponent {
  @input
  @hint("Jorge's Inside the Track: its stage says when the card is dropped and closed")
  insideTheTrack: InsideTheTrackInteraction

  @input
  @hint("Fynn's Flower Boy spatial reveal (autoPlay and autoReplay off)")
  reveal: FlowerBoySpatialReveal

  @input
  @hint("Play only for the Flower Boy cover (the album the bees come from)")
  flowerBoyOnly: boolean = true

  private lastStage = ""
  private shown = false

  onAwake(): void {
    this.createEvent("UpdateEvent").bind(() => this.update())
  }

  private update(): void {
    if (!this.insideTheTrack || !this.reveal) return
    const stage = this.insideTheTrack.stageName
    if (stage === this.lastStage) return
    this.lastStage = stage

    if (stage === "Opening") {
      if (this.flowerBoyOnly && !this.insideTheTrack.showsBeeCover) return
      const drop = this.dropPoint()
      if (!drop) {
        print(`${LOG_TAG} no drop point: the reveal plays in front of the wearer`)
        this.reveal.play()
      } else {
        print(`${LOG_TAG} card dropped at ${drop.toString()}: the reveal starts there`)
        this.reveal.playAt(drop)
      }
      this.shown = true
    } else if (stage !== "Inside" && this.shown) {
      // Closing, or back to Ready by any route: the artwork goes with the card.
      this.reveal.reset()
      this.shown = false
      print(`${LOG_TAG} ${stage}: the reveal is hidden`)
    }
  }

  /** Where the card was let go: Jorge's script keeps it as `carryPos`, frozen once it opens. */
  private dropPoint(): vec3 | null {
    const j = this.insideTheTrack as any
    const p = j.carryPos ?? j.heroFromPos
    return p && typeof p.x === "number" && (p.x !== 0 || p.y !== 0 || p.z !== 0) ? (p as vec3) : null
  }
}
