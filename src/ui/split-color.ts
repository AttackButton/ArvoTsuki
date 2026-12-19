import { defaultSplitColor } from '../shared/split-preferences'

// Stable slot colours keep the relationship between a tab and its panes
// recognizable when neighbours are added, resized or closed.
const colors = ['var(--split-first-color, ' + defaultSplitColor + ')', '#228778', '#8162c7', '#bf7723', '#397dcc']

export function splitColor(id: number) {
  return colors[id - 1] ?? 'var(--accent)'
}
