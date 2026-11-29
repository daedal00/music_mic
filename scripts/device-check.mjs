// Local real-device check (needs BlackHole 2ch + mic permission). Not run in CI.
// Usage: npm run check:device   (builds out/ if missing)
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'

const PORT = 9333
const base = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

if (!existsSync('out/main/index.js')) {
  await new Promise((res, rej) => spawn('npm', ['run', 'build'], { stdio: 'inherit' }).on('exit', (c) => (c ? rej(new Error('build failed')) : res())))
}

if (await fetch(base + '/json/version').then(() => true, () => false)) {
  console.error(`FAIL port ${PORT} already in use (another instance running?)`)
  process.exit(1)
}

const electronPath = createRequire(import.meta.url)('electron')
const app = spawn(electronPath, ['.', `--remote-debugging-port=${PORT}`], { stdio: 'ignore' })
const cleanup = () => app.kill()
process.on('exit', cleanup)

function session(url) {
  const ws = new WebSocket(url)
  let id = 0
  const pending = new Map()
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) }
  }
  const ready = new Promise((r) => (ws.onopen = r))
  return {
    async eval(expr) {
      await ready
      const my = ++id
      ws.send(JSON.stringify({ id: my, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true } }))
      const d = await new Promise((r) => pending.set(my, r))
      if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description ?? d.result.exceptionDetails.text)
      return d.result?.result?.value
    },
    close: () => ws.close()
  }
}

async function targets(pred) {
  for (let i = 0; i < 60; i++) {
    try {
      const ts = await (await fetch(base + '/json/list')).json()
      const found = pred(ts)
      if (found) return found
    } catch {}
    await sleep(500)
  }
  throw new Error('CDP targets not found')
}

const tone = `(() => { const sr = 48000, n = sr * 30, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i * 2 * Math.PI * 440 / sr) * 3000, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); })()`

try {
  const { host, guests } = await targets((ts) => {
    const host = ts.find((t) => t.type === 'page')
    const guests = ts.filter((t) => t.type === 'webview')
    return host && guests.length >= 2 ? { host, guests } : null
  })
  const h = session(host.webSocketDebuggerUrl)
  const hostState = async () => JSON.parse(await h.eval('JSON.stringify((({local, ...r}) => r)(window.__musicMicHost))'))

  let hs = await hostState()
  for (let i = 0; i < 20 && !hs.micActive && !hs.micError; i++) { await sleep(500); hs = await hostState() }
  check('host mic active', hs.micActive === true, hs.micError ?? '')
  check('no micError', !hs.micError, hs.micError ?? '')
  check('mic sinks to BlackHole', /blackhole/i.test(hs.micSinkLabel ?? ''), hs.micSinkLabel)

  // BlackHole loopback meter on the host page.
  await h.eval(`(async () => {
    const d = (await navigator.mediaDevices.enumerateDevices()).find(x => x.kind === 'audioinput' && /blackhole/i.test(x.label));
    const s = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: d.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const c = new AudioContext(); const a = c.createAnalyser(); a.fftSize = 2048; c.createMediaStreamSource(s).connect(a);
    const buf = new Float32Array(2048);
    window.__bhLevel = () => { a.getFloatTimeDomainData(buf); let x = 0; for (const v of buf) x += v * v; return 20 * Math.log10(Math.sqrt(x / buf.length) || 1e-9); };
  })()`)
  const level = async () => h.eval('window.__bhLevel()')
  const peak = async (ms) => { let m = -Infinity; const end = Date.now() + ms; while (Date.now() < end) { m = Math.max(m, await level()); await sleep(100) } return m }

  // The app persists settings in the host localStorage; remember them to restore at the end.
  const origSettings = await h.eval(`localStorage.getItem('musicMic.settings.v1')`)

  const baseline = await peak(1000)

  // Play the tone in both guests; each must apply the sink with no sinkError.
  const gs = []
  for (const g of guests) {
    const s = session(g.webSocketDebuggerUrl)
    const name = g.url.slice(0, 40)
    const r = await s.eval(`(async () => { const a = new Audio(${tone}); a.loop = true; window.__probeEl = a;
      try { await a.play(); return 'playing' } catch (e) { return 'play failed: ' + e.message } })()`)
    const state = () => s.eval('JSON.stringify({ s: window.__musicMicState, el: window.__probeEl?.sinkId })').then(JSON.parse)
    let st
    for (let i = 0; i < 20; i++) { st = await state(); if (st.el && st.el === st.s?.sinkId) break; await sleep(250) }
    check(`guest ${name} routes tone to BlackHole`, r === 'playing' && !!st.el && st.el === st.s?.sinkId && !st.s?.sinkError && /blackhole/i.test(st.s?.sinkLabel ?? ''), st.s?.sinkError ?? r)
    gs.push({ s, state, name })
  }

  const playing = await peak(1500)
  check('BlackHole level rises while tone plays', playing > baseline + 6 && playing > -60, `${baseline.toFixed(0)} -> ${playing.toFixed(0)} dB`)

  const status = await h.eval(`JSON.stringify({ text: document.querySelector('[data-testid=route-status]')?.textContent ?? null, err: document.querySelector('[data-testid=route-error]')?.textContent ?? null })`).then(JSON.parse)
  check('route-status mentions BlackHole, no route-error', /blackhole/i.test(status.text ?? '') && !status.err, status.err ?? status.text ?? 'no route-status')
  const srcs = JSON.parse(await h.eval('JSON.stringify(window.__musicMicHost.sources)'))
  check('sources.spotify.playing while tone plays', srcs.spotify?.playing === true, JSON.stringify(srcs.spotify))

  // Switch Music output to another device and back; guest must follow within 2s.
  const outputs = await h.eval(`JSON.stringify([...document.querySelector('[data-testid=virtual-device-select]').options].map(o => o.value))`).then(JSON.parse)
  const other = outputs.find((v) => v && !/blackhole/i.test(v) && !/multi-output/i.test(v))
  const bh = outputs.find((v) => /blackhole/i.test(v))
  const select = (v) => h.eval(`(() => { const s = document.querySelector('[data-testid=virtual-device-select]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(v)}); s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  const applied = async (g) => { const t0 = Date.now(); while (Date.now() - t0 < 2000) { const st = await g.state(); if (st.el === st.s?.sinkId && !st.s?.sinkError && st.el !== undefined) return Date.now() - t0; await sleep(100) } return -1 }
  if (!other || !bh) {
    check('switch Music output away and back', false, `outputs: ${outputs.join(' | ')}`)
  } else {
    const g = gs[0]
    const before = (await g.state()).el
    await select(other)
    await sleep(100) // let the change propagate before polling for the new sink
    const warn = () => h.eval(`!!document.querySelector('[data-testid=music-output-warning]')`)
    const sinkNow = async () => (await hostState()).micSinkLabel ?? ''
    check('non-virtual Music output shows music-output-warning', (await warn()) === true)
    check('mic still sinks to BlackHole with non-virtual Music output', /blackhole/i.test(await sinkNow()), await sinkNow())
    let t0 = Date.now(), moved = -1
    while (Date.now() - t0 < 2000) { const st = await g.state(); if (st.el !== before && st.el === st.s?.sinkId) { moved = Date.now() - t0; break } await sleep(100) }
    check(`Music output -> ${other} within 2s`, moved >= 0, moved >= 0 ? `${moved}ms` : 'not applied')
    await select(bh)
    await sleep(100)
    const back = await applied(g)
    check('Music output -> BlackHole within 2s', back >= 0 && (await g.state()).el === before, back >= 0 ? `${back}ms` : 'not applied')
    check('music-output-warning hidden again on BlackHole', (await warn()) === false)
  }

  // Put the persisted settings back exactly as found (selecting BlackHole above saved an explicit label).
  await h.eval(`${origSettings === null ? `localStorage.removeItem('musicMic.settings.v1')` : `localStorage.setItem('musicMic.settings.v1', ${JSON.stringify(origSettings)})`}`)
  for (const g of gs) { await g.s.eval('window.__probeEl?.pause()').catch(() => {}); g.s.close() }
  h.close()
} catch (e) {
  check('device check ran', false, e.message)
} finally {
  cleanup()
}
const failed = results.filter((r) => !r).length
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks PASSED')
process.exit(failed ? 1 : 0)
