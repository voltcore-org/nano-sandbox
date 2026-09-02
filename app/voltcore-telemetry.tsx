'use client'

import { useEffect } from 'react'

const EVENTS_URL = 'https://core-api.dominic-calandro1991.workers.dev/api/v1/events'
const SOURCE = 'nano-sandbox'

function emit(type: string, severity: string, payload: Record<string, unknown>): void {
  try {
    fetch(EVENTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: SOURCE, type, severity, payload }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* never throw from telemetry */
  }
}

export function VoltcoreTelemetry(): null {
  useEffect(() => {
    emit('app.event', 'info', { status: 'boot', surface: 'web' })
    const onError = (e: ErrorEvent) => {
      emit('runtime.error', 'error', {
        message: String(e.message || ''),
        filename: String(e.filename || ''),
        lineno: e.lineno || 0,
      })
    }
    const onRej = (e: PromiseRejectionEvent) => {
      emit('runtime.error', 'error', { reason: String(e.reason || '') })
    }
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRej)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRej)
    }
  }, [])
  return null
}
