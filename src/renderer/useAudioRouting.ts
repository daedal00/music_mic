import { useEffect, useRef, useState, type RefObject } from 'react'
import { musicVolume, rampStep } from '../shared/duck'
import { musicSinkLabel } from '../shared/sink'

const DUCK_LEVEL = 0.2
const RAMP_MS = 300

interface Routing {
  master: number
  muted: boolean
  duck: boolean
  monitor: boolean
  virtualLabel: string
  monitorLabel: string
}

export interface AudioConfig {
  sinkLabel: string | null
  volume: number
}

export interface SourceState {
  sinkError: string | null
  sinkLabel: string | null
  tracked: number
  playing: boolean
}

export function useAudioRouting(
  r: Routing,
  webviews: RefObject<Electron.WebviewTag | null>[]
): AudioConfig & { sources: (SourceState | null)[] } {
  const [sources, setSources] = useState<(SourceState | null)[]>(() => webviews.map(() => null))
  const [factor, setFactor] = useState(1)
  const factorRef = useRef(1)

  useEffect(() => {
    const target = r.duck ? DUCK_LEVEL : 1
    let last = performance.now()
    const id = setInterval(() => {
      const now = performance.now()
      factorRef.current = rampStep(factorRef.current, target, now - last, RAMP_MS)
      last = now
      setFactor(factorRef.current)
      if (factorRef.current === target) clearInterval(id)
    }, 16)
    return () => clearInterval(id)
  }, [r.duck])

  const cfg: AudioConfig = {
    sinkLabel: musicSinkLabel({ monitor: r.monitor, virtualLabel: r.virtualLabel, monitorLabel: r.monitorLabel }),
    volume: musicVolume({ master: r.master, muted: r.muted, duckActive: true, duckLevel: factor })
  }
  const cfgRef = useRef(cfg)
  cfgRef.current = cfg
  const ready = useRef(new Set<Electron.WebviewTag>())
  const push = (el: Electron.WebviewTag, c = cfgRef.current) => {
    try {
      el.send('audio-config', c)
      ready.current.add(el)
    } catch {
      // not attached yet; the next request or dom-ready retries
    }
  }

  useEffect(() => {
    const cleanups = webviews.flatMap((ref) => {
      const el = ref.current
      if (!el) return []
      const idx = webviews.indexOf(ref)
      const onReady = () => push(el)
      const onIpc = (e: Electron.IpcMessageEvent) => {
        if (e.channel === 'audio-config-request') push(el)
        if (e.channel === 'audio-state') setSources((prev) => prev.map((s, i) => (i === idx ? (e.args[0] as SourceState) : s)))
      }
      el.addEventListener('dom-ready', onReady)
      el.addEventListener('ipc-message', onIpc)
      return [
        () => el.removeEventListener('dom-ready', onReady),
        () => el.removeEventListener('ipc-message', onIpc)
      ]
    })
    return () => cleanups.forEach((c) => c())
  }, [])

  useEffect(() => {
    ready.current.forEach((el) => push(el, cfg))
  }, [cfg.sinkLabel, cfg.volume])
  return { ...cfg, sources }
}
