/**
 * VertexColorShape — builds one vertex-colored primitive at runtime with MeshBuilder
 * and renders it through a RenderMeshVisual created on this SceneObject.
 *
 * Shapes (all centred on the object's origin):
 *  - "box":    cube, edge length = sizeCm
 *  - "disc":   flat cylinder lying in the local XZ plane (axis = local +Y),
 *              diameter = sizeCm, thickness = sizeCm * DISC_THICKNESS_RATIO
 *  - "sphere": low-poly, flat-shaded icosphere, diameter = sizeCm
 *
 * Every instance shares ONE UberUnlit material (Vertex Color = Base Color,
 * Base Texture off) loaded with requireAsset — no material @input to wire.
 * Because that material is unlit, a fixed directional shade is baked into the
 * vertex colours so the shapes still read as 3D.
 *
 * Winding: every triangle is counter-clockwise viewed from outside (front face),
 * so the material can keep its default Cull Back.
 */

type Vec3Tuple = [number, number, number]
type Tri = [Vec3Tuple, Vec3Tuple, Vec3Tuple]

// Baked lighting (object space): light from upper-right-front.
const LIGHT_DIR: Vec3Tuple = normalize([0.4, 0.8, 0.45])
const AMBIENT = 0.45
const DIFFUSE = 0.55

const DISC_SEGMENTS = 40
const DISC_THICKNESS_RATIO = 0.18
const SPHERE_SUBDIVISIONS = 1 // 0 = 20 faces, 1 = 80 faces (low-poly)

@component
export class VertexColorShape extends BaseScriptComponent {
  @input
  @hint("Which primitive this object builds at runtime.")
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Box", "box"),
      new ComboBoxItem("Disc", "disc"),
      new ComboBoxItem("Sphere", "sphere"),
    ]),
  )
  shape: string = "box"

  @input
  @hint("Box edge length, or disc / sphere diameter, in cm.")
  sizeCm: number = 15

  @input("vec4", "{1, 1, 1, 1}")
  @hint("Base vertex colour; a baked directional shade is applied on top.")
  @widget(new ColorWidget())
  color: vec4 = new vec4(1, 1, 1, 1)

  onAwake(): void {
    const builder = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3, normalized: true},
      {name: "color", components: 4},
    ])
    builder.topology = MeshTopology.Triangles
    builder.indexType = MeshIndexType.UInt16

    const data = new MeshData(this.color)
    switch (this.shape) {
      case "disc":
        buildDisc(data, this.sizeCm)
        break
      case "sphere":
        buildIcosphere(data, this.sizeCm)
        break
      case "box":
        buildBox(data, this.sizeCm)
        break
      default:
        console.warn(`[VertexColorShape] Unknown shape "${this.shape}" on ${this.sceneObject.name}; building a box.`)
        buildBox(data, this.sizeCm)
    }

    builder.appendVerticesInterleaved(data.vertices)
    builder.appendIndices(data.indices)
    if (!builder.isValid()) {
      console.error(`[VertexColorShape] Invalid mesh for "${this.shape}" on ${this.sceneObject.name}.`)
      return
    }

    const rmv = this.sceneObject.createComponent("Component.RenderMeshVisual")
    rmv.mesh = builder.getMesh()
    const material = loadSharedMaterial()
    if (material) {
      rmv.mainMaterial = material
    }
    builder.updateMesh()
  }
}

/** The one shared vertex-colour material, resolved relative to this script. */
function loadSharedMaterial(): Material | null {
  try {
    const mat = requireAsset("../Materials/VertexColorUnlit.mat") as Material
    if (!mat) {
      console.error("[VertexColorShape] requireAsset returned null for ../Materials/VertexColorUnlit.mat")
    }
    return mat || null
  } catch (e) {
    console.error("[VertexColorShape] Could not load ../Materials/VertexColorUnlit.mat: " + e)
    return null
  }
}

/** Interleaved vertex buffer matching the [position, normal, color] layout. */
class MeshData {
  readonly vertices: number[] = []
  readonly indices: number[] = []
  private count = 0

  constructor(private readonly base: vec4) {}

  /** Index the next added vertex will get. */
  get vertexCount(): number {
    return this.count
  }

  /** Base colour scaled by a Lambert term against LIGHT_DIR (alpha untouched). */
  shade(n: Vec3Tuple): number[] {
    const k = AMBIENT + DIFFUSE * Math.max(0, dot(n, LIGHT_DIR))
    return [this.base.r * k, this.base.g * k, this.base.b * k, this.base.a]
  }

  addVertex(p: Vec3Tuple, n: Vec3Tuple, c: number[]): number {
    this.vertices.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c[3])
    return this.count++
  }

  addTri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c)
  }
}

/** 24 vertices: 4 per face, each carrying that face's outward normal. */
function buildBox(d: MeshData, size: number): void {
  const h = size / 2
  const face = (p0: Vec3Tuple, p1: Vec3Tuple, p2: Vec3Tuple, p3: Vec3Tuple, n: Vec3Tuple): void => {
    const c = d.shade(n)
    const i0 = d.addVertex(p0, n, c)
    const i1 = d.addVertex(p1, n, c)
    const i2 = d.addVertex(p2, n, c)
    const i3 = d.addVertex(p3, n, c)
    // p0 -> p1 -> p2 -> p3 is CCW from outside for every face below.
    d.addTri(i0, i1, i2)
    d.addTri(i0, i2, i3)
  }
  face([h, -h, -h], [h, h, -h], [h, h, h], [h, -h, h], [1, 0, 0]) // +X
  face([-h, -h, h], [-h, h, h], [-h, h, -h], [-h, -h, -h], [-1, 0, 0]) // -X
  face([-h, h, -h], [-h, h, h], [h, h, h], [h, h, -h], [0, 1, 0]) // +Y
  face([-h, -h, h], [-h, -h, -h], [h, -h, -h], [h, -h, h], [0, -1, 0]) // -Y
  face([-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h], [0, 0, 1]) // +Z
  face([h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h], [0, 0, -1]) // -Z
}

/** Flat cylinder along local Y: smooth-shaded rim, flat top and bottom caps. */
function buildDisc(d: MeshData, diameter: number): void {
  const r = diameter / 2
  const hy = (diameter * DISC_THICKNESS_RATIO) / 2
  const seg = DISC_SEGMENTS

  // Rim: bottom/top vertex pair per angle; the seam duplicates angle 0 at 2π.
  const rimStart = d.vertexCount
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2
    const cx = Math.cos(a)
    const sz = Math.sin(a)
    const n: Vec3Tuple = [cx, 0, sz]
    const c = d.shade(n)
    d.addVertex([r * cx, -hy, r * sz], n, c) // bottom
    d.addVertex([r * cx, hy, r * sz], n, c) // top
  }
  for (let i = 0; i < seg; i++) {
    const b0 = rimStart + i * 2
    const t0 = b0 + 1
    const b1 = b0 + 2
    const t1 = b0 + 3
    // (b0,t0,b1) and (t0,t1,b1): cross product points along (cos a, 0, sin a) = outward.
    d.addTri(b0, t0, b1)
    d.addTri(t0, t1, b1)
  }

  // Caps: top (+Y) needs [center, r(i+1), r(i)]; bottom (-Y) needs [center, r(i), r(i+1)].
  for (const ny of [1, -1]) {
    const n: Vec3Tuple = [0, ny, 0]
    const c = d.shade(n)
    const y = hy * ny
    const center = d.addVertex([0, y, 0], n, c)
    const ringStart = center + 1
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2
      d.addVertex([r * Math.cos(a), y, r * Math.sin(a)], n, c)
    }
    for (let i = 0; i < seg; i++) {
      const i0 = ringStart + i
      const i1 = ringStart + ((i + 1) % seg)
      if (ny > 0) {
        d.addTri(center, i1, i0)
      } else {
        d.addTri(center, i0, i1)
      }
    }
  }
}

// Unit icosahedron (12 corners, 20 faces).
const ICO_T = (1 + Math.sqrt(5)) / 2
const ICO_VERTS: Vec3Tuple[] = [
  [-1, ICO_T, 0], [1, ICO_T, 0], [-1, -ICO_T, 0], [1, -ICO_T, 0],
  [0, -1, ICO_T], [0, 1, ICO_T], [0, -1, -ICO_T], [0, 1, -ICO_T],
  [ICO_T, 0, -1], [ICO_T, 0, 1], [-ICO_T, 0, -1], [-ICO_T, 0, 1],
]
const ICO_FACES: Vec3Tuple[] = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
]

/** Flat-shaded icosphere: 3 unique vertices per face so each facet has its own normal. */
function buildIcosphere(d: MeshData, diameter: number): void {
  const unit = ICO_VERTS.map(normalize)
  let tris: Tri[] = ICO_FACES.map((f) => [unit[f[0]], unit[f[1]], unit[f[2]]] as Tri)

  for (let s = 0; s < SPHERE_SUBDIVISIONS; s++) {
    const next: Tri[] = []
    for (const [a, b, c] of tris) {
      const ab = normalize(midpoint(a, b))
      const bc = normalize(midpoint(b, c))
      const ca = normalize(midpoint(c, a))
      // Each child keeps the parent's orientation.
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca])
    }
    tris = next
  }

  const r = diameter / 2
  for (const tri of tris) {
    let [a, b, c] = tri
    let n = cross(sub(b, a), sub(c, a))
    // Convex and centred on the origin, so outward = direction of the face centroid.
    // Guarantees CCW-from-outside regardless of the source face order.
    const centroid: Vec3Tuple = [a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]]
    if (dot(n, centroid) < 0) {
      const tmp = b
      b = c
      c = tmp
      n = [-n[0], -n[1], -n[2]]
    }
    n = normalize(n)
    const col = d.shade(n)
    const i0 = d.addVertex(scale(a, r), n, col)
    const i1 = d.addVertex(scale(b, r), n, col)
    const i2 = d.addVertex(scale(c, r), n, col)
    d.addTri(i0, i1, i2)
  }
}

// --- small vector helpers on tuples (no per-vertex vec3 allocations) ---
function normalize(v: Vec3Tuple): Vec3Tuple {
  const len = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / len, v[1] / len, v[2] / len]
}
function sub(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function cross(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
function dot(a: Vec3Tuple, b: Vec3Tuple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
function midpoint(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
}
function scale(v: Vec3Tuple, s: number): Vec3Tuple {
  return [v[0] * s, v[1] * s, v[2] * s]
}
