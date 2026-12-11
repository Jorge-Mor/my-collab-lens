/**
 * Keeps track of a picture showing on a real phone.
 *
 * The glasses can track an image they are given (marker tracking). Here the image is
 * the cover of the album just recognized on the phone, as Spotify has it: the marker
 * is made from that picture while the Lens runs, so any album can be tracked, not a
 * set chosen beforehand. While the phone's picture is in view this gives where it
 * is and how it is turned, and the cover to pull rides on it (SongSource.cardAt).
 *
 * How far away the phone is comes from how big its picture looks, so the picture's
 * real size has to be about right: a picture guessed too big is placed too far.
 *
 * The tracker places its object under the camera, a few tens of times a second.
 * Read as it is, that object moves with the head between two of the tracker's
 * poses, and stands where the phone was a moment ago. So each new pose is taken
 * once, into the room, and PoseFollower makes the pose to draw from those: steadied,
 * and carried on to where the phone is by now. PhoneTracking has the settings.
 */
import {FollowSettings, PoseFollower} from "./PoseFollower"
import type {CardSpot} from "./SongSource"

const LOG_TAG = "[PhoneCover]"
const HEAD_POSES = 32 // camera poses remembered, one a frame: half a second
const REPORT_S = 1
// A picture can't be tracked nearer the camera than this. The tracker's object lies
// at the camera itself until its first pose is in: that is not a pose.
const NEAREST_CM = 8

/** How the phone's picture is followed. CameraCoverSource has these in the Inspector. */
export interface PhoneTracking extends FollowSettings {
  /**
   * ms. A pose is of the picture as the camera saw it a moment ago, and the head has
   * moved since. It is placed in the room with the head's pose this long ago.
   */
  cameraPoseAgeMs: number
  /** The cover is turned as the phone is. Off: it faces the wearer. */
  alignToPhone: boolean
  /** Degrees about the picture's own x, y and z: turns the cover on it, should the tracker's axes differ. */
  phoneTurn: vec3
  /** Prints once a second how the tracking is doing. */
  logTracking: boolean
}

export class PhoneCover {
  private readonly object: SceneObject
  private readonly tracker: MarkerTrackingComponent
  private readonly follower = new PoseFollower()
  private size = 0
  private wanted = false // a picture is being looked for (look), whether the tracker rests or not
  private resting = false
  private pretended: CardSpot | null = null

  private sampledAt = -1 // the frame's time the tracker was last read at
  private tracking = false
  private mode = ""
  private readonly last = [0, 0, 0, 0, 0, 0, 0] // the tracker's pose under the camera, as last read
  // The head's poses of the last frames: time, place, turn; oldest overwritten.
  private readonly heads: number[] = new Array<number>(HEAD_POSES * 8).fill(0)
  private headCount = 0
  private readonly p = [0, 0, 0]
  private readonly q = [0, 0, 0, 1]
  // For the report.
  private reportedAt = 0
  private poses = 0
  private longestMs = 0

  /**
   * `camera` is the object of the camera the wearer sees through: a tracked image is
   * placed under it. `tuning` is read every frame, so it can be changed while the Lens runs.
   */
  constructor(
    private readonly camera: SceneObject,
    private readonly tuning: PhoneTracking,
  ) {
    this.object = global.scene.createSceneObject("PhoneCover")
    this.object.setParent(camera)
    this.object.enabled = false
    this.tracker = this.object.createComponent("Component.MarkerTrackingComponent")
    this.tracker.onMarkerLost = () => print(`${LOG_TAG} Lost the picture on the phone`)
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
      this.wanted = false
      this.object.enabled = false
      return false
    }
    this.wanted = true
    this.object.enabled = !this.resting
    print(`${LOG_TAG} Looking for the picture on a phone, ${heightCm} cm tall there`)
    return true
  }

  stop(): void {
    this.wanted = false
    this.object.enabled = false
  }

  /**
   * Has the tracker rest, or wakes it. It takes the glasses' time for as long as it
   * looks, whether anyone asks where the picture is or not: so it rests while the
   * cover can't ride on the phone anyway.
   */
  rest(on: boolean): void {
    if (on === this.resting) {
      return
    }
    this.resting = on
    this.object.enabled = this.wanted && !on
  }

  /** Where the phone's picture is now and how it is turned, or null while it is not in view. */
  spot(): CardSpot | null {
    if (this.pretended) {
      return this.pretended
    }
    const now = getTime()
    this.read(now)
    if (!this.tracking || !this.follower.show(now, this.tuning, this.p, this.q)) {
      return null
    }
    const spot: CardSpot = {position: new vec3(this.p[0], this.p[1], this.p[2]), size: this.size}
    // The old follow never turned the cover with the phone; it is kept as it was, to compare with.
    if (this.tuning.alignToPhone && this.mode !== "existing") {
      const turn = this.tuning.phoneTurn
      const onPicture = quat.fromEulerAngles(turn.x * MathUtils.DegToRad, turn.y * MathUtils.DegToRad, turn.z * MathUtils.DegToRad)
      let rotation = new quat(this.q[3], this.q[0], this.q[1], this.q[2]).multiply(onPicture)
      // A picture is only tracked from its front, so its face is toward the wearer. Should
      // the tracker's object face the other way, the cover is turned about: or its back would be drawn.
      const out = spot.position.sub(this.camera.getTransform().getWorldPosition())
      if (rotation.multiplyVec3(new vec3(0, 0, 1)).dot(out) > 0) {
        rotation = rotation.multiply(quat.angleAxis(Math.PI, vec3.up()))
      }
      spot.rotation = rotation
    }
    this.report(now)
    return spot
  }

  /** Stands in for a phone where there is none, as in the Lens Studio Preview. Null ends it. */
  pretend(spot: CardSpot | null): void {
    this.pretended = spot
  }

  /** Reads the tracker, once a frame, and hands the follower each pose that is new. */
  private read(now: number): void {
    if (now === this.sampledAt) {
      return
    }
    this.sampledAt = now
    const camera = this.camera.getTransform()
    const headAt = camera.getWorldPosition()
    const headTurn = camera.getWorldRotation()
    const slot = (this.headCount % HEAD_POSES) * 8
    this.heads[slot] = now
    this.heads[slot + 1] = headAt.x
    this.heads[slot + 2] = headAt.y
    this.heads[slot + 3] = headAt.z
    this.heads[slot + 4] = headTurn.x
    this.heads[slot + 5] = headTurn.y
    this.heads[slot + 6] = headTurn.z
    this.heads[slot + 7] = headTurn.w
    this.headCount++

    const mode = this.tuning.mode
    if (!this.object.enabled || !this.tracker.isTracking() || mode !== this.mode) {
      // Lost, or followed another way from here on: what was known of its movement no longer holds.
      this.mode = mode
      if (this.tracking) {
        this.tracking = false
        this.follower.reset()
      }
      if (!this.object.enabled || !this.tracker.isTracking()) {
        return
      }
    }
    const tracked = this.object.getTransform()
    if (mode === "existing") {
      // As it was: where the tracker's object is this frame, head movement since its last pose and all.
      const at = tracked.getWorldPosition()
      const turn = tracked.getWorldRotation()
      if (tracked.getLocalPosition().length < NEAREST_CM) {
        return
      }
      this.follower.measure(now, at.x, at.y, at.z, turn.x, turn.y, turn.z, turn.w, this.tuning)
      this.found(tracked.getLocalPosition().length)
      this.poses++
      return
    }
    // A pose is new when the object has moved under the camera: the tracker gives no other sign, and no time.
    const at = tracked.getLocalPosition()
    const turn = tracked.getLocalRotation()
    if (at.length < NEAREST_CM) {
      return
    }
    const l = this.last
    if (this.tracking && at.x === l[0] && at.y === l[1] && at.z === l[2] && turn.x === l[3] && turn.y === l[4] && turn.z === l[5] && turn.w === l[6]) {
      return
    }
    l[0] = at.x
    l[1] = at.y
    l[2] = at.z
    l[3] = turn.x
    l[4] = turn.y
    l[5] = turn.z
    l[6] = turn.w
    // Into the room, with the head as it was when the camera saw the picture.
    const head = this.headPose(now - this.tuning.cameraPoseAgeMs / 1000)
    const inRoom = head.at.add(head.turn.multiplyVec3(at))
    const turned = head.turn.multiply(turn)
    this.follower.measure(now, inRoom.x, inRoom.y, inRoom.z, turned.x, turned.y, turned.z, turned.w, this.tuning)
    if (this.tracking) {
      this.longestMs = Math.max(this.longestMs, this.follower.intervalMs)
    }
    this.found(at.length)
    this.poses++
  }

  /** A pose is in. The first after none says so, with how far away the picture is. */
  private found(away: number): void {
    if (!this.tracking) {
      print(`${LOG_TAG} Sees the picture on the phone, ${away.toFixed(0)} cm away`)
    }
    this.tracking = true
  }

  /** The head's pose at time `t`: the remembered one nearest before it, or the oldest there is. */
  private headPose(t: number): {at: vec3; turn: quat} {
    const have = Math.min(this.headCount, HEAD_POSES)
    let slot = ((this.headCount - 1) % HEAD_POSES) * 8
    for (let back = 0; back < have; back++) {
      slot = ((this.headCount - 1 - back) % HEAD_POSES) * 8
      if (this.heads[slot] <= t) {
        break
      }
    }
    const h = this.heads
    return {at: new vec3(h[slot + 1], h[slot + 2], h[slot + 3]), turn: new quat(h[slot + 7], h[slot + 4], h[slot + 5], h[slot + 6])}
  }

  /** Once a second, if asked for: how often poses come, how the phone moves and what the follower makes of it. */
  private report(now: number): void {
    if (now - this.reportedAt < REPORT_S) {
      return
    }
    if (this.tuning.logTracking) {
      const f = this.follower
      print(
        `${LOG_TAG} ${this.mode}: ${this.poses} poses in ${(now - this.reportedAt).toFixed(1)} s, ${f.averageIntervalMs.toFixed(0)} ms apart (longest ${this.longestMs.toFixed(0)}), ` +
          `moving ${f.speed.toFixed(0)} cm/s, turning ${f.turnSpeed.toFixed(0)} deg/s, filter at ${f.cutoff.toFixed(1)} Hz, ` +
          `led ${f.leadCm.toFixed(1)} cm and ${f.leadDeg.toFixed(1)} deg, pose held ${f.heldMs.toFixed(0)} ms, head pose ${this.tuning.cameraPoseAgeMs.toFixed(0)} ms back`,
      )
    }
    this.reportedAt = now
    this.poses = 0
    this.longestMs = 0
  }
}
