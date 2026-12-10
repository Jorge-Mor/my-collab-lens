/**
 * The bees of the Flower Boy cover, let out into the room.
 *
 * Each bee is a cut-out from the cover's painting, on a small square that keeps
 * facing the wearer. It flies out of the picture from where it is painted, then
 * circles the wearer on a loop of its own: wandering nearer and further, rising and
 * dipping, nose into its flight. Called back, it flies into the picture again.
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
  camRot: quat
  camRight: vec3
  camUp: vec3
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
}

export class CoverBees {
  private readonly bees: Bee[] = []
  private wanted = false
  private clock = 0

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

  /** Puts every bee back in the picture at once. */
  hide(): void {
    this.wanted = false
    for (const bee of this.bees) {
      bee.presence = 0
      bee.last = null
      bee.object.enabled = false
    }
  }

  update(dt: number, f: BeeFrame): void {
    this.clock += dt
    const t = this.clock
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
        bee.last = null
        continue
      }
      const e = bee.presence * bee.presence * (3 - 2 * bee.presence)

      // Its place on its loop round the wearer.
      const angle = bee.phase + bee.turn * t + 0.5 * Math.sin(0.4 * t + bee.phase * 2)
      const r = bee.radius + bee.radiusSwing * Math.sin(bee.radiusRate * t + bee.phase)
      const loopX = f.centre.x + Math.cos(angle) * r
      const loopY = f.centre.y + bee.height + bee.heightSwing * Math.sin(bee.heightRate * t + bee.phase * 3)
      const loopZ = f.centre.z + Math.sin(angle) * r

      // Its place in the picture, wherever the picture is and however big.
      const across = (bee.perchU - 0.5) * f.coverWidth
      const up = (bee.perchV - 0.5) * f.coverHeight
      const perchX = f.coverPos.x + f.coverRight.x * across + f.coverUp.x * up
      const perchY = f.coverPos.y + f.coverRight.y * across + f.coverUp.y * up
      const perchZ = f.coverPos.z + f.coverRight.z * across + f.coverUp.z * up

      const pos = new vec3(perchX + (loopX - perchX) * e, perchY + (loopY - perchY) * e, perchZ + (loopZ - perchZ) * e)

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

      const size = bee.size * (0.2 + 0.8 * e)
      const beat = 1 + 0.07 * Math.sin(t * WING_BEAT + bee.phase)
      // Seen by the wearer, a positive turn about the axis toward them lifts the right
      // end of the square: the nose of a bee that faces right.
      const roll = quat.angleAxis(bee.flipped ? bee.tilt : -bee.tilt, Z_AXIS)
      bee.object.enabled = true
      bee.transform.setWorldPosition(pos)
      bee.transform.setWorldRotation(f.camRot.multiply(roll))
      bee.transform.setWorldScale(new vec3(bee.flipped ? -size : size, size * beat, size))
    }
  }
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
