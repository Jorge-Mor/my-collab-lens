/**
 * Small visual pieces for Music Drop, all built from code so the scene needs one script:
 * the team's unlit material (InsideTheTrack/Materials/CoverUnlit.mat, proven on SPECS),
 * a few textures made on the fly, a camera-facing quad, a ring and a text label.
 * Everything that moves through the world is a root object at the origin, placed per frame.
 */

let unlitBase: Material | null = null

/** A fresh copy of the team's unlit material, showing `tex`. */
export function unlitMaterial(tex: Texture | null, additive: boolean): Material {
  if (!unlitBase) unlitBase = requireAsset("../../InsideTheTrack/Materials/CoverUnlit.mat") as Material
  const m = unlitBase.clone()
  if (tex) m.mainPass.baseTex = tex
  m.mainPass.baseColor = new vec4(1, 1, 1, 1)
  m.mainPass.twoSided = true
  if (additive) {
    m.mainPass.blendMode = BlendMode.Add
    m.mainPass.depthWrite = false
  }
  return m
}

/** A texture of `w` x `h` pixels from RGBA bytes. */
export function textureFrom(w: number, h: number, rgba: number[]): Texture {
  const tex = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm)
  ;(tex.control as ProceduralTextureProvider).setPixels(0, 0, w, h, new Uint8Array(rgba))
  return tex
}

let white: Texture | null = null
export function whiteTexture(): Texture {
  if (!white) white = textureFrom(1, 1, [255, 255, 255, 255])
  return white
}

/** A warm 8 x 8 gradient: the scene's colours until (or if never) the album art arrives. */
export function paletteTexture(): Texture {
  const px: number[] = []
  const stops = [
    [255, 94, 58],
    [255, 170, 60],
    [255, 222, 120],
    [120, 220, 200],
    [70, 130, 255],
    [170, 90, 255],
  ]
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const t = ((x + y * 0.6) / 12.2) * (stops.length - 1)
      const i = Math.min(stops.length - 2, Math.floor(t))
      const f = t - i
      for (let c = 0; c < 3; c++) px.push(Math.round(stops[i][c] * (1 - f) + stops[i + 1][c] * f))
      px.push(255)
    }
  }
  return textureFrom(8, 8, px)
}

export function tryTexture(load: () => Asset): Texture | null {
  try {
    return load() as Texture
  } catch (e) {
    print(`[MusicDrop] texture not found: ${e}`)
    return null
  }
}

function quadMesh(): RenderMesh {
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  b.appendVerticesInterleaved([-0.5, -0.5, 0, 0, 0, 0.5, -0.5, 0, 1, 0, 0.5, 0.5, 0, 1, 1, -0.5, 0.5, 0, 0, 1])
  b.appendIndices([0, 1, 2, 0, 2, 3])
  b.updateMesh()
  return b.getMesh()
}

function rootObject(name: string): SceneObject {
  return global.scene.createSceneObject(name)
}

/** A square that always faces the wearer. */
export class Billboard {
  readonly object: SceneObject
  readonly material: Material

  constructor(name: string, tex: Texture | null, additive: boolean) {
    this.object = rootObject(name)
    this.material = unlitMaterial(tex || whiteTexture(), additive)
    const v = this.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    v.mesh = quadMesh()
    v.mainMaterial = this.material
    this.object.enabled = false
  }

  show(pos: vec3, sizeCm: number, color: vec4, camera: Transform, aspect: number = 1): void {
    const t = this.object.getTransform()
    t.setWorldPosition(pos)
    t.setWorldRotation(camera.getWorldRotation())
    t.setWorldScale(new vec3(sizeCm * aspect, sizeCm, 1))
    this.material.mainPass.baseColor = color
    this.object.enabled = true
  }

  hide(): void {
    this.object.enabled = false
  }
}

/** A flat ring facing the wearer; `fill` from 0 to 1 draws that much of it, clockwise from the top. */
export class Ring {
  readonly object: SceneObject
  private readonly builder: MeshBuilder
  private readonly material: Material
  private shownFill = -1

  constructor(name: string) {
    this.object = rootObject(name)
    this.material = unlitMaterial(whiteTexture(), true)
    const b = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
    ])
    b.topology = MeshTopology.Triangles
    b.indexType = MeshIndexType.UInt16
    this.builder = b
    const v = this.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    v.mesh = b.getMesh()
    v.mainMaterial = this.material
    this.setFill(1)
    this.object.enabled = false
  }

  private setFill(fill: number): void {
    const f = Math.max(0.02, Math.min(1, fill))
    if (Math.abs(f - this.shownFill) < 0.015) return
    this.shownFill = f
    const b = this.builder
    if (b.getIndicesCount() > 0) b.eraseIndices(0, b.getIndicesCount())
    if (b.getVerticesCount() > 0) b.eraseVertices(0, b.getVerticesCount())
    const seg = Math.max(2, Math.round(56 * f))
    const verts: number[] = []
    const idx: number[] = []
    const inner = 0.86
    for (let i = 0; i <= seg; i++) {
      const a = Math.PI / 2 - (i / seg) * f * Math.PI * 2
      const c = Math.cos(a)
      const s = Math.sin(a)
      verts.push(c * inner, s * inner, 0, 0.5, 0.5, c, s, 0, 0.5, 0.5)
      if (i < seg) {
        const k = i * 2
        idx.push(k, k + 1, k + 3, k, k + 3, k + 2)
      }
    }
    b.appendVerticesInterleaved(verts)
    b.appendIndices(idx)
    b.updateMesh()
  }

  show(pos: vec3, radiusCm: number, fill: number, color: vec4, camera: Transform): void {
    this.setFill(fill)
    const t = this.object.getTransform()
    t.setWorldPosition(pos)
    t.setWorldRotation(camera.getWorldRotation())
    t.setWorldScale(new vec3(radiusCm, radiusCm, 1))
    this.material.mainPass.baseColor = color
    this.object.enabled = true
  }

  hide(): void {
    this.object.enabled = false
  }
}

/** A line of text that faces the wearer. */
export class Label {
  readonly object: SceneObject
  readonly text: Text

  constructor(name: string, size: number, align: HorizontalAlignment = HorizontalAlignment.Center) {
    this.object = rootObject(name)
    const t = this.object.createComponent("Component.Text") as Text
    t.size = size
    t.horizontalAlignment = align
    t.verticalAlignment = VerticalAlignment.Center
    t.depthTest = false // readable in front of the room and the pixels
    t.textFill.mode = TextFillMode.Solid
    t.textFill.color = new vec4(1, 1, 1, 1)
    t.setRenderOrder(1000)
    this.text = t
    this.object.enabled = false
  }

  show(words: string, pos: vec3, camera: Transform, color: vec4 = new vec4(1, 1, 1, 1)): void {
    if (this.text.text !== words) this.text.text = words
    this.text.textFill.color = color
    const tr = this.object.getTransform()
    tr.setWorldPosition(pos)
    tr.setWorldRotation(camera.getWorldRotation())
    this.object.enabled = true
  }

  hide(): void {
    this.object.enabled = false
  }
}
