// The short sounds (cues) besides the request alarm in requestAlarm.js. Each one has one meaning,
// so staff and guests learn them without being told:
//   9am-alarm   staff: an action worked (plays with every green confirmation), at half volume
//   10am-alarm  guest: their request or reservation was sent
//   11am-alarm  staff: a new online reservation waits for approval
//               guest: staff seated the table, so ordering is open
//   12pm-alarm  staff: someone has the menu of a table nobody is seated at open
//               guest: their reservation was approved
//   1pm-alarm   guest: their order is ready
// Staff and guests never hear each other's phones, so the two sides can share a sound.
//
// Browsers only allow sound after a tap, and iPhones and iPads want each sound started from
// inside a tap once. unlockCues() plays every cue silently from the first tap (useCueUnlock.js).
// iPhones ignore the volume setting, so there the confirmation plays at full volume.
import nineAm from '../assets/9am-alarm.mp3'
import tenAm from '../assets/10am-alarm.mp3'
import elevenAm from '../assets/11am-alarm.mp3'
import noon from '../assets/12pm-alarm.mp3'
import onePm from '../assets/1pm-alarm.mp3'

const CUES = {
  success: { url: nineAm, volume: 0.5 },
  sent: { url: tenAm, volume: 1 },
  reservation: { url: elevenAm, volume: 1 },
  seated: { url: elevenAm, volume: 1 },
  present: { url: noon, volume: 1 },
  approved: { url: noon, volume: 1 },
  ready: { url: onePm, volume: 1 },
}

const players = new Map() // one <audio> per file
function player(url) {
  if (!players.has(url)) {
    const audio = new Audio(url)
    audio.preload = 'auto'
    players.set(url, audio)
  }
  return players.get(url)
}

let unlocked = false
export function unlockCues() {
  if (unlocked) return
  unlocked = true
  for (const url of new Set(Object.values(CUES).map((cue) => cue.url))) {
    const audio = player(url)
    audio.muted = true
    audio.play().then(
      () => {
        audio.pause()
        audio.currentTime = 0
        audio.muted = false
      },
      () => {
        audio.muted = false
        unlocked = false // blocked: try again on the next tap
      }
    )
  }
}

// ---- Mute (staff header button). Per device; the request alarm is not affected. ----
const MUTE_KEY = 'chada-cues-muted'
const muteListeners = new Set()
let muted = (() => {
  try {
    return localStorage.getItem(MUTE_KEY) === 'on'
  } catch {
    return false
  }
})()

export const isMuted = () => muted
export function subscribeMuted(listener) {
  muteListeners.add(listener)
  return () => muteListeners.delete(listener)
}
export function setMuted(value) {
  muted = Boolean(value)
  try {
    localStorage.setItem(MUTE_KEY, muted ? 'on' : 'off')
  } catch {
    // private browsing: muted for this visit only
  }
  muteListeners.forEach((listener) => listener())
}

// true when the sound started, false when muted or the browser blocked it.
export async function playCue(name) {
  const cue = CUES[name]
  if (!cue || muted) return false
  const audio = player(cue.url)
  // The confirmation may come quickly one after another: start it again. Any other cue that is
  // still playing is left to finish.
  if (!audio.paused && name !== 'success') return true
  try {
    audio.muted = false
    audio.volume = cue.volume
    audio.currentTime = 0
    await audio.play()
    return true
  } catch {
    return false
  }
}
