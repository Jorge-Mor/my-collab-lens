/**
 * The window an album's world is seen through: a soft-edged oval standing in front
 * of the wearer, like a screen onto another place.
 *
 * Whatever is confined to it (the cover's picture, a whole world standing behind it)
 * is drawn only inside the oval, however far it reaches behind the window or out
 * toward the wearer. So the room stays the room, and only the window shows the other
 * place. Three things do it:
 *  - the window itself, an oval that draws nothing but marks its pixels (stencil);
 *  - everything confined, which is drawn only on marked pixels;
 *  - a veil over the window, clear in the middle and thickening to its rim, which
 *    wears away what is behind it to nothing: the soft, uneven edge.
 * They are drawn in that order, before anything else in the Lens. The hands, the
 * cover and the bees that fly out into the room come after, in front, untouched.
 *
 * The window is made on the picture's own object, so it is wherever the picture is
 * and as big: it grows from the cover with the picture.
 */

// The window's pixels carry this in the stencil.
const MARK = 1
// All before the rest of the Lens, which is drawn at 0.
const ORDER_WINDOW = -30
/** What is confined is drawn at this order. */
export const PORTAL_INSIDE = -20
/** For something confined that must be drawn over the rest of what is confined, as when it thins away. */
export const PORTAL_OVER = -15
const ORDER_VEIL = -10

// The oval, as parts of the picture's height. With its lobes it keeps inside a square picture.
const HALF_WIDE = 0.45
const HALF_TALL = 0.42
// Its rim is uneven, like a gap in a cloud: slow lobes round the oval, [how many, how deep].
// They are the same above and below, so it does not matter which way up the veil is drawn.
const LOBES: [number, number][] = [
  [3, 0.045],
  [5, 0.035],
  [9, 0.02],
]
const RIM_STEPS = 96
const VEIL_PIXELS = 256
const VEIL_RIM = 0.36 // of the way out from the middle: over this much the veil thickens
const VEIL_PUFF = 0.08 // the thickening is broken up by this much, so the rim reads as cloud

export class Portal {
  /** The window and its veil. Disabled, nothing confined is drawn at all. */
  readonly object: SceneObject

  private readonly copies: {from: Material; to: Material}[] = []
  private readonly owned: Material[] = []

  /**
   * `picture` is the object the window stands on, facing its +Z; `height` is the
   * picture's height in that object's own units. `material` is an unlit material
   * with a base texture: copies of it draw the window and the veil.
   */
  constructor(picture: SceneObject, material: Material, height: number) {
    this.object = global.scene.createSceneObject("Portal")
    this.object.setParent(picture)

    const windowMat = material.clone()
    const mark = windowMat.mainPass
    mark.colorMask = new vec4b(false, false, false, false)
    mark.depthTest = false
    mark.depthWrite = false
    const marking = mark.stencilState
    marking.enabled = true
    marking.stencilCompareFunction = StencilFunction.Always
    marking.depthStencilPassOperation = StencilOperation.Replace
    marking.referenceValue = MARK
    marking.writeMask = 255
    mark.stencilState = marking
    const pane = this.child("PortalWindow", oval(height), windowMat)
    pane.renderOrder = ORDER_WINDOW

    const veilMat = material.clone()
    const wear = veilMat.mainPass
    wear.baseTex = veilTexture()
    wear.blendMode = BlendMode.Multiply
    wear.depthTest = false
    wear.depthWrite = false
    this.onlyInside(wear)
    const veil = this.child("PortalVeil", square(height), veilMat)
    veil.renderOrder = ORDER_VEIL
  }

  /**
   * From now on, everything drawn under `root` shows only inside the window. With
   * `own`, its materials are used by nothing else and are changed as they are;
   * without, each gets a copy, so the same material elsewhere in the Lens is left
   * alone. Safe to call again when more has been added under `root`.
   */
  confine(root: SceneObject, own: boolean): void {
    for (const visual of root.getComponents("Component.RenderMeshVisual")) {
      const materials: Material[] = []
      for (let i = 0; i < visual.getMaterialsCount(); i++) {
        materials.push(this.confined(visual.getMaterial(i), own))
      }
      if (!own) {
        visual.clearMaterials()
        materials.forEach((m) => visual.addMaterial(m))
      }
      visual.renderOrder = PORTAL_INSIDE
    }
    for (let i = 0; i < root.getChildrenCount(); i++) {
      this.confine(root.getChild(i), own)
    }
  }

  /**
   * For something of the Lens's own that is at times part of what the window shows
   * and at times out in the room. `inside`, it is drawn only through the window, over
   * the rest of what is confined; else like anything in the room. Its materials must
   * be used by nothing else.
   */
  hold(visual: RenderMeshVisual, inside: boolean): void {
    for (let i = 0; i < visual.getMaterialsCount(); i++) {
      const material = visual.getMaterial(i)
      for (let p = 0; p < material.getPassCount(); p++) {
        const pass = material.getPass(p)
        if (inside) {
          this.onlyInside(pass)
        } else {
          const test = pass.stencilState
          test.enabled = false
          pass.stencilState = test
        }
      }
    }
    visual.renderOrder = inside ? PORTAL_OVER : 0
  }

  /** `material`, or its copy, drawn only inside the window. */
  private confined(material: Material, own: boolean): Material {
    if (this.owned.some((m) => m.isSame(material)) || this.copies.some((c) => c.to.isSame(material))) {
      return material
    }
    const known = this.copies.find((c) => c.from.isSame(material))
    if (known) {
      return known.to
    }
    const inside = own ? material : material.clone()
    for (let i = 0; i < inside.getPassCount(); i++) {
      this.onlyInside(inside.getPass(i))
    }
    if (own) {
      this.owned.push(inside)
    } else {
      this.copies.push({from: material, to: inside})
    }
    return inside
  }

  private onlyInside(pass: Pass): void {
    const test = pass.stencilState
    test.enabled = true
    test.stencilCompareFunction = StencilFunction.Equal
    test.referenceValue = MARK
    test.readMask = 255
    test.writeMask = 0
    pass.stencilState = test
  }

  private child(name: string, mesh: RenderMesh, material: Material): RenderMeshVisual {
    const object = global.scene.createSceneObject(name)
    object.setParent(this.object)
    const visual = object.createComponent("Component.RenderMeshVisual")
    visual.mesh = mesh
    visual.mainMaterial = material
    return visual
  }
}

/** How far out the rim is at `angle`, 1 being the plain oval. */
function rimAt(angle: number): number {
  let r = 1
  for (const [count, depth] of LOBES) {
    r += depth * Math.cos(count * angle)
  }
  return r
}

function smoothstep(from: number, to: number, x: number): number {
  const u = Math.max(0, Math.min(1, (x - from) / (to - from)))
  return u * u * (3 - 2 * u)
}

function builder(): MeshBuilder {
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  return b
}

/** The window: the oval with its uneven rim, facing +Z, for a picture `height` tall. */
function oval(height: number): RenderMesh {
  const b = builder()
  const verts: number[] = [0, 0, 0, 0.5, 0.5]
  const indices: number[] = []
  for (let i = 0; i < RIM_STEPS; i++) {
    const angle = (i / RIM_STEPS) * 2 * Math.PI
    const r = rimAt(angle)
    const x = Math.cos(angle) * HALF_WIDE * r
    const y = Math.sin(angle) * HALF_TALL * r
    verts.push(x * height, y * height, 0, x + 0.5, y + 0.5)
    indices.push(0, 1 + i, 1 + ((i + 1) % RIM_STEPS))
  }
  b.appendVerticesInterleaved(verts)
  b.appendIndices(indices)
  b.updateMesh()
  return b.getMesh()
}

/** A square `size` across, facing +Z, the whole texture on it. */
function square(size: number): RenderMesh {
  const b = builder()
  const h = size / 2
  b.appendVerticesInterleaved([-h, -h, 0, 0, 0, h, -h, 0, 1, 0, h, h, 0, 1, 1, -h, h, 0, 0, 1])
  b.appendIndices([0, 1, 2, 0, 2, 3])
  b.updateMesh()
  return b.getMesh()
}

/**
 * The veil, as a picture to multiply what is behind it by: white in the middle
 * (leaves it as it is), darkening to black at the window's rim and beyond (wears it
 * away to nothing, colour and all). Never clear outside the rim.
 */
function veilTexture(): Texture {
  const n = VEIL_PIXELS
  const data = new Uint8Array(n * n * 4)
  for (let row = 0; row < n; row++) {
    const y = (row + 0.5) / n - 0.5
    for (let col = 0; col < n; col++) {
      const x = (col + 0.5) / n - 0.5
      const ex = x / HALF_WIDE
      const ey = y / HALF_TALL
      const out = Math.sqrt(ex * ex + ey * ey) / rimAt(Math.atan2(ey, ex))
      // Puffs only ever thicken the veil, so nothing shows clear at the rim.
      const puff = VEIL_PUFF * (0.5 + 0.5 * Math.sin(23 * x + 4 * Math.sin(17 * y)) * Math.sin(19 * y + 3 * Math.sin(13 * x)))
      const clear = 1 - smoothstep(1 - VEIL_RIM, 1, out + puff)
      // Black, as solid as the veil is thick there (the first three stay 0).
      data[(row * n + col) * 4 + 3] = Math.round((1 - clear) * 255)
    }
  }
  const texture = ProceduralTextureProvider.create(n, n, Colorspace.RGBA)
  const pixels = texture.control as ProceduralTextureProvider
  pixels.setPixels(0, 0, n, n, data)
  return texture
}
