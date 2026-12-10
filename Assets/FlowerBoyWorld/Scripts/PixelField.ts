/**
 * The captured world as a grid of tiles that can lose resolution step by step:
 *
 *   image      each tile shows its own part of the picture: the whole picture, sharp
 *   fragments  the tiles part, and stand at slightly different depths
 *   pixels     each tile is one flat colour (the picture at GRID x GRID)
 *   blocks     tiles take the colour of the block they are in (GRID/2, then GRID/4 across)
 *   encoded    each block's tiles come together into one small luminous pixel
 *
 * One mesh in world space, rewritten when it changes, so its object must stay at the
 * world origin.
 */

const GRID = 24

export interface PixelFrame {
  centre: vec3
  /** Unit axes of the picture as the wearer sees it. */
  right: vec3
  up: vec3
  /** Toward the wearer, unit. */
  normal: vec3
  /** Width (and height) in cm. */
  size: number
  /** 0 tiles touching, 1 well apart. */
  gap: number
  /** Depth scatter, cm. */
  depth: number
  /** One flat colour per tile (true) or the picture across it (false). */
  flat: boolean
  /** Tiles per block side: 1, 2, 4 or 8. Only for flat tiles. */
  block: number
  /** 0 a block's tiles where they are, 1 drawn together into one pixel. */
  merge: number
}

export class PixelField {
  readonly object: SceneObject
  private readonly builder: MeshBuilder
  private readonly scatter: Float32Array
  private readonly material: Material

  constructor(parent: SceneObject, material: Material) {
    this.material = material
    this.object = global.scene.createSceneObject("CapturedPixels")
    this.object.setParent(parent)
    const b = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2},
    ])
    b.topology = MeshTopology.Triangles
    b.indexType = MeshIndexType.UInt16
    const verts: number[] = []
    const idx: number[] = []
    this.scatter = new Float32Array(GRID * GRID)
    for (let n = 0; n < GRID * GRID; n++) {
      verts.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
      const a = n * 4
      idx.push(a, a + 1, a + 2, a, a + 2, a + 3)
      this.scatter[n] = Math.random() * 2 - 1
    }
    b.appendVerticesInterleaved(verts)
    b.appendIndices(idx)
    b.updateMesh()
    this.builder = b
    const visual = this.object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    visual.mesh = b.getMesh()
    visual.mainMaterial = material
    this.object.enabled = false
  }

  get visible(): boolean {
    return this.object.enabled
  }

  set visible(on: boolean) {
    this.object.enabled = on
  }

  /** How bright the tiles are: 1 as the picture, more to glow. */
  set brightness(k: number) {
    this.material.mainPass.baseColor = new vec4(k, k, k, 1)
  }

  update(f: PixelFrame): void {
    const b = this.builder
    const cell = f.size / GRID
    const block = Math.max(1, Math.min(GRID, Math.round(f.block)))
    const r = f.right
    const u = f.up
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const n = j * GRID + i
        // The tile's own place, and its block's middle, across the picture (0 at the middle).
        const tx = (i + 0.5) / GRID - 0.5
        const ty = (j + 0.5) / GRID - 0.5
        const bi = Math.floor(i / block)
        const bj = Math.floor(j / block)
        const bx = ((bi + 0.5) * block) / GRID - 0.5
        const by = ((bj + 0.5) * block) / GRID - 0.5
        const m = f.flat ? f.merge : 0
        const x = (tx + (bx - tx) * m) * f.size
        const y = (ty + (by - ty) * m) * f.size
        // Half a tile, less the gap; drawn together, half a small pixel the block's size.
        let half = cell * 0.5 * (1 - 0.55 * f.gap)
        half += (block * cell * 0.5 * 0.45 - half) * m
        const z = this.scatter[n] * f.depth
        const c = f.centre.add(r.uniformScale(x)).add(u.uniformScale(y)).add(f.normal.uniformScale(z))
        const rh = r.uniformScale(half)
        const uh = u.uniformScale(half)
        let u0: number, u1: number, v0: number, v1: number
        if (f.flat) {
          const cu = f.block > 1 ? bx + 0.5 : tx + 0.5
          const cv = f.block > 1 ? by + 0.5 : ty + 0.5
          u0 = u1 = cu
          v0 = v1 = cv
        } else {
          u0 = i / GRID
          u1 = (i + 1) / GRID
          v0 = j / GRID
          v1 = (j + 1) / GRID
        }
        const p0 = c.sub(rh).sub(uh)
        const p1 = c.add(rh).sub(uh)
        const p2 = c.add(rh).add(uh)
        const p3 = c.sub(rh).add(uh)
        const a = n * 4
        b.setVertexInterleaved(a, [p0.x, p0.y, p0.z, u0, v0])
        b.setVertexInterleaved(a + 1, [p1.x, p1.y, p1.z, u1, v0])
        b.setVertexInterleaved(a + 2, [p2.x, p2.y, p2.z, u1, v1])
        b.setVertexInterleaved(a + 3, [p3.x, p3.y, p3.z, u0, v1])
      }
    }
    b.updateMesh()
  }
}
