import { useEffect, useRef, useState } from 'react'
import { defaultMic, effectiveSelection, isVirtualLabel, listPhysicalMics, micSinkLabel } from '../shared/devices'
import { nextDuckState } from '../shared/duck'
import { MicControls } from './MicControls'
import { SetupPanel } from './SetupPanel'
import { useMicMixer } from './useMicMixer'
import { DeviceSettings } from './DeviceSettings'
import { useOutputDevices } from './useOutputDevices'
import { useAudioRouting } from './useAudioRouting'
import { useLocalPlayer } from './useLocalPlayer'
import { LocalPanel } from './LocalPanel'
import { loadSettings, saveSettings } from './settings'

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

const MONITOR_HINT = 'Create a Multi-Output Device (BlackHole 2ch + headphones) in Audio MIDI Setup to hear the music yourself'
const btn = 'rounded px-3 py-1 text-sm border border-neutral-600'
const on = 'bg-neutral-600 border-neutral-400'
const red = 'bg-red-700 border-red-600'
const amber = 'bg-amber-600 border-amber-500'

export function App() {
  const [tab, setTab] = useState<TabId>('spotify')
  const [initial] = useState(loadSettings)
  const [volume, setVolume] = useState(initial.master)
  const [ducked, setDucked] = useState(false)
  const [muted, setMuted] = useState(false)
  const [monitor, setMonitor] = useState(initial.monitor)
  // null = user has not chosen; the detected device is followed as devices come and go.
  const [virtualChoice, setVirtualChoice] = useState<string | null>(initial.virtualLabel)
  const [monitorChoice, setMonitorChoice] = useState<string | null>(initial.monitorLabel)
  const devices = useOutputDevices()
  const virtualLabel = effectiveSelection(virtualChoice, devices.detectedVirtual, devices.labels)
  const monitorLabel = effectiveSelection(monitorChoice, devices.detectedMonitor, devices.labels)
  const [micChoice, setMicChoice] = useState<string | null>(initial.micDeviceId)
  const [micGain, setMicGain] = useState(initial.micGain)
  const [micMuted, setMicMuted] = useState(false)
  const [autoDuck, setAutoDuck] = useState(initial.autoDuck)
  const [threshold, setThreshold] = useState(initial.thresholdDb)
  const mics = listPhysicalMics(devices.all).filter((m) => m.deviceId !== '')
  const micId = mics.some((m) => m.deviceId === micChoice) ? micChoice! : (defaultMic(devices.all)?.deviceId || mics[0]?.deviceId || '')
  const virtualOk = isVirtualLabel(virtualLabel)
  const micSink = micSinkLabel(virtualLabel, devices.detectedVirtual)
  const sinkId = devices.all.find((d) => d.kind === 'audiooutput' && d.label !== '' && d.label === micSink)?.deviceId ?? ''
  const mixer = useMicMixer({
    deviceId: micId,
    gain: micMuted ? 0 : micGain / 100,
    sinkId,
    sinkLabel: sinkId ? micSink : '',
    thresholdDb: threshold
  })
  useEffect(() => {
    saveSettings({ master: volume, micDeviceId: micChoice, micGain, virtualLabel: virtualChoice, monitorLabel: monitorChoice, monitor, autoDuck, thresholdDb: threshold })
  }, [volume, micChoice, micGain, virtualChoice, monitorChoice, monitor, autoDuck, threshold])
  useEffect(
    () =>
      window.musicMic.onHotkey((name) => {
        if (name === 'duck') setDucked((v) => !v)
        else if (name === 'mute') setMuted((v) => !v)
        else if (name === 'micMute') setMicMuted((v) => !v)
        else if (name.startsWith('tab:')) {
          const id = TABS.find((t) => `tab:${t.id}` === name)?.id
          if (id) setTab(id)
        }
      }),
    []
  )
  const duckActive = nextDuckState({ manual: ducked, auto: mixer.auto, autoEnabled: autoDuck, micMuted })
  useEffect(() => {
    Object.defineProperty(window, '__musicMicHost', {
      configurable: true,
      get: () => ({ ...hostRef.current.debug(), micDeviceId: hostRef.current.micDeviceId, duckActive: hostRef.current.duckActive, sources: hostRef.current.sources, autoDuck: hostRef.current.autoDuck, local: hostRef.current.local() })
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
  const hostRef = useRef({ micDeviceId: '', duckActive: false, autoDuck: false, sources: {} as object, debug: mixer.debug, local: local.debug })
  hostRef.current = { micDeviceId: micId, duckActive, autoDuck, sources: { spotify: audio.sources[0], ytmusic: audio.sources[1] }, debug: mixer.debug, local: local.debug }

  const failed = audio.sources.find((s) => s?.sinkError)
  const webviewSrc = (id: keyof typeof SITES) => (e2e ? 'about:blank' : SITES[id])
  const show = (id: TabId) => (tab === id ? 'flex' : 'hidden')

  return (
    <div className="flex h-full flex-col bg-neutral-900 text-neutral-100">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-neutral-700 px-3 py-2">
        <nav role="tablist" className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              data-testid={t.testId}
              role="tab"
              aria-selected={tab === t.id}
              className={`${btn} whitespace-nowrap ${tab === t.id ? on : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1 whitespace-nowrap text-sm">
            Music
            <input
              data-testid="master-volume"
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
            />
            <span data-testid="master-readout" className="w-10 text-right tabular-nums">
              {volume}%
            </span>
          </label>
          <button data-testid="duck-btn" title="Duck music (Ctrl+Option+Shift+D)" aria-pressed={ducked} className={`${btn} ${ducked ? amber : ''}`} onClick={() => setDucked((v) => !v)}>
            Duck
          </button>
          <span data-testid="duck-badge" className={`rounded bg-amber-600 px-2 py-0.5 text-xs ${duckActive ? '' : 'invisible'}`}>
            Ducking
          </span>
          <button data-testid="mute-btn" title="Mute music (Ctrl+Option+Shift+M)" aria-pressed={muted} className={`${btn} ${muted ? red : ''}`} onClick={() => setMuted((v) => !v)}>
            {muted ? 'Unmute' : 'Mute'}
          </button>
          <label
            className="flex items-center gap-1 whitespace-nowrap text-sm"
            title={monitorLabel ? undefined : MONITOR_HINT}
          >
            <input
              data-testid="monitor-toggle"
              type="checkbox"
              checked={monitor}
              disabled={!monitorLabel}
              title={monitorLabel ? undefined : MONITOR_HINT}
              onChange={(e) => setMonitor(e.target.checked)}
            />
            Monitor
          </label>
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-neutral-700 px-3 py-1 text-sm">
        <DeviceSettings labels={devices.labels} virtual={virtualLabel} virtualOk={virtualOk} monitor={monitorLabel} onVirtual={setVirtualChoice} onMonitor={setMonitorChoice} />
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
      </div>
      <SetupPanel
        devices={devices.all}
        onGrant={grantMic}
        status={
          <p data-testid="route-status" className="text-xs text-neutral-300">
            Teams mic: {micSink || 'not routed'} | Music: {audio.sinkLabel || 'system default'}
            {failed && (
              <span data-testid="route-error" role="alert" className="ml-2 text-red-400">
                Music could not reach {failed.sinkLabel || 'system default'}: {failed.sinkError}
              </span>
            )}
          </p>
        }
      />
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
