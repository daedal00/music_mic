import { useCallback, useEffect, useRef, useState } from 'react'
import { createAutoDuck, rms, toDb } from '../shared/vad'

const HOLD_MS = 800
const TICK_MS = 50 // ~20Hz meter and VAD
const FLOOR_DB = -100
const SAMPLE_RATE = 48000

interface Opts {
  deviceId: string
  gain: number
  sinkId: string
  sinkLabel: string
  thresholdDb: number
}

type Sink = string | { type: 'none' }

export interface MicMixer {
  active: boolean
  auto: boolean
  micError: string | null
  subscribeLevel: (cb: (db: number) => void) => () => void
  debug: () => {
    micActive: boolean
    micGain: number
    micSinkLabel: string
    micContextSinkId: string
    micSinkNone: boolean
    micSampleRate: number
    micError: string | null
    micRestarts: number
  }
}

// Chromium AudioContext sink API, not yet in lib.dom.
type SinkContext = AudioContext & { setSinkId(id: Sink): Promise<void>; sinkId: string | { type: string } }

interface Chain {
  ctx: SinkContext
  gain: GainNode
  track: MediaStreamTrack
}

// Never render the mic to the default output: no virtual device means no sink at all.
const toSink = (id: string): Sink => id || { type: 'none' }

export function useMicMixer(o: Opts): MicMixer {
  const [active, setActive] = useState(false)
  const [auto, setAuto] = useState(false)
  const [restart, setRestart] = useState(0)
  const restarts = useRef(0)
  const chain = useRef<Chain | null>(null)
  const applied = useRef('')
  const error = useRef<string | null>(null)
  const [micError, setMicError] = useState<string | null>(null)
  const setError = (e: string | null) => {
    error.current = e
    setMicError(e)
  }
  const optsRef = useRef(o)
  optsRef.current = o
  const duck = useRef(createAutoDuck({ thresholdDb: o.thresholdDb, holdMs: HOLD_MS }))
  const listeners = useRef(new Set<(db: number) => void>())
  const lastDb = useRef(FLOOR_DB)

  const emit = (db: number) => {
    const q = Math.round(db * 2) / 2
    if (q === lastDb.current) return
    lastDb.current = q
    listeners.current.forEach((cb) => cb(q))
  }
  const subscribeLevel = useCallback((cb: (db: number) => void) => {
    listeners.current.add(cb)
    cb(lastDb.current)
    return () => {
      listeners.current.delete(cb)
    }
  }, [])

  useEffect(() => {
    duck.current.setThreshold(o.thresholdDb)
  }, [o.thresholdDb])

  // A failed start retries on the next device change.
  useEffect(() => {
    const retry = () => {
      if (chain.current) return
      restarts.current++
      setRestart((n) => n + 1)
    }
    navigator.mediaDevices.addEventListener('devicechange', retry)
    return () => navigator.mediaDevices.removeEventListener('devicechange', retry)
  }, [])

  useEffect(() => {
    if (!o.deviceId) return
    let dead = false
    let stop = () => {}
    void (async () => {
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { exact: o.deviceId },
            channelCount: 1,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        })
      } catch (err) {
        setError(String((err as Error)?.name || err))
        return
      }
      if (dead) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      let ctx: SinkContext
      try {
        ctx = new AudioContext({
          latencyHint: 'interactive',
          sampleRate: SAMPLE_RATE,
          sinkId: toSink(optsRef.current.sinkId)
        } as AudioContextOptions) as SinkContext
      } catch (err) {
        stream.getTracks().forEach((t) => t.stop())
        setError(String((err as Error)?.name || err))
        return
      }
      setError(null)
      applied.current = optsRef.current.sinkId ? optsRef.current.sinkLabel : ''
      const track = stream.getAudioTracks()[0]
      const source = ctx.createMediaStreamSource(stream)
      const gain = ctx.createGain()
      gain.gain.value = optsRef.current.gain
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 2048
      const buf = new Float32Array(analyser.fftSize)
      source.connect(analyser)
      source.connect(gain).connect(ctx.destination)
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf)
        const db = Math.max(FLOOR_DB, toDb(rms(buf)))
        emit(db)
        setAuto(duck.current.update(db, performance.now()))
      }, TICK_MS)
      ctx.onstatechange = () => {
        if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
      }
      chain.current = { ctx, gain, track }
      stop = () => {
        clearInterval(timer)
        ctx.onstatechange = null
        track.onended = null
        stream.getTracks().forEach((t) => t.stop())
        chain.current = null
        applied.current = ''
        void ctx.close().catch(() => {})
        setActive(false)
        emit(FLOOR_DB)
        setAuto(false)
      }
      track.onended = () => {
        stop()
        restarts.current++
        setRestart((n) => n + 1)
      }
      setActive(true)
    })()
    return () => {
      dead = true
      stop()
    }
  }, [o.deviceId, restart])

  useEffect(() => {
    const c = chain.current
    if (!c) return
    const now = c.ctx.currentTime
    c.gain.gain.cancelScheduledValues(now)
    c.gain.gain.setTargetAtTime(o.gain, now, 0.01)
    c.gain.gain.setValueAtTime(o.gain, now + 0.1) // land exactly on target
  }, [o.gain, active])

  useEffect(() => {
    const c = chain.current
    if (!c) return
    let stale = false
    c.ctx
      .setSinkId(toSink(o.sinkId))
      .then(() => {
        if (!stale) applied.current = o.sinkId ? o.sinkLabel : ''
      })
      .catch(() => {
        if (!stale) applied.current = ''
      })
    return () => {
      stale = true
    }
  }, [o.sinkId, o.sinkLabel, active])

  // e2e only: simulate the device ending the capture track.
  useEffect(() => {
    if (!window.musicMic.e2e) return
    const w = window as unknown as { __musicMicTest?: Record<string, unknown> }
    w.__musicMicTest = {
      ...w.__musicMicTest,
      endMicTrack: () => {
        const t = chain.current?.track
        if (!t) return
        t.stop()
        t.dispatchEvent(new Event('ended'))
      }
    }
    return () => {
      if (w.__musicMicTest) delete w.__musicMicTest.endMicTrack
    }
  }, [])

  return {
    active,
    auto,
    micError,
    subscribeLevel,
    debug: () => {
      const c = chain.current
      const sink = c?.ctx.sinkId
      return {
        micActive: c !== null,
        micGain: c ? c.gain.gain.value : 0,
        micSinkLabel: applied.current,
        micContextSinkId: typeof sink === 'string' ? sink : '',
        micSinkNone: typeof sink === 'object' && sink?.type === 'none',
        micSampleRate: c ? c.ctx.sampleRate : 0,
        micError: error.current,
        micRestarts: restarts.current
      }
    }
  }
}
