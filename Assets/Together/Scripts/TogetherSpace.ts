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

/**
 * A wearer's name, never empty (N1). An empty name read as "my own open" on every other device,
 * and a wearer with no name was never a peer: "Wearer <first 4 of the connection id>" instead.
 */
export function wearerName(name: string | null | undefined, connectionId: string | null | undefined): string {
  return name ? name : `Wearer ${(connectionId || "").substring(0, 4) || "?"}`
}

/** This wearer's name, never empty (N1). */
export function myName(): string {
  const session = SessionController.getInstance()
  return wearerName(session.getLocalUserName(), session.getLocalConnectionId())
}

/** A session user's name, never empty (N1). */
export function userName(user: ConnectedLensModule.UserInfo | null | undefined): string {
  return user ? wearerName(user.displayName, user.connectionId) : "Someone"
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
// N6: the world-space list is built once per frame at most (aimed() asks every carry frame).
let worldPeers: Peer[] = []
let worldPeersAt = -1

export function setPeer(peer: Peer): void {
  peers.set(peer.id, peer)
  worldPeersAt = -1
}

export function removePeer(id: string): void {
  if (peers.delete(id)) worldPeersAt = -1
}

export function clearPeers(): void {
  peers.clear()
  worldPeersAt = -1
}

/** The other wearers, heads and level facing in world space. Shared, read-only: built once a frame. */
export function otherPeers(): Peer[] {
  const now = getTime()
  if (worldPeersAt === now) return worldPeers
  worldPeersAt = now
  worldPeers = []
  peers.forEach((p) => {
    worldPeers.push({id: p.id, name: p.name, head: fromShared(p.head), fwd: dirFromShared(p.fwd)})
  })
  return worldPeers
}

// P6b: the wearer this device's carry aims at (TogetherParcel.aimed, every carry frame). It
// lapses on its own a moment after the aim leaves or the hand lets go.
const AIM_FRESH_S = 0.15
let aimedId = ""
let aimedAt = -10

export function markAimed(id: string): void {
  aimedId = id
  aimedAt = getTime()
}

export function isAimed(id: string): boolean {
  return id !== "" && id === aimedId && getTime() - aimedAt < AIM_FRESH_S
}

export function peerById(id: string): Peer | null {
  for (const p of otherPeers()) if (p.id === id) return p
  return null
}
