function run({ command, selection }) {
  if (!selection) return { type: 'message', text: 'Selecione um trecho de texto.' }

  const revised = selection.replace(/ {2,}/g, ' ')
  const count = selection.length - revised.length
  if (command === 'contar-espacos') return { type: 'message', text: 'Espaços extras na seleção: ' + count }
  if (!count) return { type: 'message', text: 'A seleção já está sem espaços repetidos.' }
  return { type: 'replaceSelection', text: revised }
}
