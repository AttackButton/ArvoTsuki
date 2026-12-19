import { t } from '../i18n'
import { useState } from 'react'
import type { Editor } from '@tiptap/core'
import { canOrganizeLines, organizeLines } from '../editor/lists'
import { lineSortOptions, type LineSortCriterion } from '../editor/line-sort-criteria'
import { pickedLinePositions } from '../editor/line-selection'
import { canOrganizeHeadings, organizeHeadings } from '../editor/organize-headings'
import { Dialog } from './Controls'

const headingCriteria = [
  { value: 'heading-level', label: t('Nível do título (# a ######)') },
  ...lineSortOptions.filter(option => ['alphabetical', 'alphabetical-desc', 'date-asc', 'date-desc', 'shortest', 'longest', 'reverse', 'shuffle'].includes(option.value)),
] as const

function scopesFor(editor: Editor) {
  const { state } = editor
  const selected = !state.selection.empty || pickedLinePositions(state).length > 0
  const scopes = []
  if (selected) {
    scopes.push({ id: 'lines', label: t('Linhas selecionadas'), available: canOrganizeLines(state) },
      { id: 'headings', label: t('Títulos no trecho selecionado'), available: canOrganizeHeadings(state) })
  } else {
    if (state.selection.$from.parent.type.name === 'heading')
      scopes.push({ id: 'headings', label: t('Subtítulos do título atual'), available: canOrganizeHeadings(state) })
    if (canOrganizeLines(state))
      scopes.push({ id: 'lines', label: t('Filhos da linha atual'), available: true })
    scopes.push({ id: 'pageLines', label: t('Linhas da nota inteira'), available: canOrganizeLines(state, true) },
      { id: 'pageHeadings', label: t('Títulos da nota inteira'), available: canOrganizeHeadings(state, true) })
  }
  return scopes
}

export function OrganizeLinesDialog({ editor, close }: { editor: Editor; close: () => void }) {
  const [scopes] = useState(() => scopesFor(editor))
  const [scope, setScope] = useState(() => scopes.find(choice => choice.available) ?? scopes[0])
  const [lineCriterion, setLineCriterion] = useState<LineSortCriterion>('alphabetical')
  const [headingCriterion, setHeadingCriterion] = useState<LineSortCriterion | 'heading-level'>('heading-level')
  const [moveChildren, setMoveChildren] = useState(true)
  const [error, setError] = useState('')
  const headings = scope.id === 'headings' || scope.id === 'pageHeadings'
  const wholePage = scope.id === 'pageLines' || scope.id === 'pageHeadings'
  const criterion = headings ? headingCriterion : lineCriterion
  return (
    <Dialog title={t('Organizar linhas')} close={close} keepMarkerSelection>
      <form onSubmit={event => {
        event.preventDefault()
        if (!scope.available) return
        const applied = headings
          ? organizeHeadings(editor, headingCriterion, wholePage)
          : organizeLines(editor, lineCriterion, moveChildren, wholePage)
        if (applied) close()
        else setError(t('A seleção mudou. Feche o diálogo e selecione as linhas novamente.'))
      }}>
        <label>{t('O que organizar')}<select value={scope.id} onChange={event => {
            setScope(scopes.find(choice => choice.id === event.target.value)!)
            setError('')
          }}>
            {scopes.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
          </select>
        </label>
        <label>{t('Critério')}<select value={criterion} onChange={event => {
            if (headings) setHeadingCriterion(event.target.value as typeof headingCriterion)
            else setLineCriterion(event.target.value as LineSortCriterion)
          }}>
            {(headings ? headingCriteria : lineSortOptions).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {criterion.startsWith('date-') && <p className="pref-note">
          {t('Usa a primeira data válida no texto (dia/mês/ano ou ano-mês-dia). As linhas sem data ficam no fim.')}</p>}
        {headings ? <p className="pref-note">{t('Cada título leva o texto e os subtítulos da seção.')}</p> :
          <label className="pref-check">
          <input type="checkbox" checked={moveChildren} onChange={event => setMoveChildren(event.target.checked)} />
          {t('Mover subitens com a linha')}</label>}
        {!scope.available && <p className="pref-note">{headings
          ? t('Este escopo precisa de pelo menos dois títulos que possam trocar de posição.')
          : t('Escolha pelo menos duas linhas do mesmo grupo.')}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
          <button type="submit" className="primary" disabled={!scope.available}>{t('Organizar')}</button>
        </div>
      </form>
    </Dialog>
  )
}
