/**
 * RealBees: the realistic 3D bumblebee of Tyler's world (Models/RealBee.glb), with see-through
 * wings that beat, for Fynn's Flower Boy field (FlowerBoySpatialReveal).
 *
 * BeeKit builds the bee once and hands out copies: one unit long, nose along +Z, back along +Y,
 * its wings beating with a fainter copy half a beat behind for the blur. The model's own material
 * is fully metallic: it shows only what it reflects, and on Specs there is nothing to reflect,
 * so its body came out black (see-through on the display) and only the wings were left. The body
 * is drawn unlit instead, with the model's own colour texture, so it looks the same everywhere.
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
      const model = requireAsset("../Models/RealBeeLite.glb") as ObjectPrefab
      const bee = global.scene.createSceneObject("RealBeeTemplate")
      const body = model.instantiate(bee)
      const k = 1 / BEE_LENGTH
      body.getTransform().setLocalScale(new vec3(k, k, k))
      const unlit = requireAsset("../../InsideTheTrack/Materials/CoverUnlit.mat") as Material
      const bodies = unlitBody(body, unlit)
      const wingTex = requireAsset("../Textures/BeeWing.png") as Texture
      const mat = unlit.clone()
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
      bee.enabled = false
      this.template = bee
      print(`${LOG_TAG} bee built: ${bodies} body part(s) drawn unlit with the model's own texture`)
    } catch (e) {
      print(`${LOG_TAG} could not build the bee: ${e}`)
    }
  }
}

/**
 * The bees that fly out of the Flower Boy cover when it pops up (Jorge's CoverBees, the
 * `Bee0`, `Bee1`... under his InsideTheTrack object) wear the realistic bee too: his flight,
 * his pinch and his swarm are kept, his own model or picture is switched off. Returns how many
 * were dressed (0 until his bees exist). Nothing in his script is changed.
 */
export function dressCoverBees(kit: BeeKit, inside: SceneObject | null = null): number {
  const track = inside ?? findInScene("InsideTheTrack")
  if (!track) return 0
  let n = 0
  const visit = (o: SceneObject) => {
    for (let i = 0; i < o.getChildrenCount(); i++) {
      const c = o.getChild(i)
      if (/^Bee\d+$/.test(c.name)) {
        let worn = false
        for (let j = 0; j < c.getChildrenCount(); j++) worn = worn || c.getChild(j).name.indexOf("RealBee") === 0
        if (worn) continue // already wearing it (Tyler's world dresses them too, when it is on)
        for (let j = 0; j < c.getChildrenCount(); j++) c.getChild(j).enabled = false
        if (kit.make(c)) n++
      } else {
        visit(c)
      }
    }
  }
  visit(track)
  if (n > 0) print(`${LOG_TAG} the ${n} bees of the Flower Boy pop-up are the realistic bee now`)
  return n
}

function findInScene(name: string): SceneObject | null {
  const search = (o: SceneObject, depth: number): SceneObject | null => {
    if (o.name === name) return o
    if (depth === 0) return null
    for (let i = 0; i < o.getChildrenCount(); i++) {
      const found = search(o.getChild(i), depth - 1)
      if (found) return found
    }
    return null
  }
  for (let i = 0; i < global.scene.getRootObjectsCount(); i++) {
    const found = search(global.scene.getRootObject(i), 3)
    if (found) return found
  }
  return null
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

/** Every visual of the model drawn unlit, with the texture its own material carries. */
function unlitBody(body: SceneObject, unlit: Material): number {
  let n = 0
  const visit = (o: SceneObject) => {
    for (const v of o.getComponents("Component.RenderMeshVisual") as RenderMeshVisual[]) {
      const own = v.mainMaterial
      // glTF imports carry their colour as baseColorTexture; other materials as baseTex
      const pass = own ? (own.mainPass as any) : null
      const tex = pass ? ((pass.baseColorTexture || pass.baseTex) as Texture) : null
      if (!tex) continue
      const m = unlit.clone()
      m.mainPass.baseTex = tex
      m.mainPass.baseColor = new vec4(1, 1, 1, 1)
      m.mainPass.blendMode = BlendMode.Disabled
      m.mainPass.depthWrite = true
      m.mainPass.depthTest = true
      m.mainPass.twoSided = true
      v.mainMaterial = m
      n++
    }
    for (let i = 0; i < o.getChildrenCount(); i++) visit(o.getChild(i))
  }
  visit(body)
  return n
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
