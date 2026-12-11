/**
 * What the wearer reads: a short toast under the view ("Paused", "AirDropped to Alex"),
 * and, when switched on, a debug panel: state, collapse value, phone anchor, locked
 * target, last command and result, and the relay round trip. Both float a little below
 * eye level and follow the head.
 */
import {Config, TAG} from "./Config"
import {forwardOf} from "./GazeProvider"
import {Label} from "./Visuals"

export class DebugOverlay {
  private readonly toastLabel = new Label("MusicDropToast", 44)
  private readonly debugLabel = new Label("MusicDropDebug", 20, HorizontalAlignment.Left)
  private toastText = ""
  private toastLeft = 0
  private toastColor = new vec4(1, 1, 1, 1)
  enabled: boolean

  constructor(enabled: boolean) {
    this.enabled = enabled
  }

  toast(words: string, color: vec4 = new vec4(1, 1, 1, 1), seconds: number = Config.TOAST_S): void {
    this.toastText = words
    this.toastLeft = seconds
    this.toastColor = color
    print(`${TAG} toast: ${words}`)
  }

  update(dt: number, camera: Transform, lines: string[]): void {
    const eye = camera.getWorldPosition()
    const rot = camera.getWorldRotation()
    const fwd = forwardOf(camera)
    const up = rot.multiplyVec3(new vec3(0, 1, 0))
    const right = rot.multiplyVec3(new vec3(1, 0, 0))

    this.toastLeft -= dt
    if (this.toastLeft > 0 && this.toastText) {
      const fade = Math.min(1, this.toastLeft / 0.4)
      const c = this.toastColor
      this.toastLabel.show(this.toastText, eye.add(fwd.uniformScale(80)).add(up.uniformScale(-9)), camera,
        new vec4(c.x * fade, c.y * fade, c.z * fade, 1))
    } else {
      this.toastLabel.hide()
    }

    if (this.enabled) {
      const pos = eye.add(fwd.uniformScale(80)).add(up.uniformScale(13)).add(right.uniformScale(-17))
      this.debugLabel.show(lines.join("\n"), pos, camera, new vec4(0.75, 0.95, 0.8, 1))
    } else {
      this.debugLabel.hide()
    }
  }
}
