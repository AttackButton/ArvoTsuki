import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import { Circle, ListChecks, Square, SquareMinus } from 'lucide-react'
import { hasLineTask, setLineTask, taskStateAtSelection } from '../editor/lists'
import { pickedLinePositions } from '../editor/line-selection'
import { runEditorAction } from '../editor/shortcuts'
import { MenuItem } from './Controls'

export const taskActionLabels = {
  missing: t('Adicionar caixa de tarefa'),
  pending: t('Marcar tarefa como concluída'),
  complete: t('Remover caixa de tarefa'),
}

export const taskShapes = [
  { value: 'square', label: t('Quadrado'), Icon: Square },
  { value: 'circle', label: t('Circular'), Icon: Circle },
] as const

export function TaskCheckboxAction({ editor, close }: { editor: Editor; close: () => void }) {
  const { state } = editor
  const status = taskStateAtSelection(state)
  const hasSelection = !state.selection.empty || pickedLinePositions(state).length > 0
  function run(command: () => boolean) {
    close()
    command()
    editor.view.focus()
  }
  return <>
    {status === 'missing' && <MenuItem label={hasSelection ? t('Adicionar caixas à seleção') : taskActionLabels.missing} icon={<ListChecks />}
      onClick={() => run(() => setLineTask(editor, true))} />}
    {(status !== 'missing' || (hasSelection && hasLineTask(editor))) &&
      <MenuItem label={hasSelection ? t('Remover caixas da seleção') : taskActionLabels.complete} icon={<SquareMinus />}
        onClick={() => run(() => setLineTask(editor, false))} />}
    {status === 'pending' && <MenuItem label={hasSelection ? t('Marcar tarefas da seleção como concluídas') : taskActionLabels.pending} icon={<ListChecks />}
      onClick={() => run(() => runEditorAction(editor, 'cycleTaskState'))} />}
  </>
}
