import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import type { ExpoSpeechRecognitionModule } from 'expo-speech-recognition'

/**
 * Talking into the brain dump.
 *
 * Recognition runs on the phone only. The privacy policy says nothing leaves the
 * device, so if this phone can't recognise its own language offline the mic
 * doesn't appear at all, rather than quietly sending audio to Apple. The
 * keyboard's own dictation is still there for those phones.
 *
 * The native module is optional, as it is for the Live Activity: Expo Go and
 * the tests don't have it, and the screen must still open there. iOS only,
 * because Android's manifest blocks the microphone.
 */
const native =
  Platform.OS === 'ios'
    ? requireOptionalNativeModule<typeof ExpoSpeechRecognitionModule>('ExpoSpeechRecognition')
    : null

/** Words ending in a full stop that don't end a sentence. */
const ABBREVIATIONS = new Set(['dr', 'mr', 'mrs', 'ms', 'st', 'vs', 'etc', 'jr', 'sr', 'prof', 'mt', 'no'])

/**
 * One spoken ramble into separate items. iOS punctuates as it transcribes, and
 * a pause between thoughts comes out as a full stop, so "Text Maya back. Look up
 * dentist hours." is two things to do. A full stop is dropped from the end of an
 * item, since nothing else on the list has one; a question mark stays.
 */
export function splitDictation(text: string): string[] {
  const items: string[] = []
  let current: string[] = []
  const close = () => {
    const item = current.join(' ').replace(/\.+$/, '').trim()
    if (item) items.push(item)
    current = []
  }
  for (const line of text.split(/\n+/)) {
    for (const word of line.split(/\s+/).filter(Boolean)) {
      current.push(word)
      if (!/[.!?]$/.test(word)) continue
      const bare = word.replace(/[.!?]+$/, '')
      // "Dr." and "e.g." carry on the sentence they're in
      if (word.endsWith('.') && (ABBREVIATIONS.has(bare.toLowerCase()) || bare.includes('.'))) continue
      close()
    }
    close()
  }
  return items
}

function canDictate(): boolean {
  try {
    return !!native && native.supportsOnDeviceRecognition() && native.isRecognitionAvailable()
  } catch {
    return false
  }
}

/** The phone's language, which is the one `supportsOnDeviceRecognition` checked. */
function deviceLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || 'en-US'
  } catch {
    return 'en-US'
  }
}

/** Long enough to think between items, short enough not to leave the mic on. */
export const SILENCE_MS = 8000

export function useDictation(onHeard: (items: string[]) => void) {
  const [available] = useState(canDictate)
  const [listening, setListening] = useState(false)
  const [heard, setHeard] = useState('')
  const [denied, setDenied] = useState(false)
  // final segments so far, and the whole thing including the segment in progress
  const committed = useRef('')
  const latest = useRef('')
  const live = useRef(false)
  const silence = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onHeardRef = useRef(onHeard)
  useEffect(() => {
    onHeardRef.current = onHeard
  }, [onHeard])

  const stop = useCallback(() => {
    if (silence.current) clearTimeout(silence.current)
    silence.current = null
    if (live.current) native?.stop()
  }, [])

  const armSilence = useCallback(() => {
    if (silence.current) clearTimeout(silence.current)
    silence.current = setTimeout(stop, SILENCE_MS)
  }, [stop])

  useEffect(() => {
    if (!native) return
    const subs = [
      native.addListener('result', (e) => {
        const text = e.results[0]?.transcript ?? ''
        if (e.isFinal) committed.current += text
        latest.current = e.isFinal ? committed.current : committed.current + text
        setHeard(latest.current.trim())
        armSilence()
      }),
      native.addListener('error', (e) => {
        if (e.error === 'not-allowed') setDenied(true)
      }),
      native.addListener('end', () => {
        const text = latest.current
        live.current = false
        committed.current = ''
        latest.current = ''
        if (silence.current) clearTimeout(silence.current)
        silence.current = null
        setListening(false)
        setHeard('')
        const items = splitDictation(text)
        if (items.length) onHeardRef.current(items)
      }),
    ]
    return () => {
      subs.forEach((s) => s.remove())
      if (silence.current) clearTimeout(silence.current)
      if (live.current) native?.abort()
    }
  }, [armSilence])

  const start = useCallback(async () => {
    if (!native || live.current) return
    const permission = await native.requestPermissionsAsync()
    if (!permission.granted) {
      setDenied(true)
      return
    }
    setDenied(false)
    committed.current = ''
    latest.current = ''
    live.current = true
    setListening(true)
    native.start({
      lang: deviceLocale(),
      interimResults: true,
      continuous: true,
      requiresOnDeviceRecognition: true,
      addsPunctuation: true,
      iosTaskHint: 'dictation',
    })
    armSilence()
  }, [armSilence])

  const toggle = useCallback(() => (live.current ? stop() : start()), [start, stop])

  return { available, listening, heard, denied, toggle }
}
