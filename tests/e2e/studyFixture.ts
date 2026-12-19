import { Library } from '../../electron/storage'
import { test as desktopTest } from './electronFixture'

export { expect, launch, testLaunchOptions } from './electronFixture'

const article = `# Direitos fundamentais

*Anotações de estudo*

## Classificação dos direitos

1. **Direitos individuais**
    - Direito à vida
    - Direito à liberdade
        - Liberdade de expressão
        - Liberdade religiosa
2. **Direitos sociais**
    - Educação
    - Saúde
3. **Direitos políticos**

> Para revisar: encontre um exemplo cotidiano de cada grupo de direitos.
`

// Exercise editing, moving and sorting an established library independently
// of the onboarding pages supplied with each release.
async function prepareStudyLibrary(directory: string) {
  const library = await Library.open(directory)
  try {
    const roots = (await library.list()).filter(item => item.parentId === null)
    if (roots.length) await library.removeMany(roots.map(root => root.id), true)
    for (const root of roots) await library.purgeTrash(root.id)

    const studies = await library.create('notebook', null, 'Estudos')
    const law = await library.create('notebook', studies.id, 'Direito')
    const constitution = await library.create('notebook', law.id, 'Constitucional')
    const page = await library.create('page', constitution.id, 'Artigo 5º', article)
    await library.create('notebook', law.id, 'Administrativo')
    await library.create('notebook', studies.id, 'Informática')
    const projects = await library.create('notebook', null, 'Projetos')
    await library.create('page', projects.id, 'ArcoVerde', '# ArcoVerde\n\nIdeias para o meu espaço de anotações.\n')
    await library.setPreferences({ lastPageId: page.id, expanded: [studies.id, law.id, constitution.id, projects.id] })
  } finally {
    await library.close()
  }
}

export const test = desktopTest.extend({
  dataDir: async ({ dataDir }, use) => {
    await prepareStudyLibrary(dataDir)
    await use(dataDir)
  },
})
