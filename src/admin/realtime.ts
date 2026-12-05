import { useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'

/** Calls onChange whenever any order is created or updated (Supabase Realtime, respects staff permissions). */
export function useOrdersRealtime(onChange: (e: { eventType: string; new: Record<string, unknown>; old: Record<string, unknown> }) => void) {
  const cb = useRef(onChange)
  useEffect(() => { cb.current = onChange }, [onChange])
  useEffect(() => {
    const channel = supabase
      .channel(`orders-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (payload) => {
        cb.current({ eventType: payload.eventType, new: (payload.new ?? {}) as Record<string, unknown>, old: (payload.old ?? {}) as Record<string, unknown> })
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [])
}

let audioCtx: AudioContext | null = null

const SOUND_KEY = 'tos-admin-sound'
/** Whether this device wants the new-order chime (remembered on this device). */
export function soundWanted() {
  try { return localStorage.getItem(SOUND_KEY) === '1' } catch { return false }
}
export function setSoundWanted(on: boolean) {
  try { localStorage.setItem(SOUND_KEY, on ? '1' : '0') } catch { /* private mode */ }
  if (on) enableSound()
}
export const soundReady = () => !!audioCtx && audioCtx.state === 'running'

/** Unlocks sound (browsers only allow audio after a click). */
export function enableSound() {
  try {
    audioCtx ??= new AudioContext()
    void audioCtx.resume()
    return true
  } catch {
    return false
  }
}

/** A short two-tone chime for new orders. No sound file needed. */
export function playChime() {
  if (!audioCtx || audioCtx.state !== 'running') return
  const now = audioCtx.currentTime
  ;[880, 1320, 880, 1320].forEach((freq, i) => {
    const osc = audioCtx!.createOscillator()
    const gain = audioCtx!.createGain()
    osc.frequency.value = freq
    osc.type = 'sine'
    gain.gain.setValueAtTime(0.0001, now + i * 0.22)
    gain.gain.exponentialRampToValueAtTime(0.35, now + i * 0.22 + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.22 + 0.2)
    osc.connect(gain).connect(audioCtx!.destination)
    osc.start(now + i * 0.22)
    osc.stop(now + i * 0.22 + 0.21)
  })
}
