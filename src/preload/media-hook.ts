// Runs in the page's main world (serialized by executeInMainWorld): must be self-contained.
export function installMediaHook(): void {
  const w = window as any
  if (w.__musicMicApply) return
  const hooked = new WeakSet<HTMLMediaElement>()
  let refs: WeakRef<HTMLMediaElement>[] = []
  const st = { sinkLabel: null as string | null, sinkId: '', sinkError: null as string | null, volume: 1 }
  // Live elements only: dropped ones are pruned here.
  const live = (): HTMLMediaElement[] => {
    const out: HTMLMediaElement[] = []
    refs = refs.filter((r) => {
      const el = r.deref()
      if (el) out.push(el)
      return !!el
    })
    return out
  }
  let configured = false
  let token = 0

  const applyVolume = (el: HTMLMediaElement) => {
    if (configured && el.volume !== st.volume) el.volume = st.volume
  }
  // One setSinkId in flight per element; when it settles, re-check against the latest desired sink.
  // A superseded or aborted call must never leave a stale error behind.
  const pending = new WeakSet<HTMLMediaElement>()
  const applySink = async (el: HTMLMediaElement) => {
    const e = el as any
    if (typeof e.setSinkId !== 'function' || pending.has(el)) return
    pending.add(el)
    try {
      let aborts = 0
      while (e.sinkId !== st.sinkId) {
        const want = st.sinkId
        try {
          await e.setSinkId(want)
          if (want === st.sinkId) st.sinkError = null
        } catch (err) {
          if ((err as Error)?.name === 'AbortError' && aborts++ < 1) continue
          if (want === st.sinkId) st.sinkError = String((err as Error)?.message || err)
          break
        }
      }
    } finally {
      pending.delete(el)
    }
  }
  const track = (el: HTMLMediaElement) => {
    if (!hooked.has(el)) {
      hooked.add(el)
      refs.push(new WeakRef(el))
      el.addEventListener('volumechange', () => applyVolume(el))
      el.addEventListener('play', () => applyVolume(el))
    }
    applyVolume(el)
    if (configured) applySink(el)
  }

  const resolveSink = async () => {
    const mine = ++token
    const label = st.sinkLabel
    let id = ''
    if (label) {
      const devices = await navigator.mediaDevices.enumerateDevices()
      if (mine !== token) return
      const d = devices.find(
        (x) => x.kind === 'audiooutput' && x.deviceId !== 'default' && x.deviceId !== 'communications' && x.label === label
      )
      if (!d) {
        st.sinkError = 'not-found'
        return
      }
      id = d.deviceId
    }
    st.sinkId = id
    st.sinkError = null
    live().forEach(applySink)
  }

  const apply = (cfg: { sinkLabel: string | null; volume: number }) => {
    configured = true
    st.volume = cfg.volume
    live().forEach(applyVolume)
    if (cfg.sinkLabel !== st.sinkLabel) {
      st.sinkLabel = cfg.sinkLabel
      resolveSink().catch((err) => {
        st.sinkError = String((err && err.message) || err)
      })
    }
  }
  const lock = (key: string, prop: PropertyDescriptor) =>
    Object.defineProperty(w, key, { configurable: false, enumerable: false, ...prop })
  lock('__musicMicApply', { value: apply, writable: false })
  lock('__musicMicState', {
    get: () => Object.freeze({ ...st, tracked: live().length, playing: live().some((el) => !el.paused && !el.ended) })
  })
  lock('__musicMicHooked', { value: true, writable: false })

  const proto = HTMLMediaElement.prototype
  const origPlay = proto.play
  proto.play = function (this: HTMLMediaElement) {
    track(this)
    return origPlay.apply(this, arguments as any)
  }
  const origCreate = document.createElement
  document.createElement = function (this: Document, ...args: any[]) {
    const el = (origCreate as any).apply(this, args)
    if (el instanceof HTMLMediaElement) track(el)
    return el
  } as any
  w.Audio = new Proxy(w.Audio, {
    construct(target, args, newTarget) {
      const el = Reflect.construct(target, args, newTarget)
      track(el)
      return el
    }
  })

  const scan = (n: Node) => {
    if (n instanceof HTMLMediaElement) track(n)
    if (n instanceof Element) n.querySelectorAll('audio,video').forEach((m) => track(m as HTMLMediaElement))
  }
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(scan))).observe(document, {
    childList: true,
    subtree: true
  })
  let deviceTimer: ReturnType<typeof setTimeout> | undefined
  navigator.mediaDevices?.addEventListener('devicechange', () => {
    clearTimeout(deviceTimer)
    deviceTimer = setTimeout(() => {
      if (st.sinkLabel !== null) resolveSink().catch(() => {})
    }, 250)
  })
}
