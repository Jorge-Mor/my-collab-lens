/**
 * Keeps track of a picture showing on a real phone.
 *
 * The glasses can track an image they are given (marker tracking). Here the image is
 * the cover of the album just recognized on the phone, as Spotify has it: the marker
 * is made from that picture while the Lens runs, so any album can be tracked, not a
 * set chosen beforehand. While the phone's picture is in view this gives where it
 * is, and the cover to pull rides on it (SongSource.cardAt).
 *
 * How far away the phone is comes from how big its picture looks, so the picture's
 * real size has to be about right: a picture guessed too big is placed too far.
 * Only where the picture is, is used, not how it is turned.
 */
import type {CardSpot} from "./SongSource"

const LOG_TAG = "[PhoneCover]"

export class PhoneCover {
  private readonly object: SceneObject
  private readonly tracker: MarkerTrackingComponent
  private size = 0
  private pretended: CardSpot | null = null

  /** Called when the phone's picture comes into view, and when it is lost. */
  onSeen: ((seen: boolean) => void) | null = null

  /** `camera` is the object of the camera the wearer sees through: a tracked image is placed under it. */
  constructor(camera: SceneObject) {
    this.object = global.scene.createSceneObject("PhoneCover")
    this.object.setParent(camera)
    this.object.enabled = false
    this.tracker = this.object.createComponent("Component.MarkerTrackingComponent")
    this.tracker.onMarkerFound = () => {
      const away = this.object.getTransform().getWorldPosition().distance(camera.getTransform().getWorldPosition())
      print(`${LOG_TAG} Sees the picture on the phone, ${away.toFixed(0)} cm away`)
      if (this.onSeen) {
        this.onSeen(true)
      }
    }
    this.tracker.onMarkerLost = () => {
      print(`${LOG_TAG} Lost the picture on the phone`)
      if (this.onSeen) {
        this.onSeen(false)
      }
    }
  }

  /**
   * Starts looking for `picture`, which shows `heightCm` tall on the phone. It takes
   * the place of the picture looked for before. False if this picture can't be tracked.
   */
  look(picture: Texture, heightCm: number): boolean {
    try {
      const marker = picture.createMarkerAsset()
      marker.height = heightCm
      this.tracker.marker = marker
      this.size = heightCm * marker.getAspectRatio()
    } catch (e) {
      print(`${LOG_TAG} Can't track this picture: ${e}`)
      this.object.enabled = false
      return false
    }
    this.object.enabled = true
    print(`${LOG_TAG} Looking for the picture on a phone, ${heightCm} cm tall there`)
    return true
  }

  stop(): void {
    this.object.enabled = false
  }

  /** Where the phone's picture is now, or null while it is not in view. */
  spot(): CardSpot | null {
    if (this.pretended) {
      return this.pretended
    }
    if (!this.object.enabled || !this.tracker.isTracking()) {
      return null
    }
    return {position: this.object.getTransform().getWorldPosition(), size: this.size}
  }

  /** Stands in for a phone where there is none, as in the Lens Studio Preview. Null ends it. */
  pretend(spot: CardSpot | null): void {
    this.pretended = spot
  }
}
