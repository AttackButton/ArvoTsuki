import { displayName, executableName } from '../src/shared/branding'
import { readFile } from 'node:fs/promises'
import { stdin, stdout, stderr } from 'node:process'
import { buffer } from 'node:stream/consumers'
import { Library } from './storage'
import { parseTreeManifest } from './tree-manifest'

export const importFlag = '--importar-arvore'
const executable = process.platform === 'win32' ? displayName + '.exe' : executableName
export const importUsage =
  'Uso: ' + executable + ' ' + importFlag + ' estrutura.json\nUse - como arquivo para ler JSON da entrada padrão.\n'

export async function readTreeFile(path: string, fromStdin = false) {
  const bytes = fromStdin ? await buffer(stdin) : await readFile(path)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  return parseTreeManifest(JSON.parse(text))
}

export async function runImport(root: string, path: string) {
  const manifest = await readTreeFile(path, path === '-')
  const library = await Library.open(root)
  try {
    return await library.importTree(manifest)
  } finally {
    await library.close()
  }
}

export function writeCommandOutput(message: string, error = false): Promise<void> {
  const stream = error ? stderr : stdout
  return new Promise((resolve, reject) =>
    stream.write(message, (cause) => (cause ? reject(cause) : resolve())),
  )
}
