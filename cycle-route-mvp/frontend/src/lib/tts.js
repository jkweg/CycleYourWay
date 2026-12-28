// The first directions wait this long at most, so that they do not cut off the confirmation.
const CONFIRMATION_MS = 3000
let confirmedAt = -Infinity

/**
 * Optional text-to-speech with Web Speech primary, native plugin stub fallback.
 */
export function speakText(text, { lang = 'pl-PL' } = {}) {
  if (!text) return

  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      if (Date.now() - confirmedAt > CONFIRMATION_MS) window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang
      utterance.rate = 1.05
      window.speechSynthesis.speak(utterance)
      return
    }
  } catch (error) {
    console.warn('[tts] Web Speech failed', error)
  }
}

/** Call in the tap handler: Safari on iPhone may keep later speech silent unless the first one follows a tap. */
export function confirmSpeech(text) {
  speakText(text)
  confirmedAt = Date.now()
}

export function cancelSpeech() {
  confirmedAt = -Infinity
  try {
    window.speechSynthesis?.cancel()
  } catch {
    // ignore
  }
}
