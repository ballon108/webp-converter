import { readdir, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { SUPPORTED } from './processor'

const byName = new Intl.Collator('pl', { numeric: true }).compare

/** Zamienia pliki i foldery na płaską listę obsługiwanych obrazów. Pomija ukryte i dowiązania. */
export async function collectImages(paths: string[]): Promise<string[]> {
  const found = new Set<string>()

  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries.sort((a, b) => byName(a.name, b.name))) {
      if (entry.name.startsWith('.')) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.isFile() && SUPPORTED.has(extname(entry.name).toLowerCase())) found.add(full)
    }
  }

  for (const path of paths) {
    const info = await stat(path).catch(() => null)
    if (info?.isDirectory()) await walk(path)
    else if (info?.isFile()) found.add(path)
  }
  return [...found]
}
