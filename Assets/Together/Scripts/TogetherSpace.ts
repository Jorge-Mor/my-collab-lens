/**
 * Together: the space every device shares (SyncKit's ColocatedWorld), and the people in it.
 *
 * Positions go over the network in ColocatedWorld's own space; each device turns them back
 * into its world space. In Preview the two are the same (identity); on the glasses they differ.
 */
import {SessionController} from "SyncKit.lspkg/Core/SessionController"

export type Triple = [number, number, number]

/** ColocatedWorld's transform (the located-at object); the first root's if there is none yet. */
export function colocated(): Transform {
  const located = SessionController.getInstance().getLocatedAtComponent()
  return located ? located.getSceneObject().getTransform() : global.scene.getRootObject(0).getTransform()
}

/** The ColocatedWorld object, to parent shared things under (never EnableOnReady: it sits at local z = 40). */
export function colocatedObject(): SceneObject | null {
  const located = SessionController.getInstance().getLocatedAtComponent()
  return located ? located.getSceneObject() : null
}

export function toShared(world: vec3): vec3 {
  return colocated().getInvertedWorldTransform().multiplyPoint(world)
}

export function fromShared(shared: vec3): vec3 {
  return colocated().getWorldTransform().multiplyPoint(shared)
}

export function dirToShared(world: vec3): vec3 {
  return colocated().getInvertedWorldTransform().multiplyDirection(world).normalize()
}

export function dirFromShared(shared: vec3): vec3 {
  return colocated().getWorldTransform().multiplyDirection(shared).normalize()
}

export function triple(v: vec3): Triple {
  return [v.x, v.y, v.z]
}

export function vec(t: Triple): vec3 {
  return new vec3(t[0], t[1], t[2])
}

export function fmt(v: vec3): string {
  return `(${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)})`
}

/** Level part of v (y dropped). */
export function flat(v: vec3): vec3 {
  return new vec3(v.x, 0, v.z)
}

// ---------------------------------------------------------------- people (filled by TogetherHead)

/**
 * Another wearer as their own head store says, in ColocatedWorld space. Only stores their
 * owner owns and has written are peers; a peer goes when its store does (the wearer left).
 */
export type Peer = {id: string; name: string; head: vec3; fwd: vec3}

const peers = new Map<string, Peer>()

export function setPeer(peer: Peer): void {
  peers.set(peer.id, peer)
}

export function removePeer(id: string): void {
  peers.delete(id)
}

export function clearPeers(): void {
  peers.clear()
}

/** The other wearers, heads and level facing in world space. */
export function otherPeers(): {id: string; name: string; head: vec3; fwd: vec3}[] {
  const out: {id: string; name: string; head: vec3; fwd: vec3}[] = []
  peers.forEach((p) => {
    out.push({id: p.id, name: p.name, head: fromShared(p.head), fwd: dirFromShared(p.fwd)})
  })
  return out
}

export function peerById(id: string): {id: string; name: string; head: vec3; fwd: vec3} | null {
  for (const p of otherPeers()) if (p.id === id) return p
  return null
}
