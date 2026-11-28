import { useEffect, useRef, useState } from 'react'
import { defaultMic, effectiveSelection, listPhysicalMics } from '../shared/devices'
import { nextDuckState } from '../shared/duck'
import { MicControls } from './MicControls'
import { SetupPanel } from './SetupPanel'
import { useMicMixer } from './useMicMixer'
import { DeviceSettings } from './DeviceSettings'
import { useOutputDevices } from './useOutputDevices'
import { useAudioRouting } from './useAudioRouting'
import { useLocalPlayer } from './useLocalPlayer'
import { LocalPanel } from './LocalPanel'

type TabId = 'spotify' | 'ytmusic' | 'local'

const TABS: { id: TabId; label: string; testId: string }[] = [
  { id: 'spotify', label: 'Spotify', testId: 'tab-spotify' },
  { id: 'ytmusic', label: 'YouTube Music', testId: 'tab-ytmusic' },
  { id: 'local', label: 'Local / Soundboard', testId: 'tab-local' }
]

const SITES = {
  spotify: 'https://open.spotify.com',
  ytmusic: 'https://music.youtube.com'
}

// React types allowpopups as boolean but the webview tag needs the string attribute.
const ALLOW_POPUPS = { allowpopups: 'true' } as object

const btn = 'rounded px-3 py-1 text-sm border border-neutral-600'
const on = 'bg-emerald-600 border-emerald-500'

export function App() {
  const [tab, setTab] = useState<TabId>('spotify')
  const [volume, setVolume] = useState(100)
  const [ducked, setDucked] = useState(false)
  const [muted, setMuted] = useState(false)
  const [monitor, setMonitor] = useState(false)
  // null = user has not chosen; the detected device is followed as devices come and go.
  const [virtualChoice, setVirtualChoice] = useState<string | null>(null)
  const [monitorChoice, setMonitorChoice] = useState<string | null>(null)
  const devices = useOutputDevices()
  const virtualLabel = effectiveSelection(virtualChoice, devices.detectedVirtual, devices.labels)
  const monitorLabel = effectiveSelection(monitorChoice, devices.detectedMonitor, devices.labels)
  const [micChoice, setMicChoice] = useState<string | null>(null)
  const [micGain, setMicGain] = useState(100)
  const [micMuted, setMicMuted] = useState(false)
  const [autoDuck, setAutoDuck] = useState(false)
  const [threshold, setThreshold] = useState(-40)
  const mics = listPhysicalMics(devices.all).filter((m) => m.deviceId !== '')
  const micId = mics.some((m) => m.deviceId === micChoice) ? micChoice! : (defaultMic(devices.all)?.deviceId || mics[0]?.deviceId || '')
  const sinkId = devices.all.find((d) => d.kind === 'audiooutput' && d.label !== '' && d.label === virtualLabel)?.deviceId ?? ''
  const mixer = useMicMixer({
    deviceId: micId,
    gain: micMuted ? 0 : micGain / 100,
    sinkId,
    sinkLabel: sinkId ? virtualLabel : '',
    thresholdDb: threshold
  })
  const duckActive = nextDuckState({ manual: ducked, auto: mixer.auto, autoEnabled: autoDuck, micMuted })
  useEffect(() => {
    Object.defineProperty(window, '__musicMicHost', {
      configurable: true,
      get: () => ({ ...hostRef.current.debug(), micDeviceId: hostRef.current.micDeviceId, duckActive: hostRef.current.duckActive, autoDuck: hostRef.current.autoDuck, local: hostRef.current.local() })
    })
    return () => {
      delete (window as { __musicMicHost?: unknown }).__musicMicHost
    }
  }, [])
  const grantMic = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((t) => t.stop())
    } catch {
      // denied: panel stays
    }
    await devices.refresh()
  }
  const spotifyRef = useRef<Electron.WebviewTag>(null)
  const ytmusicRef = useRef<Electron.WebviewTag>(null)
  const { e2e } = window.musicMic

  const audio = useAudioRouting(
    { master: volume / 100, muted, duck: duckActive, monitor, virtualLabel, monitorLabel },
    [spotifyRef, ytmusicRef]
  )
  const audioLabel = audio.sinkLabel ?? ''
  const local = useLocalPlayer({
    sinkId: devices.all.find((d) => d.kind === 'audiooutput' && d.label !== '' && d.label === audioLabel)?.deviceId ?? '',
    sinkLabel: audioLabel,
    volume: audio.volume
  })
  const hostRef = useRef({ micDeviceId: '', duckActive: false, autoDuck: false, debug: mixer.debug, local: local.debug })
  hostRef.current = { micDeviceId: micId, duckActive, autoDuck, debug: mixer.debug, local: local.debug }

  const webviewSrc = (id: keyof typeof SITES) => (e2e ? 'about:blank' : SITES[id])
  const show = (id: TabId) => (tab === id ? 'flex' : 'hidden')

  return (
    <div className="flex h-full flex-col bg-neutral-900 text-neutral-100">
      <header className="flex items-center gap-4 border-b border-neutral-700 px-3 py-2">
        <nav className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              data-testid={t.testId}
              aria-pressed={tab === t.id}
              className={`${btn} ${tab === t.id ? on : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <input
            data-testid="master-volume"
            type="range"
            min={0}
            max={100}
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            aria-label="Master volume"
          />
          <button data-testid="duck-btn" aria-pressed={ducked} className={`${btn} ${ducked ? on : ''}`} onClick={() => setDucked((v) => !v)}>
            Duck
          </button>
          <button data-testid="mute-btn" aria-pressed={muted} className={`${btn} ${muted ? on : ''}`} onClick={() => setMuted((v) => !v)}>
            Mute
          </button>
          <label className="flex items-center gap-1 text-sm">
            <input data-testid="monitor-toggle" type="checkbox" checked={monitor} onChange={(e) => setMonitor(e.target.checked)} />
            Monitor
          </label>
        </div>
      </header>
      <DeviceSettings labels={devices.labels} virtual={virtualLabel} monitor={monitorLabel} onVirtual={setVirtualChoice} onMonitor={setMonitorChoice} />
      <MicControls
        mics={mics}
        deviceId={micId}
        onDevice={setMicChoice}
        gain={micGain}
        onGain={setMicGain}
        muted={micMuted}
        onMuted={() => setMicMuted((v) => !v)}
        subscribeLevel={mixer.subscribeLevel}
        autoDuck={autoDuck}
        onAutoDuck={setAutoDuck}
        micError={mixer.micError}
        threshold={threshold}
        onThreshold={setThreshold}
      />
      <SetupPanel devices={devices.all} onGrant={grantMic} />
      <main className="relative flex min-h-0 flex-1">
        <webview
          ref={spotifyRef}
          data-testid="webview-spotify"
          src={webviewSrc('spotify')}
          partition="persist:music"
          {...ALLOW_POPUPS}
          className={`${show('spotify')} flex-1`}
        />
        <webview
          ref={ytmusicRef}
          data-testid="webview-ytmusic"
          src={webviewSrc('ytmusic')}
          partition="persist:music"
          {...ALLOW_POPUPS}
          className={`${show('ytmusic')} flex-1`}
        />
        <LocalPanel player={local} className={show('local')} />
      </main>
    </div>
  )
}
