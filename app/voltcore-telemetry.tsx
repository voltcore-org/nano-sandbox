'use client'

import { useEffect } from 'react'

const EVENTS_URL = 'https://core-api.dominic-calandro1991.workers.dev/api/v1/events'
const SOURCE = 'nano-sandbox'
const TENANT_ID = process.env.NEXT_PUBLIC_VOLTCORE_TENANT_ID || ''

let execErrors = 0

function emit(type: string, severity: string, payload: Record<string, unknown>): void {
  if (!TENANT_ID) return
  try {
    fetch(EVENTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenant_id: TENANT_ID, source: SOURCE, type, severity, payload }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* never throw from telemetry */
  }
}

function health(): Record<string, unknown> {
  return {
    active_containers: 1,
    execution_errors: execErrors,
    api_rate_limit_remaining: Math.max(0, 100 - execErrors),
    surface: 'web',
  }
}

export function VoltcoreTelemetry(): null {
  useEffect(() => {
    if (!TENANT_ID) return
    emit('app.event', 'info', { status: 'boot', ...health() })
    const beat = window.setInterval(() => {
      emit('health.heartbeat', 'info', health())
    }, 30000)
    const onError = (e: ErrorEvent) => {
      execErrors += 1
      emit('runtime.error', 'error', {
        message: String(e.message || ''),
        filename: String(e.filename || ''),
        lineno: e.lineno || 0,
        ...health(),
      })
    }
    const onRej = (e: PromiseRejectionEvent) => {
      execErrors += 1
      emit('runtime.error', 'error', { reason: String(e.reason || ''), ...health() })
    }
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRej)
    return () => {
      window.clearInterval(beat)
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRej)
    }
  }, [])
  return null
}
