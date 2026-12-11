/**
 * Music Drop: every tunable number in one place. All are starting values to tune on device.
 * Distances in cm, angles in degrees, times in seconds.
 */

export interface Receiver {
  /** Which marker image finds this phone (see GazeTargeter / MusicDrop's markers). */
  markerId: string
  /** Shown on the lock ring and in "AirDropped to <name>". */
  displayName: string
  /** The name exactly as the Mac's AirDrop window shows it: the bridge clicks this button. */
  airdropName: string
}

export const Config = {
  /** Names this demo's session in the logs; the bridge's address and key are inputs on MusicDrop. */
  ROOM_CODE: "music-drop-1",

  /** The receivers. The first one's names can be overridden on the MusicDrop component. */
  RECEIVERS: [{markerId: "receiver-1", displayName: "Receiver's iPhone", airdropName: ""}] as Receiver[],
  /** Real height of the marker as it shows on the receiver's screen (and of a printed copy). */
  MARKER_HEIGHT_CM: 6.5,

  // ---- Pinch input
  /** Fingers together this long before it counts as a pinch (a flicker of tracking is not). */
  PINCH_SETTLE_S: 0.06,
  /** Fingers apart this long before it counts as letting go. */
  RELEASE_SETTLE_S: 0.08,
  /** A pinch that starts the collapse must be at least this far out from the eyes... */
  PINCH_MIN_REACH_CM: 18,
  /** ...and within this angle of where the wearer looks. */
  PINCH_FRONT_DEG: 65,
  /** The hand must have been seen open this recently, so a hand already closed collapses nothing. */
  PINCH_PRIMED_S: 1.5,
  /** The holding hand may vanish this long before the orb is left floating where it was. */
  HAND_LOST_S: 1.0,

  // ---- Collapse = stop
  /** Pull toward the chest this far (cm) to collapse the scene into the orb. Raise it if collapses fire by accident. */
  COLLAPSE_PULL_CM: 15,
  /** The first cm of pull do nothing, so hand jitter doesn't stir the scene. */
  COLLAPSE_DEADZONE_CM: 1.5,
  /** Lens Studio Preview only: the mouse moves on an arc 50 cm out, so its pull toward the chest counts this many times over. */
  MOUSE_PULL_GAIN: 2.5,
  /** Lens Studio Preview only: holding the click this long collapses the scene, no drag needed. */
  MOUSE_HOLD_COLLAPSE_S: 1.1,
  /** The open scene follows the wearer: it re-blooms in front once they move this far from where it was laid out... */
  FOLLOW_MOVE_CM: 90,
  /** ...or turn this far away from it. */
  FOLLOW_TURN_DEG: 75,
  /** Where the chest is: this far below the eyes. */
  CHEST_BELOW_EYES_CM: 30,
  /** Spring back / bloom times. */
  SPRING_BACK_S: 0.35,
  BLOOM_S: 0.9,

  // ---- Orb
  ORB_RADIUS_CM: 5.5,
  ORB_PIXEL_CM: 0.55,
  ORB_FOLLOW_RATE: 22,
  /** A floating orb is taken back by a pinch this close to it. */
  REGRAB_CM: 18,

  // ---- Phone (wearer's own iPhone)
  /** The phone's middle is this far up the holding hand from its palm. */
  PHONE_OVER_PALM_CM: 6,
  /** Let go of the orb within this distance of the phone to stow it. */
  PHONE_DROP_CM: 12,
  /** A pinch within this distance of the phone, while stowed or sent, starts pulling a new song out. */
  PHONE_PULL_START_CM: 10,
  /** Pull this far away from the phone to start the next song. */
  PHONE_PULL_CM: 10,
  /** Keep the phone where it was for this long when the hand flickers out of tracking. */
  PHONE_GRACE_S: 0.4,
  /** On device, with no phone seen in a hand: let a pinch-and-pull anywhere bring the next song (cut-order fallback). */
  AIR_PULL_WITHOUT_PHONE: false,

  // ---- Gaze targeting (head gaze: SPECS has no eye-tracking API)
  LOCK_DEG: 12,
  UNLOCK_DEG: 18,
  LOCK_DWELL_S: 0.25,
  /** Releases this soon after a lock appears are ignored (the orb just floats). */
  RELEASE_IGNORE_AFTER_LOCK_S: 0.3,
  /** A marker that drops out of tracking still counts for this long. */
  TARGET_GRACE_S: 0.6,
  /** 0 = head ray only; up to 1 = hand ray only. */
  HAND_RAY_BLEND: 0,

  // ---- AirDrop
  SEND_TIMEOUT_S: 15,
  FLY_S: 0.55,

  // ---- Bridge
  NOW_PLAYING_POLL_S: 1.0,
  GET_TIMEOUT_S: 6,
  CMD_TIMEOUT_S: 8,
  /** No answer for this long and the bridge counts as offline. */
  OFFLINE_AFTER_S: 5,

  // ---- Scene of album-art pixels
  /** The front mosaic: a grid of pixels showing the cover, this many across and down... */
  MOSAIC_COLS: 30,
  MOSAIC_ROWS: 24,
  /** ...spanning this many degrees across and up (about the SPECS field of view), centred near eye level. */
  MOSAIC_SPAN_DEG: 56,
  MOSAIC_HEIGHT_DEG: 44,
  MOSAIC_CENTER_UP_DEG: 2,
  /** Loose pixels scattered all around the wearer. */
  SCATTER_PIXELS: 380,
  SCENE_NEAR_CM: 150,
  SCENE_FAR_CM: 260,
  /** Pixel size as a part of its cell (the gap between pixels is what makes it read as pixels). */
  PIXEL_FILL: 0.78,

  // ---- Text
  TOAST_S: 2.8,
}

/** Debug lines and toasts go through here so they are also in the Logger. */
export const TAG = "[MusicDrop]"
