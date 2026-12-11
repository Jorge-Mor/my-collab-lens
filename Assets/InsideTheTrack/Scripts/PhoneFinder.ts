/**
 * Finds the phone the wearer is holding up, on the glasses, several times a second.
 *
 * Two things say where it is, neither of which needs to know what is on its screen:
 *
 * The camera's picture. Snap's Household Objects Detection Model (Asset Library) runs
 * on it. That model knows one kind of thing, a "household object": a cell phone is
 * one, and so are cups, books and remotes. It says where such things are, not which
 * they are. So of what it finds, only a box shaped and placed like a phone held
 * upright before the glasses counts, and the surest of those is taken for the phone.
 * The model's picture is a strip down the middle of the camera's, cut with Snap's
 * Crop Camera Texture: the model's picture is tall and the camera's wide, and
 * squeezed into it a phone is a sliver. How far the phone is comes from the hand
 * that holds it, when a hand is tracked on the way to it, else from how long it
 * looks (a phone is about 15 cm long).
 *
 * The hand. The glasses say when a hand is holding a phone. When the picture shows
 * no phone, the phone is where that hand is.
 *
 * The model answers with a score for each cell of a grid laid over its picture, and
 * a box for each cell, as offsets from the cell's middle. Reading that follows
 * MLController.js in Snap's Object Detection package.
 *
 * A look by the model takes the glasses a good part of a frame's time. So no frame
 * waits for one: a look runs alongside the frames and its answer is used when it
 * comes; there are at most ten a second; and there are none at all while nobody
 * asks where the phone is (spot). Run every frame and waited for, as it first was,
 * the model alone held the whole Lens to its own pace.
 */
import {IK} from "InteractionKit.lspkg/IK"
import type TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"

const LOG_TAG = "[PhoneFinder]"

// The least sure a box may be. Lower than the package's own 0.45: the box must also
// be shaped and placed like a phone, which is what tells it from the room's other things.
const SURE_ENOUGH = 0.3
// A phone held upright: taller than wide, its width this part of its height.
const SLIMMEST = 0.3
const WIDEST = 0.85
// Held up near the middle of the picture: 0 the middle, 1 an edge.
const NEAR_MIDDLE = 0.8
// Neither a speck nor the whole picture: its height as a part of the picture's.
const SMALLEST = 0.12
const BIGGEST = 0.9
const PHONE_LONG = 15 // cm
const NEAREST = 15 // cm from the eyes: arm's reach, either way
const FARTHEST = 90
// A hand counts as the one holding the phone when it is this near the way to it (cosine: about 12 degrees).
const HAND_ON_THE_WAY = 0.978
// A phone in a hand: its middle is about this far up the hand from the palm, in cm.
const OVER_THE_PALM = 6
const FOLLOW_RATE = 14 // 1/s: how closely the place keeps to each new answer
// The model looks at most this often: enough to place a phone held in a hand.
const LOOK_EVERY_S = 0.1
// A look not answered for this long is given up, and another may begin.
const LOOK_PATIENCE_S = 1
// An answer stands until the next one comes; with none for this long, it is stale.
const ANSWER_STANDS_S = 0.4
// Not seen for this long, the phone is gone. Longer than the gaps between the model's answers.
const LOST_S = 0.6
// How often the model has looked and how long a look took is printed this often, while it looks.
const REPORT_S = 5

export class PhoneFinder {
  private readonly ml: MLComponent
  private readonly strip: Texture
  private readonly device: DeviceCamera | null
  private readonly hands: {hand: TrackedHand; holdsPhone: boolean}[]
  private scores: Float32Array | null = null
  private boxes: Float32Array | null = null
  private columns = 0
  private rows = 0
  private shape = 0.5 // the model's picture: its width over its height
  private fromModel: mat3 | null = null
  private stripHalf = 1 // half the strip's width, as a part of half the camera picture's
  private stripFor = -1 // the camera picture's width over its height that the strip was cut for

  private ready = false // the model is loaded
  private looking = false // a look is under way
  private lookBegan = -1 // when the latest look began
  private headThen: mat4 | null = null // the head as that look began: its answer is of the picture taken then
  private inView: vec3 | null = null // the phone as the latest answer has it, in the room; null if it showed none
  private inViewHow = ""
  private answeredAt = -1
  // For the report: looks answered and the seconds they took since it was last printed.
  private looks = 0
  private lookSeconds = 0
  private reportedAt = -1

  private place = vec3.zero()
  private seenAt = -1
  private lookedAt = -1
  private seeing = false
  private how = ""

  /**
   * `host` holds the model. `picture` is the camera's picture, and `camera` the
   * camera the wearer sees through.
   */
  constructor(
    host: SceneObject,
    private readonly camera: Camera,
    private readonly picture: Texture,
  ) {
    // In Lens Studio the camera's picture is the Preview itself, so the Preview's own camera places things.
    this.device = global.deviceInfoSystem.isEditor()
      ? null
      : global.deviceInfoSystem.getTrackingCameraForId(CameraModule.CameraId.Default_Color)
    this.hands = [IK.HandInputData.getHand("left"), IK.HandInputData.getHand("right")].map((hand) => {
      const each = {hand, holdsPhone: false}
      hand.onPhoneInHandBegin.add(() => {
        each.holdsPhone = true
      })
      hand.onPhoneInHandEnd.add(() => {
        each.holdsPhone = false
      })
      return each
    })
    this.strip = requireAsset("CropCameraTexture.lspkg/Render/Screen Crop Texture.screenCropTexture") as Texture
    const cut = this.strip.control as RectCropTextureProvider
    cut.inputTexture = picture
    this.ml = host.createComponent("Component.MLComponent")
    this.ml.model = requireAsset("../../household objects detection model.onnx") as MLAsset
    this.ml.inferenceMode = MachineLearning.InferenceMode.Accelerator
    this.ml.onLoadingFinished = () => this.onLoaded()
    this.ml.build([])
  }

  private onLoaded(): void {
    try {
      const input = this.ml.getInput("data")
      input.texture = this.strip
      this.shape = input.shape.x / input.shape.y
      this.fromModel = input.transformer.inverseMatrix
      const where = this.ml.getOutput("loc")
      this.scores = this.ml.getOutput("cls").data
      this.boxes = where.data
      this.columns = where.shape.x
      this.rows = where.shape.y
    } catch (e) {
      print(`${LOG_TAG} Can't use the model: ${e}`)
      return
    }
    this.ml.onRunningFinished = () => this.onAnswer()
    this.ready = true
    print(`${LOG_TAG} Looking for a phone, ${this.columns} x ${this.rows} cells, up to ${Math.round(1 / LOOK_EVERY_S)} times a second`)
  }

  /** Where the phone is now, in the room; null when none has been seen for a moment. Asking is what keeps the model looking. */
  spot(): vec3 | null {
    const now = getTime()
    if (now !== this.lookedAt) {
      const dt = this.lookedAt < 0 ? 0 : now - this.lookedAt
      this.lookedAt = now
      this.look(now)
      const stands = this.answeredAt >= 0 && now - this.answeredAt <= ANSWER_STANDS_S
      const at = (stands ? this.inView : null) ?? this.inHand()
      if (at) {
        if (at === this.inView) {
          this.how = this.inViewHow
        }
        const fresh = this.seenAt < 0 || now - this.seenAt > LOST_S
        this.place = fresh ? at : vec3.lerp(this.place, at, 1 - Math.exp(-FOLLOW_RATE * dt))
        this.seenAt = now
      }
    }
    const seeing = this.seenAt >= 0 && now - this.seenAt <= LOST_S
    if (seeing !== this.seeing) {
      this.seeing = seeing
      if (seeing) {
        const away = this.place.distance(this.camera.getTransform().getWorldPosition())
        print(`${LOG_TAG} Sees a phone ${this.how}, ${away.toFixed(0)} cm away`)
      } else {
        print(`${LOG_TAG} Lost the phone`)
      }
    }
    return seeing ? this.place : null
  }

  /** Has the model look at the camera's picture as it is now, unless it is looking or has just looked. Not waited for. */
  private look(now: number): void {
    if (!this.ready || now - this.lookBegan < (this.looking ? LOOK_PATIENCE_S : LOOK_EVERY_S)) {
      return
    }
    this.looking = true
    this.lookBegan = now
    this.headThen = this.camera.getTransform().getWorldTransform()
    this.ml.runImmediate(false)
  }

  /** The model has answered: where the phone was in the picture it looked at, placed with the head as it was then. */
  private onAnswer(): void {
    const now = getTime()
    if (this.answeredAt >= 0 && now - this.answeredAt > 1) {
      // It has rested since its last look: the report counts from here.
      this.looks = 0
      this.lookSeconds = 0
      this.reportedAt = now
    }
    this.looking = false
    this.inView = this.headThen ? this.inPicture(this.headThen) : null
    this.answeredAt = now
    this.looks++
    this.lookSeconds += now - this.lookBegan
    if (this.reportedAt < 0) {
      this.reportedAt = now
    } else if (now - this.reportedAt >= REPORT_S) {
      const each = (this.lookSeconds / this.looks) * 1000
      print(`${LOG_TAG} ${(this.looks / (now - this.reportedAt)).toFixed(1)} looks a second, answered ${each.toFixed(0)} ms after each began`)
      this.looks = 0
      this.lookSeconds = 0
      this.reportedAt = now
    }
  }

  /** The phone as the model's latest answer has it, if it is in it. `head` is the head when the picture was taken. */
  private inPicture(head: mat4): vec3 | null {
    const scores = this.scores
    const boxes = this.boxes
    const fromModel = this.fromModel
    const w = this.picture.getWidth()
    const h = this.picture.getHeight()
    if (scores === null || boxes === null || fromModel === null || w < 2 || h < 2) {
      return null
    }
    this.cutStrip(w / h)

    let sure = SURE_ENOUGH
    let mx = 0
    let my = 0
    let tall = 0
    for (let i = 0; i < scores.length; i++) {
      if (scores[i] <= sure) {
        continue
      }
      // The box, in the model's own picture: 0 to 1, from the top left.
      const cx = ((i % this.columns) + 0.5) / this.columns + boxes[i * 4]
      const cy = (Math.floor(i / this.columns) + 0.5) / this.rows + boxes[i * 4 + 1]
      const halfW = boxes[i * 4 + 2] / 2
      const halfH = boxes[i * 4 + 3] / 2
      // To the strip, -1 to 1 and up the page, as the package does it; then to the whole picture.
      const a = across(fromModel, 2 * (cx - halfW) - 1, 1 - 2 * (cy + halfH))
      const b = across(fromModel, 2 * (cx + halfW) - 1, 1 - 2 * (cy - halfH))
      const x = ((a.x + b.x) / 2) * this.stripHalf
      const y = (a.y + b.y) / 2
      const wide = (Math.abs(b.x - a.x) / 2) * this.stripHalf * w // pixels of the camera's picture
      const high = (Math.abs(b.y - a.y) / 2) * h
      const slim = wide / Math.max(1, high)
      const size = high / h
      if (slim < SLIMMEST || slim > WIDEST || size < SMALLEST || size > BIGGEST) {
        continue
      }
      if (Math.max(Math.abs(x), Math.abs(y)) > NEAR_MIDDLE) {
        continue
      }
      sure = scores[i]
      mx = x
      my = y
      tall = high
    }
    if (tall === 0) {
      return null
    }

    const eye = this.eye(head)
    const way = this.wayTo((mx + 1) / 2, (my + 1) / 2, eye, head)
    let far = clamp((this.focal(h) * PHONE_LONG) / tall, NEAREST, FARTHEST)
    // The hand that holds it knows better how far it is than its size in the picture does.
    for (const each of this.hands) {
      if (!each.hand.isTracked()) {
        continue
      }
      const palm = palmOf(each.hand).sub(eye)
      const along = palm.dot(way)
      if (along > NEAREST && along < FARTHEST && along / palm.length > HAND_ON_THE_WAY) {
        far = along
      }
    }
    this.inViewHow = `in the camera's picture (${sure.toFixed(2)} sure)`
    return eye.add(way.uniformScale(far))
  }

  /** The phone as the hand that holds it has it, if the glasses say a hand holds one. */
  private inHand(): vec3 | null {
    for (const each of this.hands) {
      const hand = each.hand
      if (!each.holdsPhone || !hand.isTracked()) {
        continue
      }
      const up = hand.middleKnuckle.position.sub(hand.wrist.position).normalize()
      this.how = "in the hand"
      return palmOf(hand).add(up.uniformScale(OVER_THE_PALM))
    }
    return null
  }

  /**
   * Cuts the model's picture out of the camera's, whose width over height is
   * `wideness`: a strip down the middle, as tall as it, of the model's own shape.
   */
  private cutStrip(wideness: number): void {
    if (wideness === this.stripFor) {
      return
    }
    this.stripFor = wideness
    this.stripHalf = Math.min(1, this.shape / wideness)
    const cut = this.strip.control as RectCropTextureProvider
    cut.cropRect = Rect.create(-this.stripHalf, this.stripHalf, -1, 1)
  }

  /** Where the camera that takes the picture is, in the room, for the head at `head`. */
  private eye(head: mat4): vec3 {
    return this.device ? head.multiplyPoint(this.device.pose.multiplyPoint(vec3.zero())) : head.multiplyPoint(vec3.zero())
  }

  /** The way from `eye` out through a point of the picture (0 to 1, from the bottom left), unit length, for the head at `head`. */
  private wayTo(u: number, v: number, eye: vec3, head: mat4): vec3 {
    const device = this.device
    if (device === null) {
      return this.camera.screenSpaceToWorldSpace(new vec2(u, 1 - v), 100).sub(eye).normalize()
    }
    // The camera's own measures count pixels from the top left, with a pixel's middle on the whole number.
    const px = device.principalPoint.x + 0.5
    const py = device.resolution.y - (device.principalPoint.y + 0.5)
    const inCamera = new vec3(
      (u * device.resolution.x - px) / device.focalLength.x,
      (v * device.resolution.y - py) / device.focalLength.y,
      -1,
    )
    return head.multiplyPoint(device.pose.multiplyPoint(inCamera)).sub(eye).normalize()
  }

  /** The camera's focal length, in pixels of a picture `height` pixels tall. */
  private focal(height: number): number {
    const device = this.device
    if (device === null) {
      return height / 2 / Math.tan(this.camera.fov / 2)
    }
    return (device.focalLength.y * height) / device.resolution.y
  }
}

/** The middle of a hand's palm. */
function palmOf(hand: TrackedHand): vec3 {
  return hand.indexKnuckle.position.add(hand.pinkyKnuckle.position).uniformScale(0.5)
}

/** A point carried across by a 3 x 3 matrix, as MLController.js does it. */
function across(m: mat3, x: number, y: number): vec2 {
  const p = new vec3(x, y, 1)
  return new vec2(m.column0.dot(p), m.column1.dot(p))
}

function clamp(x: number, least: number, most: number): number {
  return Math.max(least, Math.min(most, x))
}
