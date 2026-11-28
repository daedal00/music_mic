import { useRef } from 'react'
import type { LocalPlayer } from './useLocalPlayer'

const btn = 'rounded px-3 py-1 text-sm border border-neutral-600'
const on = 'bg-neutral-600 border-neutral-400'

const pick = (cb: (files: File[]) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
  cb(Array.from(e.target.files ?? []))
  e.target.value = ''
}

export function LocalPanel({ player, className }: { player: LocalPlayer; className: string }) {
  const trackInput = useRef<HTMLInputElement>(null)
  const padInput = useRef<HTMLInputElement>(null)
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    player.addTracks(Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('audio/')))
  }
  return (
    <section
      data-testid="panel-local"
      className={`${className} flex-col gap-4 overflow-auto p-4 text-sm`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div>
        <h2 className="mb-2 font-semibold">Local files</h2>
        <input ref={trackInput} data-testid="local-file-input" className="hidden" type="file" multiple accept="audio/*" onChange={pick(player.addTracks)} />
        <button data-testid="local-add-btn" className={btn} onClick={() => trackInput.current?.click()}>
          Add tracks...
        </button>
        {player.sinkError && (
          <p data-testid="local-sink-error" className="mt-1 text-amber-300">
            Could not set output device: {player.sinkError}
          </p>
        )}
        {player.tracks.length === 0 && (
          <p data-testid="local-empty" className="mt-2 text-neutral-400">
            No tracks yet. Add MP3/WAV files (or drop them here); they play into the call like the web players.
          </p>
        )}
        <ul className="mt-2 flex flex-col gap-1">
          {player.tracks.map((t, i) => (
            <li key={t.url} data-testid={`local-track-${i}`} className="flex items-center gap-2">
              <button
                data-testid={`local-play-${i}`}
                aria-pressed={player.playingIndex === i}
                className={`${btn} ${player.playingIndex === i ? on : ''}`}
                onClick={() => player.toggleTrack(i)}
              >
                {player.playingIndex === i ? 'Pause' : 'Play'}
              </button>
              <span>{t.name}</span>
              <button data-testid={`local-remove-${i}`} aria-label={`Remove ${t.name}`} className="px-2 text-neutral-400 hover:text-neutral-100" onClick={() => player.removeTrack(i)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h2 className="mb-2 font-semibold">Soundboard</h2>
        <input ref={padInput} data-testid="soundboard-add-input" className="hidden" type="file" multiple accept="audio/*" onChange={pick(player.addPads)} />
        <button data-testid="soundboard-add-btn" className={btn} onClick={() => padInput.current?.click()}>
          Add sounds...
        </button>
        <div className="mt-2 flex flex-wrap gap-2">
          {player.pads.map((p, i) => (
            <span key={p.url} className="flex items-center">
              <button data-testid={`soundboard-pad-${i}`} className={`${btn} rounded-r-none`} onClick={() => player.firePad(i)}>
                {p.name}
              </button>
              <button data-testid={`pad-remove-${i}`} aria-label={`Remove ${p.name}`} className={`${btn} rounded-l-none border-l-0 text-neutral-400`} onClick={() => player.removePad(i)}>
                ×
              </button>
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}
