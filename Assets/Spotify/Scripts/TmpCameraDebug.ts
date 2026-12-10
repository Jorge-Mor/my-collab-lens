@component
export class TmpCameraDebug extends BaseScriptComponent {
  onAwake(): void {
    const s: any = global.scene;
    const n = s.getRootObjectsCount();
    for (let i = 0; i < n; i++) {
      const o = s.getRootObject(i);
      const c: any = o.getComponent("Component.Camera");
      print("[CamDebug] root " + o.name + " enabled=" + o.enabled + " camera=" + (c ? "yes" : "no") +
        (c ? " type=" + c.type + " perspective=" + (c.type === Camera.Type.Perspective) + " rt=" + (c.renderTarget ? c.renderTarget.name : "null") : ""));
      if (c && c.renderTarget) {
        const t = s.liveTarget !== null ? s.liveTarget : s.captureTarget;
        print("[CamDebug] isSame=" + c.renderTarget.isSame(t));
      }
    }
    print("[CamDebug] liveTarget=" + (s.liveTarget ? s.liveTarget.name : "null") +
      " captureTarget=" + (s.captureTarget ? s.captureTarget.name : "null"));
  }
}
