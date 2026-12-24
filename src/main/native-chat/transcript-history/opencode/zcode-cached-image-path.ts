import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
// Electron-free: imported by the OpenCode SQLite worker.

// The session id must be one plain segment, so a stored URI cannot leave the image cache.
const ZCODE_ARTIFACT_URI = /^zcode-artifact:\/\/([A-Za-z0-9_-]{1,120})\/[^/?#]+$/
// ZCode may re-encode an image, so the part's MIME does not decide the extension.
const CACHED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.webp', '.gif']

/** The decoded copy ZCode keeps of an attached image, named after the artifact URI's hash. */
export function zcodeCachedImagePath(dbPath: string, uri: string): string | null {
  const sessionId = ZCODE_ARTIFACT_URI.exec(uri)?.[1]
  if (!sessionId) {
    return null
  }
  const digest = createHash('sha256').update(uri).digest('hex').slice(0, 32)
  const cliRoot = dirname(dirname(dbPath))
  const stem = join(cliRoot, 'image-cache', sessionId, `image-${digest}`)
  const extension = CACHED_IMAGE_EXTENSIONS.find((candidate) => existsSync(stem + candidate))
  return extension ? stem + extension : null
}
