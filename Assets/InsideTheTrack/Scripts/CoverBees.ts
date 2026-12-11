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
 * the pinch for as long as the pinch is held, trailing it a moment behind on a soft
 * spring, so the hand's tracking jitter never shows and it eases off and on. The
 * others leave their loops one after another and gather into one swarm: a ball of
 * bees a little beyond it as the wearer sees it, each on an orbit of its own tilted
 * its own way, so they fill the ball at every height. The ball follows the caught
 * bee on a slower spring, so the swarm moves as one, a beat behind the hand. When
 * the pinch opens they all go back to their loops.
 *
 * Given wings as well, the model is Bo's realistic bumblebee (RealBee.glb, nose along
 * +Z): it gets his see-through wings, which beat, with a fainter copy half a beat
 * behind for the blur.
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

// Bo's realistic bee (RealBee.glb): nose along +Z, back along +Y, this long in its own
// units, and his wings for it (as in FlowerBoyWorld.ts).
const REAL_LENGTH = 1.88
const WING_ROOT = new vec3(0.2, 0.5, 0.18) // on the bee's left (+X), in its own units
const WING_LENGTH = 1.15
const WING_ASPECT = 222 / 512
const WING_BEAT_HZ = 13
// His bee's textures come at 2048 px with no mipmaps, so at the 100 px or so a bee takes
// up its fur sparkles and its edges crawl. The skin swaps in 1024 px copies with mipmaps,
// and softens the fur's bumps, whose glints are the worst of it.
const FUR_BUMPS = 0.55

// A faint glow round each bee that can be caught: drawn just behind it, so the bee
// hides the middle and only a thin halo round its edge shows. Its colours (BeeGlow.png) are
// the band a Specs button lights up with under a hand, mint through blue to violet, so a
// bee reads as something to pinch, as the cover in its glass does. It breathes a little while
// the bee can be caught and brightens when aimed at; in the swarm it is gone, or twenty
// halos would pile up into one bright blob.
const GLOW_SIZE = 1.45 // times the bee's length
const GLOW_AIMED_SIZE = 1.85
const GLOW_IDLE = 0.16 // brightness, 0 to 1
const GLOW_BREATHE = 0.05
const GLOW_AIMED = 0.5
const GLOW_HELD = 0.3
const GLOW_SWARM = 0
const GLOW_BEHIND = 0.35 // times the bee's length behind its middle, away from the eye
const GLOW_RATE = 8 // 1/s: how fast it brightens and dims

// The bees' own light, as Bo lit this bee in his world (FlowerBoyLights): a warm sun from
// above and to one side, and a warm fill, so they sit in the cover's sunset and not under
// white studio light. The sun turns with the wearer's heading, so a bee is lit the same
// wherever it flies round them, and never from behind, which on the glasses goes see-through.
const SUN_COLOR = new vec3(1, 0.86, 0.7)
const SUN_INTENSITY = 1.1
const SUN_TILT = quat.fromEulerAngles(-55 * MathUtils.DegToRad, 25 * MathUtils.DegToRad, 0)
const SKY_COLOR = new vec3(1, 0.8, 0.65)
const SKY_INTENSITY = 0.75

/** Polish for Bo's bee: sharper textures that do not sparkle, and the glow round it. */
export interface BeeSkin {
  fur: Texture
  furNormal: Texture
  glow: Texture
}

// How big the bees are, as a part of the sizes below were first set at: their size out in
// the room, caught, and the swarm's spacing all follow it. The ball a pinch finds a bee
// by does not shrink with it, so smaller bees are no harder to catch.
const BEE_SCALE = 0.56 // 0.75 twice

// Pinching a bee. Its collider is a ball wider than its picture, so a ray or a
// fingertip that is a little off still finds it.
const PINCH_ROOM = 0.75 / BEE_SCALE // the ball's radius, as a part of the bee's size
const AIMED_SLOW = 0.9 // aimed at, it loses this much of its speed
const AIMED_GROW = 0.15 // and swells by this much
const CALM_RATE = 6 // 1/s: how fast it slows and speeds up again
// A ray shakes with the hand, and slips off a bee for a moment: it stays slowed this
// long after the aim has left it, so it is still there for the pinch.
const AIM_LINGER_S = 0.8
const CATCH_S = 0.3 // from its loop into the pinch
// The caught bee follows the pinch on a critically damped spring: about this far
// behind, it smooths the hand's jitter away and starts and stops without a snap.
const HOLD_SMOOTH_S = 0.12
const HELD_SIZE = 8 * BEE_SCALE // cm: small enough to sit between two fingers
const HELD_SHIVER = 0.25 // cm: it struggles a little
// As with the cover: a pinch or a hand lost for a moment is not a let-go.
const LOST_PINCH_S = 0.3
const LOST_HAND_S = 0.5

// The others following it.
const JOIN_STAGGER_S = 0.06 // between one bee turning to follow and the next, nearest first
const FOLLOW_S = 1.0 // from its loop to its place in the swarm
const LET_GO_S = 1.2 // and back to its loop
const RETURN_SMOOTH_S = 0.4 // s: how softly it eases back to its loop
// The swarm: a ball of bees whose middle is this far beyond the caught bee, away from
// the wearer, and runs this far behind it on its spring.
const SWARM_BEYOND = 20 // cm
const SWARM_LAG_S = 0.3
// Each follower circles the ball's middle on an orbit of its own, tilted its own way.
const ORBIT_MIN = 8 * BEE_SCALE // cm
const ORBIT_MAX = 24 * BEE_SCALE
const ORBIT_SPEED_MIN = 1.4 // rad/s
const ORBIT_SPEED_MAX = 2.8
const FOLLOW_SMOOTH_S = 0.25 // s: how softly a follower keeps to its orbit (each varies)
const SWARM_SIZE = 0.65 // a follower is this much of its size while in the swarm
const IN_FRONT_MAX = 3 // cm: no follower comes nearer the wearer than this in front of the caught bee
const APART = 9 * BEE_SCALE // cm: followers keep at least this far apart (about a swarmed bee's length)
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
  orbitU: vec3 // its orbit round the swarm's middle: two unit axes at right angles
  orbitV: vec3
  orbitR: number // cm
  orbitSpeed: number // rad/s
  followTime: number // s: how softly it keeps to its orbit
  wings: WingBeat[] // Bo's wings, when the bee is his model
  glow: Transform | null // its halo, given a skin
  glowPass: Pass | null
  glowLevel: number // 0 to 1: how bright the halo is now
  glowAim: number // 0 to 1: eases to 1 while it is aimed at
  joinWait: number // seconds until it turns to follow
  pull: number // 0 on its loop, 1 in the pinch or in the swarm
  inHand: number // 0 free, 1 caught
  chase: vec3 // its place while pulled, eased toward the pinch or the swarm
  chaseVel: vec3 // cm/s: how fast `chase` is moving, for the spring
}

interface WingBeat {
  t: Transform // the wing's root: it turns about the bee's length
  side: number // 1 on the bee's left, -1 on its right
  ghost: boolean // the fainter copy, half a beat behind
}

export class CoverBees {
  private readonly bees: Bee[] = []
  private wanted = false
  private clock = 0
  private held: Bee | null = null
  private holder: Interactor | null = null
  private holdDistance = 0 // for the mouse: how far along its ray the bee is kept
  private grip = vec3.zero() // the pinch, as tracked
  private heldPos = vec3.zero() // where the caught bee is: the pinch, smoothed
  private heldVel = vec3.zero()
  private swarmPos = vec3.zero() // the middle of the swarm
  private swarmVel = vec3.zero()
  private lostPinch = 0
  private lostHand = 0

  // The models and their lights are on a layer of their own, so the lights fall on
  // nothing else in the scene: the hands keep their look.
  private readonly modelLayer: LayerSet | null = null
  private readonly sun: Transform | null = null // their key light, turned with the wearer

  /**
   * `material` is used as given: pass a copy this object may change. With a `model`,
   * each bee is a copy of it, nose first the way it flies, and not its picture.
   */
  constructor(
    parent: SceneObject,
    material: Material,
    sprites: Texture,
    count: number,
    model: ObjectPrefab | null = null,
    wings: Texture | null = null,
    skin: BeeSkin | null = null,
  ) {
    const pass = material.mainPass
    pass.baseTex = sprites
    pass.blendMode = BlendMode.PremultipliedAlphaAuto
    pass.depthWrite = false
    if (model !== null) {
      this.modelLayer = LayerSet.makeUnique()
      this.sun = lightUp(parent, this.modelLayer)
    }
    // With wings, the model is Bo's bee: his see-through wings go on it, glowing a little.
    let wingMaterial: Material | null = null
    let wingMesh: RenderMesh | null = null
    if (model !== null && wings !== null) {
      wingMaterial = material.clone()
      const wp = wingMaterial.mainPass
      wp.baseTex = wings
      wp.twoSided = true
      wp.blendMode = BlendMode.Add
      wp.depthWrite = false
      wp.baseColor = new vec4(0.85, 0.85, 0.85, 1)
      wingMesh = wingQuad()
    }
    // Its skin: one copy of the model's material for every bee, with the sharper textures.
    let fur: Material | null = null
    const dressFur = (original: Material): Material => {
      if (fur === null && skin !== null) {
        fur = original.clone()
        const fp = fur.mainPass as any
        try {
          fp.baseColorTexture = skin.fur
          fp.normalTexture = skin.furNormal
          fp.normalTextureScale = FUR_BUMPS
        } catch (e) {
          print(`[CoverBees] could not dress the bee's fur: ${e}`)
        }
      }
      return fur ?? original
    }
    // The halo: a square facing the wearer, one material each, so each brightens on its own.
    let glowMaterial: Material | null = null
    let glowMesh: RenderMesh | null = null
    if (model !== null && skin !== null) {
      glowMaterial = material.clone()
      const gp = glowMaterial.mainPass
      gp.baseTex = skin.glow
      gp.twoSided = true
      gp.blendMode = BlendMode.Add
      gp.depthWrite = false
      glowMesh = cellQuad(0, 1)
    }

    for (let i = 0; i < count; i++) {
      const cell = i % PERCHES.length
      const object = global.scene.createSceneObject(`Bee${i}`)
      object.setParent(parent)
      let picture: Transform | null = null
      let beats: WingBeat[] = []
      if (model !== null && this.modelLayer !== null && wingMaterial !== null && wingMesh !== null) {
        beats = addRealBee(model, object, this.modelLayer, wingMaterial, wingMesh, dressFur)
      } else if (model !== null && this.modelLayer !== null) {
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
      let glow: Transform | null = null
      let glowPass: Pass | null = null
      if (glowMaterial !== null && glowMesh !== null) {
        const halo = global.scene.createSceneObject(`BeeGlow${i}`)
        halo.setParent(object)
        const visual = halo.createComponent("Component.RenderMeshVisual")
        visual.mesh = glowMesh
        const own = glowMaterial.clone()
        visual.mainMaterial = own
        glowPass = own.mainPass
        glowPass.baseColor = new vec4(0, 0, 0, 1)
        glow = halo.getTransform()
        halo.enabled = false
      }
      object.enabled = false
      const orbit = randomOrbit()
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
        size: (9 + 6 * Math.random()) * BEE_SCALE,
        wait: 0,
        presence: 0,
        time: 0,
        last: null,
        flipped: false,
        tilt: 0,
        aimedAt: 0,
        linger: 0,
        calm: 0,
        orbitU: orbit.u,
        orbitV: orbit.v,
        orbitR: ORBIT_MIN + (ORBIT_MAX - ORBIT_MIN) * Math.random(),
        orbitSpeed: ORBIT_SPEED_MIN + (ORBIT_SPEED_MAX - ORBIT_SPEED_MIN) * Math.random(),
        followTime: FOLLOW_SMOOTH_S * (0.8 + 0.5 * Math.random()),
        wings: beats,
        glow,
        glowPass,
        glowLevel: 0,
        glowAim: 0,
        joinWait: 0,
        pull: 0,
        inHand: 0,
        chase: vec3.zero(),
        chaseVel: vec3.zero(),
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
    if (this.sun !== null) {
      // With the wearer's heading only, not as they look up or down.
      const look = f.camRot.multiplyVec3(vec3.forward())
      this.sun.setWorldRotation(quat.angleAxis(Math.atan2(look.x, look.z), vec3.up()).multiply(SUN_TILT))
    }
    this.keepHold(dt)
    const held = this.held
    if (held !== null) {
      // The swarm's middle: beyond the caught bee as the wearer sees it, a beat behind.
      const away = this.heldPos.sub(f.eye).normalize()
      const middle = this.heldPos.add(away.uniformScale(SWARM_BEYOND))
      const eased = smoothDamp(this.swarmPos, middle, this.swarmVel, SWARM_LAG_S, dt)
      this.swarmPos = eased.pos
      this.swarmVel = eased.vel
    }
    const wingBeat = t * WING_BEAT_HZ * 2 * Math.PI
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
        bee.chaseVel = vec3.zero()
      } else if (held !== null && bee === held) {
        // Already smoothed: see keepHold. Its speed goes with it, for a soft let-go.
        bee.chase = this.heldPos
        bee.chaseVel = this.heldVel
      } else {
        const following = held !== null && pulled
        const target = following ? this.swarmPlace(bee, f, t) : loop
        const eased = smoothDamp(bee.chase, target, bee.chaseVel, following ? bee.followTime : RETURN_SMOOTH_S, dt)
        bee.chase = eased.pos
        bee.chaseVel = eased.vel
      }
      if (bee.pull > 0) {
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
      // In the swarm a follower is a little smaller, so the swarm reads as many bees, not a heap.
      const swarmed = bee === held ? 0 : smooth(bee.pull)
      const free = bee.size * (1 + AIMED_GROW * bee.calm) * (1 - (1 - SWARM_SIZE) * swarmed)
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
      // Bo's wings beat about the bee's length; the fainter copy runs half a beat behind.
      for (const wing of bee.wings) {
        const a = 0.35 + 0.6 * Math.sin(wingBeat + bee.phase + (wing.ghost ? Math.PI * 0.6 : 0))
        wing.t.setLocalRotation(quat.angleAxis(a * wing.side, vec3.forward()))
      }
      this.glowFor(bee, held, shown, size, e, t, dt, f)
    }
  }

  /**
   * The halo round a bee: breathing while it can be caught, bright and big while aimed
   * at, steady in the pinch, faint in the swarm, gone while it cannot be caught.
   */
  private glowFor(bee: Bee, held: Bee | null, at: vec3, size: number, e: number, t: number, dt: number, f: BeeFrame): void {
    if (bee.glow === null || bee.glowPass === null) {
      return
    }
    const catchable = this.wanted && bee.presence >= 1 && held === null
    const aimed = catchable && bee.aimedAt > 0 ? 1 : 0
    const ease = 1 - Math.exp(-GLOW_RATE * dt)
    bee.glowAim += (aimed - bee.glowAim) * ease
    let want = 0
    if (bee === held) {
      want = GLOW_HELD
    } else if (held !== null) {
      want = bee.pull > 0 ? GLOW_SWARM : 0
    } else if (catchable) {
      const idle = GLOW_IDLE + GLOW_BREATHE * Math.sin(2.2 * t + bee.phase)
      want = idle + (GLOW_AIMED - idle) * bee.glowAim
    }
    bee.glowLevel += (want - bee.glowLevel) * ease
    const level = bee.glowLevel * e
    const halo = bee.glow.getSceneObject()
    if (level < 0.01) {
      halo.enabled = false
      return
    }
    halo.enabled = true
    const away = at.sub(f.eye).normalize()
    const across = size * (GLOW_SIZE + (GLOW_AIMED_SIZE - GLOW_SIZE) * bee.glowAim)
    bee.glow.setWorldPosition(at.add(away.uniformScale(GLOW_BEHIND * size)))
    bee.glow.setWorldRotation(f.camRot)
    bee.glow.setWorldScale(new vec3(across, across, across))
    bee.glowPass.baseColor = new vec4(level, level, level, 1)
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
    this.heldPos = at
    this.heldVel = vec3.zero()
    this.swarmPos = at
    this.swarmVel = vec3.zero()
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
    const eased = smoothDamp(this.heldPos, this.grip, this.heldVel, HOLD_SMOOTH_S, dt)
    this.heldPos = eased.pos
    this.heldVel = eased.vel
  }

  /**
   * A follower's place: on its own orbit round the swarm's middle, tilted its own way,
   * its radius breathing a little, so the swarm is a ball of bees at every height. None
   * comes in front of the caught bee, between it and the wearer's eye, and they keep apart.
   */
  private swarmPlace(bee: Bee, f: BeeFrame, t: number): vec3 {
    const angle = bee.phase + bee.orbitSpeed * t
    const r = bee.orbitR * (1 + 0.15 * Math.sin(1.1 * t + bee.phase * 3))
    let place = this.swarmPos
      .add(bee.orbitU.uniformScale(Math.cos(angle) * r))
      .add(bee.orbitV.uniformScale(Math.sin(angle) * r))
    const away = this.heldPos.sub(f.eye).normalize()
    const ahead = place.sub(this.heldPos).dot(away)
    if (ahead < -IN_FRONT_MAX) {
      place = place.add(away.uniformScale(-IN_FRONT_MAX - ahead))
    }
    for (const other of this.bees) {
      if (other === bee || other === this.held || other.pull <= 0) {
        continue
      }
      const gap = place.sub(other.chase)
      const distance = gap.length
      if (distance > 0.01 && distance < APART) {
        place = place.add(gap.uniformScale((APART - distance) / distance))
      }
    }
    return place
  }
}

/**
 * Moves `from` toward `to` on a critically damped spring that settles in about
 * `time` seconds: it eases off and on, never overshoots on its own, and moves the
 * same whatever the frame rate. `velocity` is its speed from the last call.
 */
function smoothDamp(from: vec3, to: vec3, velocity: vec3, time: number, dt: number): {pos: vec3; vel: vec3} {
  const omega = 2 / Math.max(0.0001, time)
  const x = omega * dt
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const change = from.sub(to)
  const temp = velocity.add(change.uniformScale(omega)).uniformScale(dt)
  return {
    pos: to.add(change.add(temp).uniformScale(decay)),
    vel: velocity.sub(temp.uniformScale(omega)).uniformScale(decay),
  }
}

function smooth(x: number): number {
  return x * x * (3 - 2 * x)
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

/**
 * Puts Bo's realistic bee in `bee`: one unit long with its nose along +Z, and his
 * see-through wings on it, two a side (the second a fainter copy for the blur), all on
 * `layer`. Returns the wings, for update() to beat.
 */
function addRealBee(
  model: ObjectPrefab,
  bee: SceneObject,
  layer: LayerSet,
  wing: Material,
  quad: RenderMesh,
  dress: (original: Material) => Material,
): WingBeat[] {
  const k = 1 / REAL_LENGTH
  const body = model.instantiate(bee)
  // Bo's dressCoverBees (RealBees.ts) leaves a bee alone once a child's name starts with
  // "RealBee"; otherwise it would switch this one off and fit his own over it.
  body.name = "RealBee"
  body.getTransform().setLocalScale(new vec3(k, k, k))
  onLayer(body, layer)
  const skin = findVisual(body)
  if (skin !== null) {
    skin.mainMaterial = dress(skin.mainMaterial)
  }
  const beats: WingBeat[] = []
  for (const side of [1, -1]) {
    for (const ghost of [false, true]) {
      const pivot = global.scene.createSceneObject(side > 0 ? "WingL" : "WingR")
      pivot.setParent(bee)
      const pt = pivot.getTransform()
      pt.setLocalPosition(new vec3(WING_ROOT.x * side, WING_ROOT.y, WING_ROOT.z).uniformScale(k))
      const blade = global.scene.createSceneObject("Blade")
      blade.setParent(pivot)
      const visual = blade.createComponent("Component.RenderMeshVisual")
      visual.mesh = quad
      visual.mainMaterial = wing
      // Swept back from the root: the quad's +X (root to tip) out to its side and toward
      // the tail (-Z). A turn of a about +Y takes +X to (cos a, 0, -sin a).
      const a = 0.95
      const bt = blade.getTransform()
      bt.setLocalRotation(quat.angleAxis(side > 0 ? a : Math.PI - a, vec3.up()))
      bt.setLocalScale(new vec3(WING_LENGTH * k, 1, WING_LENGTH * k))
      onLayer(pivot, layer)
      beats.push({t: pt, side, ghost})
    }
  }
  return beats
}

/** A wing: a quad from its root at the origin out along +X, flat in the XZ plane. */
function wingQuad(): RenderMesh {
  const w = WING_ASPECT * 0.5
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16
  builder.appendVerticesInterleaved([0, 0, -w, 0, 0, 1, 0, -w, 1, 0, 1, 0, w, 1, 1, 0, 0, w, 0, 1])
  builder.appendIndices([0, 1, 2, 0, 2, 3])
  builder.updateMesh()
  return builder.getMesh()
}

/** Two unit axes at right angles across a circle tilted a random way: an orbit's plane. */
function randomOrbit(): {u: vec3; v: vec3} {
  const z = 2 * Math.random() - 1
  const a = Math.random() * Math.PI * 2
  const s = Math.sqrt(1 - z * z)
  const axis = new vec3(s * Math.cos(a), z, s * Math.sin(a))
  const u = axis.cross(Math.abs(axis.y) < 0.9 ? vec3.up() : vec3.right()).normalize()
  return {u, v: axis.cross(u)}
}

function findVisual(object: SceneObject): RenderMeshVisual | null {
  const own = object.getComponent("Component.RenderMeshVisual")
  if (own) {
    return own
  }
  for (let i = 0; i < object.getChildrenCount(); i++) {
    const found = findVisual(object.getChild(i))
    if (found !== null) {
      return found
    }
  }
  return null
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
function lightUp(parent: SceneObject, layer: LayerSet): Transform {
  const sun = global.scene.createSceneObject("BeeSun")
  sun.setParent(parent)
  sun.getTransform().setWorldRotation(SUN_TILT)
  const direct = sun.createComponent("Component.LightSource")
  direct.lightType = LightType.Directional
  direct.color = SUN_COLOR
  direct.intensity = SUN_INTENSITY
  direct.renderLayer = layer
  const sky = global.scene.createSceneObject("BeeSky")
  sky.setParent(parent)
  const ambient = sky.createComponent("Component.LightSource")
  ambient.lightType = LightType.Ambient
  ambient.color = SKY_COLOR
  ambient.intensity = SKY_INTENSITY
  ambient.renderLayer = layer
  return sun.getTransform()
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
