import type { LocalPlayer } from './useLocalPlayer'

const btn = 'rounded px-3 py-1 text-sm border border-neutral-600'
const on = 'bg-emerald-600 border-emerald-500'

const pick = (cb: (files: File[]) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
  cb(Array.from(e.target.files ?? []))
  e.target.value = ''
}

export function LocalPanel({ player, className }: { player: LocalPlayer; className: string }) {
  return (
    <section data-testid="panel-local" className={`${className} flex-col gap-4 overflow-auto p-4 text-sm`}>
      <div>
        <h2 className="mb-2 font-semibold">Local files</h2>
        <input data-testid="local-file-input" type="file" multiple accept="audio/*" onChange={pick(player.addTracks)} />
        {player.sinkError && (
          <p data-testid="local-sink-error" className="mt-1 text-amber-300">
            Could not set output device: {player.sinkError}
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
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h2 className="mb-2 font-semibold">Soundboard</h2>
        <input data-testid="soundboard-add-input" type="file" multiple accept="audio/*" onChange={pick(player.addPads)} />
        <div className="mt-2 flex flex-wrap gap-2">
          {player.pads.map((p, i) => (
            <button key={p.url} data-testid={`soundboard-pad-${i}`} className={btn} onClick={() => player.firePad(i)}>
              {p.name}
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}
