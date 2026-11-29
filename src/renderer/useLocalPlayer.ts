import { useCallback, useEffect, useRef, useState } from 'react'

export interface LocalItem {
  name: string
  url: string
  el: HTMLAudioElement
}

type SinkAudio = HTMLAudioElement & { setSinkId(id: string): Promise<void>; sinkId: string }

export interface LocalPlayer {
  tracks: LocalItem[]
  pads: LocalItem[]
  playingIndex: number | null
  sinkError: string | null
  addTracks: (files: File[]) => void
  addPads: (files: File[]) => void
  toggleTrack: (i: number) => void
  firePad: (i: number) => void
  removeTrack: (i: number) => void
  removePad: (i: number) => void
}

export interface LocalDebug {
  tracks: number
  pads: number
  playingIndex: number | null
  volume: number
  sinkLabel: string
  sinkId: string
  padsPlaying: number
  lastPadTime: number | null
  padVolume: number
  padSinkId: string
  sinkError: string | null
}

const make = (f: File): LocalItem => {
  const url = URL.createObjectURL(f)
  return { name: f.name, url, el: new Audio(url) }
}

export function useLocalPlayer(cfg: { sinkId: string; sinkLabel: string; volume: number }): LocalPlayer & { debug: () => LocalDebug } {
  const [tracks, setTracks] = useState<LocalItem[]>([])
  const [pads, setPads] = useState<LocalItem[]>([])
  const [playingIndex, setPlayingIndex] = useState<number | null>(null)
  const lastPad = useRef<HTMLAudioElement | null>(null)
  const cfgRef = useRef(cfg)
  cfgRef.current = cfg
  const [sinkError, setSinkError] = useState<string | null>(null)
  const all = useRef<LocalItem[]>([])
  all.current = [...tracks, ...pads]
  const tracksRef = useRef<LocalItem[]>([])
  tracksRef.current = tracks
  const inflight = useRef(new WeakMap<HTMLAudioElement, string>())

  useEffect(() => {
    for (const { el } of all.current) el.volume = cfg.volume
  }, [cfg.volume, tracks, pads])

  // Only touch the output device when it actually differs (and is not already being switched to).
  useEffect(() => {
    let stale = false
    const todo = all.current.map((i) => i.el as SinkAudio).filter((el) => el.sinkId !== cfg.sinkId && inflight.current.get(el) !== cfg.sinkId)
    if (todo.length === 0) {
      setSinkError(null)
      return
    }
    void Promise.allSettled(
      todo.map((el) => {
        inflight.current.set(el, cfg.sinkId)
        return el.setSinkId(cfg.sinkId).finally(() => inflight.current.delete(el))
      })
    ).then((results) => {
      if (stale) return
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
      setSinkError(failed ? String(failed.reason?.message ?? failed.reason ?? 'setSinkId failed') : null)
    })
    return () => {
      stale = true
    }
  }, [cfg.sinkId, tracks, pads])

  // e2e only: simulate an external pause (e.g. a media key).
  useEffect(() => {
    if (!window.musicMic.e2e) return
    const w = window as unknown as { __musicMicTest?: Record<string, unknown> }
    w.__musicMicTest = { ...w.__musicMicTest, pauseLocal: (i: number) => tracksRef.current[i]?.el.pause() }
    return () => {
      if (w.__musicMicTest) delete w.__musicMicTest.pauseLocal
    }
  }, [])

  useEffect(
    () => () => {
      for (const { el, url } of all.current) {
        el.pause()
        URL.revokeObjectURL(url)
      }
    },
    []
  )

  const add = (set: typeof setTracks, isTrack: boolean) => (files: File[]) => {
    const items = files.map(make)
    if (isTrack) {
      for (const { el } of items) {
        const stopped = () => setPlayingIndex((p) => (p !== null && tracksRef.current[p]?.el === el ? null : p))
        el.addEventListener('play', () => setPlayingIndex(tracksRef.current.findIndex((t) => t.el === el)))
        el.addEventListener('pause', stopped)
        el.addEventListener('ended', stopped)
      }
    }
    set((prev) => [...prev, ...items])
  }

  const toggleTrack = (i: number) => {
    const t = tracks[i]
    if (!t) return
    if (playingIndex === i) {
      t.el.pause()
      return
    }
    tracks.forEach((x) => x.el.pause())
    // playingIndex follows the element's play/pause/ended events; a rejected play() (undecodable file) clears it.
    void t.el.play().catch(() => setPlayingIndex((p) => (p === i ? null : p)))
  }

  const remove = (list: LocalItem[], set: typeof setTracks) => (i: number) => {
    const item = list[i]
    if (!item) return
    item.el.pause()
    URL.revokeObjectURL(item.url)
    set((prev) => prev.filter((x) => x !== item))
    if (list === tracks) setPlayingIndex((p) => (p === null || p === i ? null : p > i ? p - 1 : p))
  }

  const firePad = (i: number) => {
    const p = pads[i]
    if (!p) return
    p.el.currentTime = 0
    void p.el.play().catch(() => {})
    lastPad.current = p.el
  }

  const debug = useCallback((): LocalDebug => {
    const t = tracks[0]?.el as SinkAudio | undefined
    const pad = pads[0]?.el as SinkAudio | undefined
    return {
      tracks: tracks.length,
      pads: pads.length,
      playingIndex,
      volume: t ? t.volume : 0,
      sinkLabel: cfgRef.current.sinkLabel,
      sinkId: t ? t.sinkId : '',
      padsPlaying: pads.filter((p) => !p.el.paused && !p.el.ended).length,
      lastPadTime: lastPad.current ? lastPad.current.currentTime : null,
      padVolume: pad ? pad.volume : 0,
      padSinkId: pad ? pad.sinkId : '',
      sinkError
    }
  }, [tracks, pads, playingIndex, sinkError])

  return { tracks, pads, playingIndex, sinkError, addTracks: add(setTracks, true), addPads: add(setPads, false), toggleTrack, firePad, removeTrack: remove(tracks, setTracks), removePad: remove(pads, setPads), debug }
}
