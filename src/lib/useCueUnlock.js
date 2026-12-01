import { useEffect } from 'react'
import { unlockCues } from './cues.js'

// A touchscreen tap is counted when the finger lifts (touchend), so listen for that too.
const TAP_EVENTS = ['touchend', 'click', 'keydown']

// Lets the cues make sound later: the first tap or key press anywhere unlocks them.
export default function useCueUnlock() {
  useEffect(() => {
    // capture phase, so a screen that stops the tap from bubbling cannot block the unlock
    TAP_EVENTS.forEach((name) => window.addEventListener(name, unlockCues, true))
    if (navigator.userActivation?.hasBeenActive) unlockCues()
    return () => {
      TAP_EVENTS.forEach((name) => window.removeEventListener(name, unlockCues, true))
    }
  }, [])
}
