import { Gauge, SlidersHorizontal, StepBack, StepForward, Timer } from 'lucide-react'
import { precisionAt } from '../editor/precision'
import { formatShortcut } from '../editor/shortcut-map'
import { MenuItem, type Anchor } from './Controls'

const icons = { speed: <Gauge />, previous: <StepBack />, next: <StepForward />, controls: <SlidersHorizontal />, position: <Timer /> }

export function PrecisionMenuItems({ target, at, close }: { target?: Element | null; at: Anchor; close(): void }) {
  const player = precisionAt(target)
  if (!player) return null
  return <div className="precision-actions">{player.actions().map(item =>
    <MenuItem key={item.label} label={item.label} icon={icons[item.icon]} hint={item.hint} pressed={item.pressed}
      shortcut={item.shortcut && formatShortcut(item.shortcut)}
      onClick={() => { close(); item.run(at) }} />)}</div>
}
