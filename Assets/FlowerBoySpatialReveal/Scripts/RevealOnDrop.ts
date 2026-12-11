/**
 * Starts Fynn's Flower Boy spatial reveal when the wearer lets go of the Flower Boy card.
 *
 * Jorge's InsideTheTrackInteraction opens the card when it is dropped (or let out of the fist):
 * its stage becomes "Opening" and the drop point is frozen. At that moment this calls
 * `reveal.playAt(...)` with a point on the way from the wearer to the drop, but further out and
 * lower (`startDistance`, `startBelowEye`): the reveal's particle cluster forms there. At the
 * drop itself, an arm's length away at eye level, the field came up in the wearer's face.
 * When the card is closed, or anything else takes over, the reveal is reset and hidden.
 *
 * The same for Glass Animals' Dreamland, the album of "Heat Waves": its cover opens into the
 * Heat Waves world (HeatWaves.ts), which stands where the cover's picture grows out to.
 * And for The Beatles' Abbey Road (AbbeyRoad.ts), which is built as Fynn's reveal is and
 * starts at the same distance and height.
 *
 * Neither Jorge's nor Fynn's script is changed: the drop point is read from Jorge's script as it is.
 */
import {InsideTheTrackInteraction} from "../../InsideTheTrack/Scripts/InsideTheTrackInteraction"
import {FlowerBoySpatialReveal} from "./FlowerBoySpatialReveal"
import {FieldBees} from "../../FlowerBoyWorld/Scripts/FieldBees"
import {HEAT_WAVES_ALBUMS, HeatWaves, isHeatWavesAlbum} from "../../HeatWaves/Scripts/HeatWaves"
import {ABBEY_ROAD_ALBUMS, AbbeyRoad, isAbbeyRoadAlbum} from "../../AbbeyRoad/Scripts/AbbeyRoad"

const LOG_TAG = "[RevealOnDrop]"

// Bo's bees in Fynn's field (FieldBees: the painted bees made 3D and hovering, and bees that lift
// off the flowers) are off: Jorge's cover bees, flying out of the card, are this world's only
// bees, and Fynn's painted bees stay as he painted them. True brings Bo's back.
const FIELD_BEES = false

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

  @input
  @hint("How far ahead of the wearer the reveal starts, on the way to where the card was dropped (cm)")
  startDistance: number = 180

  @input
  @hint("How far below eye level the reveal starts (cm)")
  startBelowEye: number = 41

  private lastStage = ""
  private shown = false
  // Bo: small realistic bees lift off the field's flowers as the wearer walks through it.
  private bees: FieldBees | null = null
  private readonly heatWaves = new HeatWaves()
  private readonly abbeyRoad = new AbbeyRoad()

  onAwake(): void {
    if (this.reveal && FIELD_BEES) this.bees = new FieldBees(this.reveal, this.reveal.camera)
    this.createEvent("UpdateEvent").bind(() => this.update())
    // The reveal is that album's whole world. Told so, Jorge's script grows the picture out
    // toward it and lets it thin away there, instead of leaving it standing in a portal at
    // the very place the reveal comes up.
    this.createEvent("OnStartEvent").bind(() => {
      if (!this.insideTheTrack) return
      // Fynn's reveal assembles the cover out of its own layers, so the flat picture is not shown first.
      if (this.flowerBoyOnly) this.insideTheTrack.offerWorld(this.insideTheTrack.beeAlbum, true)
      for (const album of HEAT_WAVES_ALBUMS) this.insideTheTrack.offerWorld(album)
      // Abbey Road is built from its pieces the same way: no flat picture first either.
      for (const album of ABBEY_ROAD_ALBUMS) this.insideTheTrack.offerWorld(album, true)
    })
  }

  private update(): void {
    this.bees?.update(getDeltaTime())
    this.heatWaves.update(getDeltaTime())
    this.abbeyRoad.update(getDeltaTime())
    if (!this.insideTheTrack || !this.reveal) return
    const stage = this.insideTheTrack.stageName
    if (stage === this.lastStage) return
    this.lastStage = stage

    if (stage === "Opening") {
      if (isHeatWavesAlbum(this.insideTheTrack.albumName)) {
        const track = this.insideTheTrack
        this.heatWaves.playAt(track.pictureAhead, track.roomAhead, track.portalHeight)
        this.shown = true
        return
      }
      if (isAbbeyRoadAlbum(this.insideTheTrack.albumName)) {
        // Where Fynn's reveal starts, on the way the card was dropped.
        const eyes = this.reveal.camera.getTransform().getWorldPosition()
        const ahead = this.insideTheTrack.roomAhead.uniformScale(this.startDistance)
        this.abbeyRoad.playAt(eyes.add(ahead).add(new vec3(0, -this.startBelowEye, 0)), eyes)
        this.shown = true
        return
      }
      if (this.flowerBoyOnly && !this.insideTheTrack.showsBeeCover) return
      const drop = this.dropPoint()
      if (!drop) {
        print(`${LOG_TAG} no drop point: the reveal plays in front of the wearer`)
        this.reveal.play()
      } else {
        const start = this.startPoint(drop)
        print(`${LOG_TAG} card dropped at ${drop.toString()}: the reveal starts beyond it, at ${start.toString()}`)
        this.reveal.playAt(start)
      }
      this.shown = true
    } else if (stage !== "Inside" && this.shown) {
      // Closing, or back to Ready by any route: the artwork goes with the card.
      this.reveal.reset()
      this.heatWaves.reset()
      this.abbeyRoad.reset()
      this.shown = false
      print(`${LOG_TAG} ${stage}: the reveal is hidden`)
    }
  }

  /** On the way from the wearer to the drop, `startDistance` out and `startBelowEye` under the eyes. */
  private startPoint(drop: vec3): vec3 {
    const eye = this.reveal.camera.getTransform().getWorldPosition()
    const way = new vec3(drop.x - eye.x, 0, drop.z - eye.z).normalize()
    return eye.add(way.uniformScale(this.startDistance)).add(new vec3(0, -this.startBelowEye, 0))
  }

  /** Where the card was let go: Jorge's script keeps it as `carryPos`, frozen once it opens. */
  private dropPoint(): vec3 | null {
    const j = this.insideTheTrack as any
    const p = j.carryPos ?? j.heroFromPos
    return p && typeof p.x === "number" && (p.x !== 0 || p.y !== 0 || p.z !== 0) ? (p as vec3) : null
  }
}
