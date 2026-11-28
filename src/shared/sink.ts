export function musicSinkLabel(o: {
  monitor: boolean
  virtualLabel: string | null
  monitorLabel: string | null
}): string | null {
  if (o.monitor && o.monitorLabel) return o.monitorLabel
  return o.virtualLabel || null
}
