/**
 * RealBees: the realistic 3D bumblebee of Tyler's world (Models/RealBee.glb), with see-through
 * wings that beat, for Fynn's Flower Boy field (FlowerBoySpatialReveal).
 *
 * BeeKit builds the bee once and hands out copies: one unit long, nose along +Z, back along +Y,
 * its wings beating with a fainter copy half a beat behind for the blur. The model needs light
 * and the scene has none, so the bees are drawn on a layer of their own with two lights that
 * light nothing else (as Jorge's CoverBees do).
 *
 * PaintedBees puts one of those bees where each bee of the cover is painted (Fynn's `bee_*`
 * cut-outs, flat and low-res up close): his cut-out is no longer drawn, and the 3D bee hovers
 * round the spot it was painted at, growing in when his cut-out would have come in. Nothing in
 * his script is changed: his layers are only read, and their cut-outs switched off.
 */

const LOG_TAG = "[RealBees]"

// The bee model (RealBee.glb): nose along +Z, back along +Y, this long in its own units.
const BEE_LENGTH = 1.88
const WING_ROOT = new vec3(0.2, 0.5, 0.18) // on the bee's left (+X), in its own units
const WING_LENGTH = 1.15
const WING_ASPECT = 222 / 512
const WING_BEAT_HZ = 13

type Wing = {t: Transform; side: number; phase: number; ghost: boolean}

export class BeeKit {
  private template: SceneObject | null = null
  private wings: Wing[] = []
  private tried = false
  private layer: LayerSet | null = null

  /** `camera` is the wearer's camera: it is told to draw the bees' layer. */
  constructor(private camera: SceneObject | null) {}

  /** A copy of the bee under `parent`, at its origin, one unit long; null if the model is missing. */
  make(parent: SceneObject): SceneObject | null {
    if (!this.tried) this.build()
    if (!this.template) return null
    const copy = parent.copyWholeHierarchy(this.template)
    copy.setParent(parent)
    copy.enabled = true
    const t = copy.getTransform()
    t.setLocalPosition(vec3.zero())
    t.setLocalRotation(quat.quatIdentity())
    t.setLocalScale(vec3.one())
    const phase = Math.random() * 6.28
    for (let i = 0; i < copy.getChildrenCount(); i++) {
      const c = copy.getChild(i)
      if (c.name.indexOf("Wing") === 0) {
        this.wings.push({t: c.getTransform(), side: c.name.indexOf("WingL") === 0 ? 1 : -1, phase, ghost: c.name.indexOf("Ghost") > 0})
      }
    }
    return copy
  }

  /** Every bee's wings beat. Call once a frame. */
  flap(): void {
    if (this.wings.length === 0) return
    if (this.wings.some((w) => isNull(w.t))) this.wings = this.wings.filter((w) => !isNull(w.t))
    const beat = getTime() * WING_BEAT_HZ * 2 * Math.PI
    for (const w of this.wings) {
      const a = 0.35 + 0.6 * Math.sin(beat + w.phase + (w.ghost ? Math.PI * 0.6 : 0))
      w.t.setLocalRotation(quat.angleAxis(a * w.side, vec3.forward()))
    }
  }

  private build(): void {
    this.tried = true
    try {
      const model = requireAsset("../Models/RealBee.glb") as ObjectPrefab
      const bee = global.scene.createSceneObject("RealBeeTemplate")
      const body = model.instantiate(bee)
      const k = 1 / BEE_LENGTH
      body.getTransform().setLocalScale(new vec3(k, k, k))
      const wingTex = requireAsset("../Textures/BeeWing.png") as Texture
      const mat = (requireAsset("../../InsideTheTrack/Materials/CoverUnlit.mat") as Material).clone()
      mat.mainPass.baseTex = wingTex
      mat.mainPass.twoSided = true
      mat.mainPass.blendMode = BlendMode.Add
      mat.mainPass.depthWrite = false
      mat.mainPass.baseColor = new vec4(0.85, 0.85, 0.85, 1)
      const quad = wingQuad()
      for (const side of [1, -1]) {
        for (const ghost of [false, true]) {
          const pivot = global.scene.createSceneObject(side > 0 ? "WingL" : "WingR")
          pivot.setParent(bee)
          pivot.getTransform().setLocalPosition(new vec3(WING_ROOT.x * side, WING_ROOT.y, WING_ROOT.z).uniformScale(k))
          const blade = global.scene.createSceneObject("Blade")
          blade.setParent(pivot)
          const v = blade.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
          v.mesh = quad
          v.mainMaterial = mat
          const bt = blade.getTransform()
          // Swept back from the root: the quad's +X (root to tip) out to its side and toward the tail.
          const a = 0.95
          bt.setLocalRotation(quat.angleAxis(side > 0 ? a : Math.PI - a, vec3.up()))
          bt.setLocalScale(new vec3(WING_LENGTH * k, 1, WING_LENGTH * k))
          if (ghost) pivot.name += "Ghost"
        }
      }
      this.lightUp(bee)
      bee.enabled = false
      this.template = bee
    } catch (e) {
      print(`${LOG_TAG} could not build the bee: ${e}`)
    }
  }

  /** The bee on a layer of its own, drawn by the camera and lit by two lights for it alone. */
  private lightUp(bee: SceneObject): void {
    try {
      const layer = LayerSet.makeUnique()
      this.layer = layer
      const set = (o: SceneObject) => {
        o.layer = layer
        for (let i = 0; i < o.getChildrenCount(); i++) set(o.getChild(i))
      }
      set(bee)
      const cam = this.camera ? (this.camera.getComponent("Component.Camera") as Camera) : null
      if (cam) cam.renderLayer = cam.renderLayer.union(layer)
      const sun = global.scene.createSceneObject("RealBeeSun")
      sun.getTransform().setWorldRotation(quat.fromEulerAngles(-0.7, 0.44, 0))
      const direct = sun.createComponent("Component.LightSource") as LightSource
      direct.lightType = LightType.Directional
      direct.intensity = 1.1
      direct.renderLayer = layer
      const sky = global.scene.createSceneObject("RealBeeSky")
      const ambient = sky.createComponent("Component.LightSource") as LightSource
      ambient.lightType = LightType.Ambient
      ambient.intensity = 0.45
      ambient.renderLayer = layer
    } catch (e) {
      print(`${LOG_TAG} could not light the bees: ${e}`)
    }
  }
}

type Painted = {start: number; dur: number; bee: SceneObject; spot: vec3; size: number; radius: number; speed: number; phase: number}

export class PaintedBees {
  private bees: Painted[] = []
  private root: SceneObject | null = null
  private done = false

  /** `reveal` is Fynn's FlowerBoySpatialReveal. */
  constructor(
    private reveal: ScriptComponent,
    private kit: BeeKit,
  ) {}

  update(): void {
    if (!this.reveal) return
    if (!this.done && !this.swap()) return
    const now = getTime()
    const rt = typeof (this.reveal as any).t === "number" ? ((this.reveal as any).t as number) : -1
    for (const b of this.bees) {
      if (isNull(b.bee)) continue
      const x = rt < b.start ? 0 : Math.min(1, (rt - b.start) / b.dur)
      const shown = x * x * (3 - 2 * x)
      b.bee.enabled = shown > 0.001
      if (!b.bee.enabled) continue
      // a slow loop round the spot it was painted at, rising and dipping, nose into its flight
      const a = now * b.speed + b.phase
      const t = b.bee.getTransform()
      t.setLocalPosition(b.spot.add(new vec3(Math.cos(a) * b.radius, Math.sin(a * 2.3 + b.phase) * b.radius * 0.35, Math.sin(a) * b.radius * 0.6)))
      const vel = new vec3(-Math.sin(a), 0, Math.cos(a) * 0.6).uniformScale(Math.sign(b.speed))
      t.setLocalRotation(quat.lookAt(vel.normalize(), vec3.up()))
      const grow = Math.min(1, shown)
      t.setLocalScale(vec3.one().uniformScale(b.size * grow))
    }
  }

  /** Once Fynn's layers are up: a 3D bee for each painted one, and his cut-out switched off. */
  private swap(): boolean {
    const r = this.reveal as any
    const root = r.root as SceneObject
    if (!root || root.getChildrenCount() === 0) return false
    this.done = true
    this.root = root
    // His layers are spawned in order, one object each: his k-th bee layer is the k-th bee object.
    const layers = ((r.layers as any[]) || []).filter((l) => typeof l.name === "string" && l.name.indexOf("bee_") === 0)
    let k = 0
    const toRoot = root.getTransform().getInvertedWorldTransform()
    for (let i = 0; i < root.getChildrenCount(); i++) {
      const obj = root.getChild(i)
      if (obj.name.indexOf("bee_") !== 0) continue
      const layer = layers[k++]
      const visual = obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
      if (!visual) continue
      const bee = this.kit.make(root)
      if (!bee) break
      // where his cut-out is drawn, held in his artwork's own space (it is placed again on each play)
      const min = visual.worldAabbMin()
      const max = visual.worldAabbMax()
      const centre = toRoot.multiplyPoint(min.add(max).uniformScale(0.5))
      const w = Math.max(max.x - min.x, max.y - min.y)
      this.bees.push({
        start: layer && layer.reveal ? layer.reveal.start : 0,
        dur: layer && layer.reveal ? Math.max(0.05, layer.reveal.dur) : 0.35,
        bee,
        spot: centre,
        size: w * 0.7, // the cut-out holds the wings and some air round the bee
        radius: w * 0.35,
        speed: (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.4),
        phase: Math.random() * 6.28,
      })
      obj.enabled = false
    }
    print(`${LOG_TAG} ${this.bees.length} painted bees are 3D bees now`)
    return true
  }
}

function wingQuad(): RenderMesh {
  const w = WING_ASPECT * 0.5
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  b.appendVerticesInterleaved([0, 0, -w, 0, 0, 1, 0, -w, 1, 0, 1, 0, w, 1, 1, 0, 0, w, 0, 1])
  b.appendIndices([0, 1, 2, 0, 2, 3])
  b.updateMesh()
  return b.getMesh()
}
