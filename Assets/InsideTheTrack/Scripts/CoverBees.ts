/**
 * The bees of the Flower Boy cover, let out into the room.
 *
 * Each bee is a cut-out from the cover's painting, on a small square that keeps
 * facing the wearer. It flies out of the picture from where it is painted, then
 * circles the wearer on a loop of its own: wandering nearer and further, rising and
 * dipping, nose into its flight. Called back, it flies into the picture again.
 *
 * A hand that closes in the room catches the nearest bee. It keeps to the hand for as
 * long as the hand stays closed, and the others leave their loops one after another
 * and gather beyond it, trailing after it as it is moved. When the hand opens they
 * all go back to their loops.
 */

/**
 * Where each bee of the sprite strip sits in the cover, from the left and from the
 * bottom, 0 to 1. The strip holds them in this order, side by side, each in a
 * square, all facing left as painted.
 */
const PERCHES: [number, number][] = [
  [0.15, 0.51],
  [0.71, 0.91],
  [0.95, 0.65],
  [0.12, 0.95],
  [0.39, 0.59],
  [0.75, 0.47],
]

const OUT_S = 1.6 // from the picture to its loop
const BACK_S = 0.8
const STAGGER_S = 0.07 // between one bee leaving the picture and the next
// A bee turns round only once it is clearly flying the other way, not at each wobble.
const TURN_SPEED = 4 // cm/s across the view
const MAX_TILT = 0.5 // rad, nose up or down
const WING_BEAT = 80 // rad/s: the squash that stands in for wings
const Z_AXIS = new vec3(0, 0, 1)

// Catching a bee. Most of the loops pass further out than a hand reaches, so the hand
// need not touch one: the nearest bee within CATCH_CM of it comes to it.
const CATCH_CM = 70
const CATCH_S = 0.3 // from its loop into the hand
const HOLD_RATE = 14 // 1/s: how closely the caught bee keeps to the hand
const HELD_SIZE = 8 // cm: small enough to sit in a hand
const HELD_SHIVER = 0.25 // cm: it struggles a little

// The others following it.
const JOIN_STAGGER_S = 0.06 // between one bee turning to follow and the next, nearest first
const FOLLOW_S = 1.0 // from its loop to its place in the swarm
const LET_GO_S = 1.2 // and back to its loop
const RETURN_RATE = 3 // 1/s
const SWARM_DEEP = 80 // cm: the furthest a follower keeps beyond the caught bee
const SWARM_TURN = 3 // times its turn on the loop: how fast it circles in the swarm
// No bee crosses the wearer's head on its way to the swarm or back.
const HEAD_CLEAR = 35 // cm

/** Where things are this frame, in world space. The axes are unit length. */
export interface BeeFrame {
  /** The middle of the room: where the wearer stood when it opened. */
  centre: vec3
  /** The cover in depth: its middle, its axes and its size in cm. */
  coverPos: vec3
  coverRight: vec3
  coverUp: vec3
  coverWidth: number
  coverHeight: number
  /** The wearer's eye. */
  eye: vec3
  camRot: quat
  camRight: vec3
  camUp: vec3
  /** Where a closed hand holds, to catch a bee and carry it; null when no hand holds. */
  grip: vec3 | null
}

interface Bee {
  object: SceneObject
  transform: Transform
  perchU: number
  perchV: number
  radius: number
  radiusSwing: number
  radiusRate: number
  height: number
  heightSwing: number
  heightRate: number
  turn: number // rad/s round the wearer; the sign is the way round
  phase: number
  size: number
  wait: number // seconds until it leaves the picture
  presence: number // 0 in the picture, 1 on its loop
  last: vec3 | null
  flipped: boolean // painted facing left; flipped, it faces right
  tilt: number
  swarmDepth: number // cm it keeps beyond the caught bee, away from the wearer
  swarmSpread: number // cm to the side of the line from the wearer to the caught bee
  chaseRate: number // 1/s: how eagerly it follows
  joinWait: number // seconds until it turns to follow
  pull: number // 0 on its loop, 1 in the hand or in the swarm
  inHand: number // 0 free, 1 caught
  chase: vec3 // its place while pulled, eased toward the hand or the swarm
}

export class CoverBees {
  private readonly bees: Bee[] = []
  private wanted = false
  private clock = 0
  private held: Bee | null = null
  private hadGrip = false

  /** `material` is used as given: pass a copy this object may change. */
  constructor(parent: SceneObject, material: Material, sprites: Texture, count: number) {
    const pass = material.mainPass
    pass.baseTex = sprites
    pass.blendMode = BlendMode.PremultipliedAlphaAuto
    pass.depthWrite = false

    for (let i = 0; i < count; i++) {
      const cell = i % PERCHES.length
      const object = global.scene.createSceneObject(`Bee${i}`)
      object.setParent(parent)
      const visual = object.createComponent("Component.RenderMeshVisual")
      visual.mesh = cellQuad(cell, PERCHES.length)
      visual.mainMaterial = material
      object.enabled = false
      this.bees.push({
        object,
        transform: object.getTransform(),
        perchU: PERCHES[cell][0],
        perchV: PERCHES[cell][1],
        radius: 55 + 65 * Math.random(),
        radiusSwing: 8 + 14 * Math.random(),
        radiusRate: 0.23 + 0.27 * Math.random(),
        height: -30 + 58 * Math.random(),
        heightSwing: 6 + 10 * Math.random(),
        heightRate: 0.6 + 0.6 * Math.random(),
        turn: (0.35 + 0.4 * Math.random()) * (i % 2 === 0 ? 1 : -1),
        phase: Math.random() * Math.PI * 2,
        size: 9 + 6 * Math.random(),
        wait: 0,
        presence: 0,
        last: null,
        flipped: false,
        tilt: 0,
        swarmDepth: 15 + (SWARM_DEEP - 15) * Math.random(),
        swarmSpread: 6 + 14 * Math.random(),
        chaseRate: 1.6 + 2 * Math.random(),
        joinWait: 0,
        pull: 0,
        inHand: 0,
        chase: vec3.zero(),
      })
    }
  }

  /** Whether the bees should be out in the room. They take a moment to get there, and back. */
  get out(): boolean {
    return this.wanted
  }

  set out(value: boolean) {
    if (value && !this.wanted) {
      this.bees.forEach((bee, i) => (bee.wait = i * STAGGER_S))
    }
    this.wanted = value
  }

  /** Whether a hand has a bee. */
  get caught(): boolean {
    return this.held !== null
  }

  /** Puts every bee back in the picture at once. */
  hide(): void {
    this.wanted = false
    this.held = null
    for (const bee of this.bees) {
      bee.presence = 0
      bee.pull = 0
      bee.inHand = 0
      bee.last = null
      bee.object.enabled = false
    }
  }

  update(dt: number, f: BeeFrame): void {
    this.clock += dt
    const t = this.clock
    this.updateHold(f)
    const held = this.held
    for (const bee of this.bees) {
      if (this.wanted) {
        bee.wait -= dt
        if (bee.wait <= 0) {
          bee.presence = Math.min(1, bee.presence + dt / OUT_S)
        }
      } else {
        bee.presence = Math.max(0, bee.presence - dt / BACK_S)
      }
      if (bee.presence <= 0) {
        bee.object.enabled = false
        bee.pull = 0
        bee.inHand = 0
        bee.last = null
        continue
      }
      const e = smooth(bee.presence)

      // Its place on its loop round the wearer.
      const angle = bee.phase + bee.turn * t + 0.5 * Math.sin(0.4 * t + bee.phase * 2)
      const r = bee.radius + bee.radiusSwing * Math.sin(bee.radiusRate * t + bee.phase)
      const loop = new vec3(
        f.centre.x + Math.cos(angle) * r,
        f.centre.y + bee.height + bee.heightSwing * Math.sin(bee.heightRate * t + bee.phase * 3),
        f.centre.z + Math.sin(angle) * r,
      )

      // Caught, it keeps to the hand; with one caught, the others gather beyond it.
      if (held !== null) {
        bee.joinWait -= dt
      }
      const pulled = held !== null && (bee === held || bee.joinWait <= 0)
      bee.pull = pulled
        ? Math.min(1, bee.pull + dt / (bee === held ? CATCH_S : FOLLOW_S))
        : Math.max(0, bee.pull - dt / LET_GO_S)
      bee.inHand = bee === held ? Math.min(1, bee.inHand + dt / CATCH_S) : Math.max(0, bee.inHand - dt / LET_GO_S)
      let flight = loop
      if (bee.pull <= 0) {
        bee.chase = loop
      } else {
        let target = loop
        let rate = RETURN_RATE
        if (held !== null && bee === held && f.grip !== null) {
          target = f.grip
          rate = HOLD_RATE
        } else if (held !== null && pulled) {
          target = swarmPlace(bee, held.chase, f, t)
          rate = bee.chaseRate
        }
        bee.chase = vec3.lerp(bee.chase, target, 1 - Math.exp(-rate * dt))
        flight = vec3.lerp(loop, bee.chase, smooth(bee.pull))
        if (bee !== held) {
          flight = clearOfHead(flight, f)
        }
      }

      // Its place in the picture, wherever the picture is and however big.
      const across = (bee.perchU - 0.5) * f.coverWidth
      const up = (bee.perchV - 0.5) * f.coverHeight
      const perch = f.coverPos.add(f.coverRight.uniformScale(across)).add(f.coverUp.uniformScale(up))

      const pos = vec3.lerp(perch, flight, e)

      if (bee.last !== null && dt > 0) {
        const move = pos.sub(bee.last)
        const sideways = move.dot(f.camRight) / dt
        const climb = move.dot(f.camUp) / dt
        if (sideways > TURN_SPEED) {
          bee.flipped = true
        } else if (sideways < -TURN_SPEED) {
          bee.flipped = false
        }
        const tilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, Math.atan2(climb, Math.abs(sideways) + 10)))
        bee.tilt += (tilt - bee.tilt) * (1 - Math.exp(-6 * dt))
      }
      bee.last = pos

      // In the hand it is smaller, and shivers; the shiver is kept out of `last`, so it
      // does not read as flying to and fro.
      const caught = smooth(bee.inHand)
      const shiver = HELD_SHIVER * caught
      const shown = pos
        .add(f.camRight.uniformScale(Math.sin(t * 37 + bee.phase) * shiver))
        .add(f.camUp.uniformScale(Math.cos(t * 43 + bee.phase) * shiver))
      const size = (bee.size + (HELD_SIZE - bee.size) * caught) * (0.2 + 0.8 * e)
      const beat = 1 + 0.07 * Math.sin(t * WING_BEAT + bee.phase)
      // Seen by the wearer, a positive turn about the axis toward them lifts the right
      // end of the square: the nose of a bee that faces right.
      const roll = quat.angleAxis(bee.flipped ? bee.tilt : -bee.tilt, Z_AXIS)
      bee.object.enabled = true
      bee.transform.setWorldPosition(shown)
      bee.transform.setWorldRotation(f.camRot.multiply(roll))
      bee.transform.setWorldScale(new vec3(bee.flipped ? -size : size, size * beat, size))
    }
  }

  /**
   * A hand that closes takes the nearest bee within reach, and the others are told
   * when to turn after it, nearest first. When the hand lets go, the bee is free.
   */
  private updateHold(f: BeeFrame): void {
    const grip = this.wanted ? f.grip : null
    if (grip === null) {
      this.held = null
    } else if (!this.hadGrip) {
      const near = this.bees
        .filter((bee) => bee.presence >= 1 && bee.last !== null)
        .map((bee) => ({bee, distance: bee.last.distance(grip)}))
        .sort((a, b) => a.distance - b.distance)
      if (near.length > 0 && near[0].distance <= CATCH_CM) {
        this.held = near[0].bee
        near.forEach((one, rank) => (one.bee.joinWait = rank * JOIN_STAGGER_S))
      }
    }
    this.hadGrip = grip !== null
  }
}

function smooth(x: number): number {
  return x * x * (3 - 2 * x)
}

/**
 * A follower's place: beyond the caught bee as the wearer sees it, circling the line
 * from the eye to that bee, wider the further out it keeps. So the swarm stays in
 * view round the hand, and no bee comes between the hand and the eye.
 */
function swarmPlace(bee: Bee, caught: vec3, f: BeeFrame, t: number): vec3 {
  const away = caught.sub(f.eye).normalize()
  const angle = bee.phase + bee.turn * SWARM_TURN * t
  const spread = bee.swarmSpread * (0.5 + bee.swarmDepth / SWARM_DEEP)
  return caught
    .add(away.uniformScale(bee.swarmDepth))
    .add(f.camRight.uniformScale(Math.cos(angle) * spread))
    .add(f.camUp.uniformScale(Math.sin(angle) * spread * 0.7))
}

/** `place`, moved level and straight away from the wearer's head if it is within HEAD_CLEAR of it. */
function clearOfHead(place: vec3, f: BeeFrame): vec3 {
  const out = new vec3(place.x - f.eye.x, 0, place.z - f.eye.z)
  const distance = out.length
  if (distance >= HEAD_CLEAR) {
    return place
  }
  // Straight above or below the head there is no way out to take: the wearer's right will do.
  const way = distance > 0.01 ? out.uniformScale(1 / distance) : new vec3(f.camRight.x, 0, f.camRight.z).normalize()
  return place.add(way.uniformScale(HEAD_CLEAR - distance))
}

/** A 1 x 1 square facing +Z that shows one square of a strip of `cells`. */
function cellQuad(cell: number, cells: number): RenderMesh {
  const u0 = cell / cells
  const u1 = (cell + 1) / cells
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16
  builder.appendVerticesInterleaved([
    -0.5, -0.5, 0, u0, 0,
    0.5, -0.5, 0, u1, 0,
    0.5, 0.5, 0, u1, 1,
    -0.5, 0.5, 0, u0, 1,
  ])
  builder.appendIndices([0, 1, 2, 0, 2, 3])
  builder.updateMesh()
  return builder.getMesh()
}
