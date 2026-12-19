import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Each run owns a fresh directory, even when Vitest and Playwright overlap.
export default async function setupMedia() {
  const directory = await mkdtemp(join(tmpdir(), 'note-test-media-'))
  process.env.ARVOTSUKI_TEST_MEDIA = directory
  return async () => {
    delete process.env.ARVOTSUKI_TEST_MEDIA
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
}
