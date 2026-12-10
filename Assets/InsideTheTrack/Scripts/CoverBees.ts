/**
 * The bees of the Flower Boy cover, let out into the room.
 *
 * Each bee is a cut-out from the cover's painting, on a small square that keeps
 * facing the wearer. It flies out of the picture from where it is painted, then
 * circles the wearer on a loop of its own: wandering nearer and further, rising and
 * dipping, nose into its flight. Called back, it flies into the picture again.
 *
 * Given a model, each bee is a copy of that instead: a bee in the round, its nose
 * the way it flies, its wings on the model's own clip. A model needs light, and the
 * scene has none, so the bees bring two lights that light nothing else.
 *
 * Out in the room each bee is an Interaction Kit Interactable. Aimed at, it slows
 * almost to a stop and swells a little, so it can be pinched. Pinched, it keeps to
 * the pinch for as long as the pinch is held, and the others leave their loops one
 * after another and gather beyond it, trailing after it as it is moved. When the
 * pinch opens they all go back to their loops.
 */
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import type {Interactor} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import type {InteractorEvent} from "InteractionKit.lspkg/Core/Interactor/InteractorEvent"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {handFor, pinchPoint} from "./PinchPoint"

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

// The bee as a model instead of a picture. It is drawn with its nose along -X, 6.26
// of its own units long with its wings, its body about MODEL_BODY.
const MODEL_LENGTH = 6.26
const MODEL_BODY = new vec3(0.4, 3.1, 0.5)
const NOSE_FORWARD = quat.angleAxis(Math.PI / 2, vec3.up()) // turns -X to +Z
const MODEL_TURN = 8 // 1/s: how fast it turns its nose the way it flies
const MODEL_SPEED = 3 // cm/s: slower than this, it keeps the way it faces
const WING_SPEED = 3 // times the four beats a second of its clip

// Pinching a bee. Its collider is a ball wider than its picture, so a ray or a
// fingertip that is a little off still finds it.
const PINCH_ROOM = 0.75 // the ball's radius, as a part of the bee's size
const AIMED_SLOW = 0.9 // aimed at, it loses this much of its speed
const AIMED_GROW = 0.15 // and swells by this much
const CALM_RATE = 6 // 1/s: how fast it slows and speeds up again
// A ray shakes with the hand, and slips off a bee for a moment: it stays slowed this
// long after the aim has left it, so it is still there for the pinch.
const AIM_LINGER_S = 0.8
const CATCH_S = 0.3 // from its loop into the pinch
const HOLD_RATE = 14 // 1/s: how closely the caught bee keeps to the pinch
const HELD_SIZE = 8 // cm: small enough to sit between two fingers
const HELD_SHIVER = 0.25 // cm: it struggles a little
// As with the cover: a pinch or a hand lost for a moment is not a let-go.
const LOST_PINCH_S = 0.3
const LOST_HAND_S = 0.5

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
}

interface Bee {
  object: SceneObject
  transform: Transform
  sprite: Transform | null // its picture: turned and flipped inside the bee, so the collider never is. Null for a model.
  heading: vec3 // a model's nose points this way
  collider: ColliderComponent
  interactable: Interactable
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
  time: number // its own clock along its loop: it runs slow while the bee is aimed at
  last: vec3 | null
  flipped: boolean // painted facing left; flipped, it faces right
  tilt: number
  aimedAt: number // how many interactors are aimed at it
  linger: number // seconds it stays slowed once nothing is aimed at it
  calm: number // 0 flying, 1 slowed for a pinch
  swarmDepth: number // cm it keeps beyond the caught bee, away from the wearer
  swarmSpread: number // cm to the side of the line from the wearer to the caught bee
  chaseRate: number // 1/s: how eagerly it follows
  joinWait: number // seconds until it turns to follow
  pull: number // 0 on its loop, 1 in the pinch or in the swarm
  inHand: number // 0 free, 1 caught
  chase: vec3 // its place while pulled, eased toward the pinch or the swarm
}

export class CoverBees {
  private readonly bees: Bee[] = []
  private wanted = false
  private clock = 0
  private held: Bee | null = null
  private holder: Interactor | null = null
  private holdDistance = 0 // for the mouse: how far along its ray the bee is kept
  private grip = vec3.zero()
  private lostPinch = 0
  private lostHand = 0

  // The models and their lights are on a layer of their own, so the lights fall on
  // nothing else in the scene: the hands keep their look.
  private readonly modelLayer: LayerSet | null = null

  /**
   * `material` is used as given: pass a copy this object may change. With a `model`,
   * each bee is a copy of it, nose first the way it flies, and not its picture.
   */
  constructor(parent: SceneObject, material: Material, sprites: Texture, count: number, model: ObjectPrefab | null = null) {
    const pass = material.mainPass
    pass.baseTex = sprites
    pass.blendMode = BlendMode.PremultipliedAlphaAuto
    pass.depthWrite = false
    if (model !== null) {
      this.modelLayer = LayerSet.makeUnique()
      lightUp(parent, this.modelLayer)
    }

    for (let i = 0; i < count; i++) {
      const cell = i % PERCHES.length
      const object = global.scene.createSceneObject(`Bee${i}`)
      object.setParent(parent)
      let picture: Transform | null = null
      if (model !== null && this.modelLayer !== null) {
        addModel(model, object, this.modelLayer)
      } else {
        const sprite = global.scene.createSceneObject(`BeeSprite${i}`)
        sprite.setParent(object)
        const visual = sprite.createComponent("Component.RenderMeshVisual")
        visual.mesh = cellQuad(cell, PERCHES.length)
        visual.mainMaterial = material
        picture = sprite.getTransform()
      }
      // Collider first, then the Interactable, so IK registers the collider with it.
      const collider = object.createComponent("Physics.ColliderComponent")
      const ball = Shape.createSphereShape()
      ball.radius = PINCH_ROOM
      collider.shape = ball
      collider.fitVisual = false
      collider.enabled = false
      const interactable = object.createComponent(Interactable.getTypeName())
      interactable.targetingMode = 3 // Direct + Indirect
      interactable.allowMultipleInteractors = false
      object.enabled = false
      this.bees.push({
        object,
        transform: object.getTransform(),
        sprite: picture,
        heading: vec3.right(),
        collider,
        interactable,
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
        time: 0,
        last: null,
        flipped: false,
        tilt: 0,
        aimedAt: 0,
        linger: 0,
        calm: 0,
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

  /**
   * Starts listening for aims and pinches, and has the camera draw the models' layer.
   * Call from OnStartEvent on: IK and its camera are not ready before.
   */
  listen(): void {
    if (this.modelLayer !== null) {
      const camera = WorldCameraFinderProvider.getInstance().getComponent()
      camera.renderLayer = camera.renderLayer.union(this.modelLayer)
    }
    for (const bee of this.bees) {
      const control = bee.interactable
      control.onHoverEnter.add(() => bee.aimedAt++)
      control.onHoverExit.add(() => (bee.aimedAt = Math.max(0, bee.aimedAt - 1)))
      control.onTriggerStart.add((e) => this.pinched(bee, e))
      control.onTriggerEnd.add((e) => this.letGo(e))
      control.onTriggerEndOutside.add((e) => this.letGo(e))
      control.onTriggerCanceled.add((e) => this.letGo(e))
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

  /** Whether a bee is held in a pinch. */
  get caught(): boolean {
    return this.held !== null
  }

  /** Puts every bee back in the picture at once. */
  hide(): void {
    this.wanted = false
    this.free()
    for (const bee of this.bees) {
      bee.presence = 0
      bee.pull = 0
      bee.inHand = 0
      bee.calm = 0
      bee.aimedAt = 0
      bee.last = null
      bee.collider.enabled = false
      bee.object.enabled = false
    }
  }

  update(dt: number, f: BeeFrame): void {
    this.clock += dt
    const t = this.clock
    this.keepHold(dt)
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
      // It can be aimed at and pinched only once it is out on its loop.
      bee.collider.enabled = this.wanted && bee.presence >= 1
      if (bee.presence <= 0) {
        bee.object.enabled = false
        bee.pull = 0
        bee.inHand = 0
        bee.calm = 0
        bee.aimedAt = 0
        bee.last = null
        continue
      }
      const e = smooth(bee.presence)

      // Aimed at or caught, it all but stops on its loop: there it is when it is let go.
      bee.linger = bee.aimedAt > 0 ? AIM_LINGER_S : bee.linger - dt
      const calm = bee.linger > 0 || bee === held ? 1 : 0
      bee.calm += (calm - bee.calm) * (1 - Math.exp(-CALM_RATE * dt))
      bee.time += dt * (1 - AIMED_SLOW * bee.calm)
      const at = bee.time

      // Its place on its loop round the wearer.
      const angle = bee.phase + bee.turn * at + 0.5 * Math.sin(0.4 * at + bee.phase * 2)
      const r = bee.radius + bee.radiusSwing * Math.sin(bee.radiusRate * at + bee.phase)
      const loop = new vec3(
        f.centre.x + Math.cos(angle) * r,
        f.centre.y + bee.height + bee.heightSwing * Math.sin(bee.heightRate * at + bee.phase * 3),
        f.centre.z + Math.sin(angle) * r,
      )

      // Caught, it keeps to the pinch; with one caught, the others gather beyond it.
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
        if (held !== null && bee === held) {
          target = this.grip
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
        if (move.length > MODEL_SPEED * dt) {
          // Less of its climb than of its way, so it never stands on its tail.
          const way = new vec3(move.x, move.y * 0.6, move.z).normalize()
          const turned = vec3.lerp(bee.heading, way, 1 - Math.exp(-MODEL_TURN * dt))
          if (turned.length > 0.01) {
            bee.heading = turned.normalize()
          }
        }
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

      // In the pinch it is smaller, and shivers; the shiver is kept out of `last`, so
      // it does not read as flying to and fro. Aimed at, it swells.
      const caught = smooth(bee.inHand)
      const shiver = HELD_SHIVER * caught
      const shown = pos
        .add(f.camRight.uniformScale(Math.sin(t * 37 + bee.phase) * shiver))
        .add(f.camUp.uniformScale(Math.cos(t * 43 + bee.phase) * shiver))
      const free = bee.size * (1 + AIMED_GROW * bee.calm)
      const size = (free + (HELD_SIZE - free) * caught) * (0.2 + 0.8 * e)
      const beat = 1 + 0.07 * Math.sin(t * WING_BEAT + bee.phase)
      // Seen by the wearer, a positive turn about the axis toward them lifts the right
      // end of the square: the nose of a bee that faces right.
      const roll = quat.angleAxis(bee.flipped ? bee.tilt : -bee.tilt, Z_AXIS)
      bee.object.enabled = true
      bee.transform.setWorldPosition(shown)
      bee.transform.setWorldScale(new vec3(size, size, size))
      if (bee.sprite === null) {
        bee.transform.setWorldRotation(quat.lookAt(bee.heading, vec3.up()))
      } else {
        bee.transform.setWorldRotation(f.camRot)
        bee.sprite.setLocalRotation(roll)
        bee.sprite.setLocalScale(new vec3(bee.flipped ? -1 : 1, beat, 1))
      }
    }
  }

  /** A pinch on a bee that is out catches it, and tells the others when to turn after it, nearest first. */
  private pinched(bee: Bee, e: InteractorEvent): void {
    const at = bee.last
    if (this.held !== null || !this.wanted || bee.presence < 1 || at === null) {
      return
    }
    this.held = bee
    this.holder = e.interactor
    const from = e.interactor.startPoint
    this.holdDistance = from ? from.distance(at) : 0
    this.grip = at
    this.lostPinch = 0
    this.lostHand = 0
    this.bees
      .filter((other) => other !== bee && other.last !== null)
      .map((other) => ({other, distance: other.last.distance(at)}))
      .sort((a, b) => a.distance - b.distance)
      .forEach((one, rank) => (one.other.joinWait = (rank + 1) * JOIN_STAGGER_S))
  }

  private letGo(e: InteractorEvent): void {
    if (e.interactor === this.holder) {
      this.free()
    }
  }

  private free(): void {
    this.held = null
    this.holder = null
  }

  /** Keeps the caught bee's place at the pinch, and frees it if the pinch is gone without a word. */
  private keepHold(dt: number): void {
    const holder = this.holder
    if (holder === null) {
      return
    }
    if (!this.wanted) {
      this.free()
      return
    }
    this.lostPinch = holder.isTriggering ? 0 : this.lostPinch + dt
    const hand = handFor(holder)
    this.lostHand = hand !== null && !hand.isTracked() ? this.lostHand + dt : 0
    if (this.lostPinch > LOST_PINCH_S || this.lostHand > LOST_HAND_S) {
      this.free()
      return
    }
    this.grip = pinchPoint(holder, this.holdDistance) ?? this.grip // hold still on missing data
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

/**
 * Puts a copy of `model` in `bee`: one unit long, its body at the middle, its nose
 * along the bee's +Z, all of it on `layer`.
 */
function addModel(model: ObjectPrefab, bee: SceneObject, layer: LayerSet): void {
  const body = model.instantiate(bee)
  onLayer(body, layer)
  const k = 1 / MODEL_LENGTH
  const t = body.getTransform()
  t.setLocalRotation(NOSE_FORWARD)
  t.setLocalScale(new vec3(k, k, k))
  t.setLocalPosition(NOSE_FORWARD.multiplyVec3(MODEL_BODY).uniformScale(-k))
  const wings = findPlayer(body)
  if (wings !== null) {
    for (const clip of wings.clips) {
      clip.playbackSpeed = WING_SPEED * (0.8 + 0.4 * Math.random()) // no two bees beat in time
    }
  }
}

function onLayer(object: SceneObject, layer: LayerSet): void {
  object.layer = layer
  for (let i = 0; i < object.getChildrenCount(); i++) {
    onLayer(object.getChild(i), layer)
  }
}

function findPlayer(object: SceneObject): AnimationPlayer | null {
  const own = object.getComponent("Component.AnimationPlayer")
  if (own) {
    return own
  }
  for (let i = 0; i < object.getChildrenCount(); i++) {
    const found = findPlayer(object.getChild(i))
    if (found !== null) {
      return found
    }
  }
  return null
}

/** A model is shaded by the lights of the scene. This scene has none, so the bees bring their own, for `layer` alone. */
function lightUp(parent: SceneObject, layer: LayerSet): void {
  const sun = global.scene.createSceneObject("BeeSun")
  sun.setParent(parent)
  sun.getTransform().setWorldRotation(quat.fromEulerAngles(-0.7, 0.44, 0))
  const direct = sun.createComponent("Component.LightSource")
  direct.lightType = LightType.Directional
  direct.intensity = 1.6
  direct.renderLayer = layer
  const sky = global.scene.createSceneObject("BeeSky")
  sky.setParent(parent)
  const ambient = sky.createComponent("Component.LightSource")
  ambient.lightType = LightType.Ambient
  ambient.intensity = 0.9
  ambient.renderLayer = layer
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
