import { useSyncExternalStore } from 'react'

/** 'ios' | 'android' | 'other'. Server and first hydration render are always 'other' (hydration-safe). */
export function detectPlatform() {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent || ''
  // iPadOS 13+ reports itself as a Mac with touch points
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return 'other'
}

const subscribe = () => () => {}
export function usePlatform() {
  return useSyncExternalStore(subscribe, detectPlatform, () => 'other')
}
