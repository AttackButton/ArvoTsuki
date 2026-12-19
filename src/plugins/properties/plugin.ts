import { displayName } from '../../shared/branding'
import { t } from '../../i18n'
import type { BundledPlugin } from '../bundled'
import { PropertyHeader } from './PropertyHeader'

export const properties: BundledPlugin = {
  fingerprint: 'builtin',
  enabledByDefault: true,
  manifest: {
    id: 'notarium-properties', name: t('Propriedades'), author: displayName, apiVersion: 1, version: '1.0.0',
    description: t('Organize campos e materiais no cabeçalho, use o leitor lateral, edite modelos e encontre notas pelas propriedades.'),
    permissions: ['editor.write'], commands: [],
    settings: [
      { id: 'visible', label: t('Mostrar propriedades em todas as notas'), default: true },
      { id: 'selectors', label: t('Mostrar seletores de miniatura ou link'), default: true },
      { id: 'actions', label: t('Mostrar a barra de adição de propriedades no cabeçalho'), default: true },
    ],
  },
  header: {
    Panel: PropertyHeader,
    access: t('Organizar campos e modelos, importar e abrir materiais, criar referências e inserir texto a seu pedido.'),
  },
}
