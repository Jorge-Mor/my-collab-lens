/**
 * A cover standing across the room: the stand-in for a phone that is playing a song.
 * It is what the wearer grabs with a fist, and what the LEAF scenarios grab.
 *
 * It places itself when the Lens starts, in front of the wearer, above the card and
 * its hints so they do not hide it, turned to face them. It names its song without
 * asking anyone: what it stands for is set here.
 *
 * It can be made while the Lens runs, with nothing wired: its material and picture
 * are then loaded from the project.
 */
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {CardSpot, CoverSpot, Named, SongSource} from "./SongSource"

// While its pieces are out, the cover keeps this much of its light.
const TAKEN_GLOW = 0.25

@component
export class StandInCover extends BaseScriptComponent implements SongSource {
  @input
  @allowUndefined
  @hint("Unlit material with a base texture; the stand-in is a copy of it. Not set: CoverUnlit, from this folder.")
  material: Material

  @input
  @allowUndefined
  @hint("The picture on the stand-in phone. Not set: the Spotify folder's AlbumCover.")
  cover: Texture

  @input
  @hint("What to search Spotify for: the song this cover stands for.")
  song: string = "track:See You Again artist:Tyler, The Creator"

  @input
  @hint("Its album, as Spotify names it. Used when Spotify is not there, and for the bees.")
  album: string = "Flower Boy"

  @input
  @hint("Width of the cover, in cm: about a tablet held up across the room.")
  size: number = 14

  @input
  @hint("How far in front of the wearer it stands, in cm.")
  distance: number = 180

  @input
  @hint("How far to the wearer's right of straight ahead, in cm.")
  right: number = 12

  @input
  @hint("How far above eye height, in cm. The card and its hints fill the view below that.")
  above: number = 36

  @input
  @hint("How far off it the wearer may look and still grab it, in degrees.")
  aimCone: number = 16

  /** A phone's picture for the cover to ride on. The stand-in tracks no phone: a scenario sets this. */
  cardSpot: CardSpot | null = null

  private face: SceneObject
  private faceMat: Material

  onAwake(): void {
    const material = this.material ?? (requireAsset("../Materials/CoverUnlit.mat") as Material)
    this.cover = this.cover ?? (requireAsset("../../Spotify/Textures/AlbumCover.jpg") as Texture)
    this.faceMat = material.clone()
    this.faceMat.mainPass.baseTex = this.cover
    this.face = global.scene.createSceneObject("StandInFace")
    this.face.setParent(this.sceneObject)
    const visual = this.face.createComponent("Component.RenderMeshVisual")
    visual.mesh = squareMesh()
    visual.mainMaterial = this.faceMat
    this.face.getTransform().setLocalScale(new vec3(this.size, this.size, 1))
    this.face.enabled = false
  }

  activate(): void {
    const camT = WorldCameraFinderProvider.getInstance().getTransform()
    const eye = camT.getWorldPosition()
    let ahead = camT.back // a camera looks down its local -Z
    ahead = new vec3(ahead.x, 0, ahead.z).normalize()
    const side = ahead.cross(vec3.up()).normalize()
    const t = this.sceneObject.getTransform()
    t.setWorldPosition(
      eye.add(ahead.uniformScale(this.distance)).add(side.uniformScale(this.right)).add(new vec3(0, this.above, 0)),
    )
    // Its face (+Z) turned back toward the wearer.
    t.setWorldRotation(quat.lookAt(eye.sub(t.getWorldPosition()).normalize(), vec3.up()))
    this.face.enabled = true
    print(`[StandInCover] Standing at ${this.distance} cm, a stand-in for "${this.song}"`)
  }

  spotAt(camera: Transform): CoverSpot | null {
    const t = this.face.getTransform()
    const toCover = t.getWorldPosition().sub(camera.getWorldPosition())
    if (toCover.angleTo(camera.back) * MathUtils.RadToDeg > this.aimCone) {
      return null
    }
    return {
      position: t.getWorldPosition(),
      right: t.right,
      up: t.up,
      size: this.size,
      picture: this.cover,
    }
  }

  identify(): Promise<Named> {
    return Promise.resolve({
      ok: true,
      name: {query: this.song, label: this.album, album: this.album, picture: this.cover},
    })
  }

  cardAt(): CardSpot | null {
    return this.cardSpot
  }

  setTaken(taken: boolean): void {
    const g = taken ? TAKEN_GLOW : 1
    this.faceMat.mainPass.baseColor = new vec4(g, g, g, 1)
  }
}

/** A 1 x 1 square facing +Z, with the picture upright on it. */
function squareMesh(): RenderMesh {
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16
  builder.appendVerticesInterleaved([-0.5, -0.5, 0, 0, 0, 0.5, -0.5, 0, 1, 0, 0.5, 0.5, 0, 1, 1, -0.5, 0.5, 0, 0, 1])
  builder.appendIndices([0, 1, 2, 0, 2, 3])
  builder.updateMesh()
  return builder.getMesh()
}
