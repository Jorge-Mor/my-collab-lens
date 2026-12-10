@component
export class TmpCameraDebug extends BaseScriptComponent {
  onAwake(): void {
    const s: any = global.scene;
    let live: any = null;
    try {
      live = s.liveTarget;
    } catch (e) {
      print("[CamDebug] liveTarget error " + e);
    }
    print("[CamDebug] liveTarget=" + (live ? live.name + " " + live.getWidth() + "x" + live.getHeight() : "null"));
    const o = s.getRootObject(3);
    const c: any = o.getComponent("Component.Camera");
    if (c && c.renderTarget) {
      print("[CamDebug] cam rt=" + c.renderTarget.name + " " + c.renderTarget.getWidth() + "x" + c.renderTarget.getHeight());
    }
  }
}
