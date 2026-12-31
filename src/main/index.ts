import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  app, BrowserWindow, dialog, ipcMain, nativeTheme, protocol, session, shell,
  type IpcMainInvokeEvent
} from 'electron'
import type {
  AddResult, ConvertEvent, ConvertSummary, ImageInfo, PreviewResult, Result
} from '../shared/types'
import { collectImages } from './files'
import {
  encode, openSource, renderDisplay, saveWithoutOverwrite, SUPPORTED, UserError, type Source
} from './processor'
import { parseIds, parseItem, parseSettings } from './validate'

interface Entry {
  path: string
  info: ImageInfo
  source: Source
  outputPath?: string
}

const PARALLEL = 2
const DISPLAY_SIZES: Record<string, number> = { thumb: 96, preview: 1600 }

const images = new Map<string, Entry>()
const thumbs = new Map<string, Buffer>()
const tempDir = mkdtempSync(join(tmpdir(), 'webp-converter-'))
let mainWindow: BrowserWindow | null = null
let converting = false
let cancelRequested = false

protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

// --- Ustawienia zapisywane między uruchomieniami ---

const configFile = () => join(app.getPath('userData'), 'config.json')

function readOutputDir(): string | null {
  try {
    const value: unknown = JSON.parse(readFileSync(configFile(), 'utf8')).outputDir
    return typeof value === 'string' ? value : null
  } catch {
    return null
  }
}

let outputDir: string | null = null

async function chooseOutputDir(): Promise<string | null> {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: 'Folder na gotowe pliki',
    buttonLabel: 'Wybierz',
    defaultPath: outputDir ?? app.getPath('pictures'),
    properties: ['openDirectory', 'createDirectory']
  })
  if (!result.canceled && result.filePaths[0]) {
    outputDir = result.filePaths[0]
    writeFileSync(configFile(), JSON.stringify({ outputDir }))
  }
  return outputDir
}

// --- Obrazy ---

async function mapParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  const queue = items.values()
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (const item of queue) await work(item)
    })
  )
}

async function addImages(paths: string[]): Promise<AddResult> {
  const known = new Set([...images.values()].map((entry) => entry.path))
  const fresh = (await collectImages(paths)).filter((path) => !known.has(path))
  const entries = new Map<string, Entry>()
  const failed: string[] = []

  await mapParallel(fresh, 4, async (path) => {
    const name = basename(path)
    try {
      const [source, file] = await Promise.all([openSource(path, tempDir), stat(path)])
      const { width, height, animated } = source
      const info = { id: randomUUID(), name, size: file.size, width, height, animated }
      entries.set(path, { path, info, source })
    } catch {
      failed.push(name)
    }
  })

  const added: ImageInfo[] = []
  for (const path of fresh) {
    const entry = entries.get(path)
    if (!entry) continue
    images.set(entry.info.id, entry)
    added.push(entry.info)
  }
  return { added, failed }
}

function getEntry(id: string): Entry {
  const entry = images.get(id)
  if (!entry) throw new UserError('Tego zdjęcia nie ma już na liście.')
  return entry
}

async function serveMedia(request: Request): Promise<Response> {
  const { hostname: id, pathname } = new URL(request.url)
  const kind = pathname.slice(1)
  const size = DISPLAY_SIZES[kind]
  const entry = images.get(id)
  if (!entry || !size) return new Response(null, { status: 404 })
  try {
    const data = thumbs.get(id + kind) ?? (await renderDisplay(entry.source, size))
    if (kind === 'thumb') thumbs.set(id + kind, data)
    return new Response(new Uint8Array(data), { headers: { 'content-type': 'image/webp' } })
  } catch {
    return new Response(null, { status: 500 })
  }
}

// --- IPC ---

function errorMessage(error: unknown): string {
  if (error instanceof UserError) return error.message
  const code = (error as NodeJS.ErrnoException)?.code
  if (code === 'ENOENT') return 'Nie znaleziono pliku lub folderu.'
  if (code === 'EACCES' || code === 'EPERM') return 'Brak uprawnień do pliku lub folderu.'
  if (code === 'ENOSPC') return 'Brak miejsca na dysku.'
  console.error(error)
  return 'Nie udało się przetworzyć obrazu.'
}

function handle<T>(channel: string, listener: (...args: unknown[]) => Promise<T> | T): void {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args): Promise<Result<T>> => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame) {
      return { ok: false, message: 'Niedozwolone wywołanie.' }
    }
    try {
      return { ok: true, value: await listener(...args) }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  })
}

function registerIpc(): void {
  handle('images:add', (paths) => addImages(parseIds(paths)))

  handle('images:pick', async (): Promise<AddResult> => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Dodaj zdjęcia lub foldery',
      buttonLabel: 'Dodaj',
      properties: ['openFile', 'openDirectory', 'multiSelections'],
      filters: [{ name: 'Obrazy', extensions: [...SUPPORTED].map((ext) => ext.slice(1)) }]
    })
    return result.canceled ? { added: [], failed: [] } : addImages(result.filePaths)
  })

  // Usuwa zdjęcia wyłącznie z listy w aplikacji, nigdy z dysku.
  handle('images:remove', (ids) => {
    for (const id of parseIds(ids)) {
      images.delete(id)
      thumbs.delete(id + 'thumb')
    }
    return null
  })

  handle('output:get', () => outputDir)
  handle('output:choose', chooseOutputDir)
  handle('output:open', async () => {
    if (outputDir && (await shell.openPath(outputDir))) {
      throw new UserError('Nie udało się otworzyć folderu.')
    }
    return null
  })
  handle('output:reveal', (id) => {
    const target = getEntry(String(id)).outputPath
    if (target) shell.showItemInFolder(target)
    return null
  })

  handle('preview', async (rawItem, rawSettings): Promise<PreviewResult> => {
    const { id, crop } = parseItem(rawItem)
    const { data, ...info } = await encode(getEntry(id).source, parseSettings(rawSettings), crop)
    return { ...info, data: new Uint8Array(data) }
  })

  handle('convert:start', async (rawItems, rawSettings): Promise<ConvertSummary> => {
    if (converting) throw new UserError('Konwersja już trwa.')
    if (!Array.isArray(rawItems)) throw new UserError('Nieprawidłowe dane.')
    const items = rawItems.map(parseItem)
    const settings = parseSettings(rawSettings)
    const dir = outputDir
    if (!dir) throw new UserError('Wybierz folder na gotowe pliki.')
    if (!(await stat(dir).catch(() => null))?.isDirectory()) {
      throw new UserError('Folder docelowy nie istnieje. Wybierz inny.')
    }

    const send = (event: ConvertEvent) => mainWindow?.webContents.send('convert:event', event)
    const summary: ConvertSummary = { done: 0, failed: 0, cancelled: false }
    converting = true
    cancelRequested = false
    try {
      await mapParallel(items, PARALLEL, async ({ id, crop }) => {
        if (cancelRequested) {
          summary.cancelled = true
          return
        }
        send({ id, status: 'processing' })
        try {
          const entry = getEntry(id)
          const { data, ...info } = await encode(entry.source, settings, crop)
          entry.outputPath = await saveWithoutOverwrite(dir, entry.info.name, data)
          summary.done++
          send({ id, status: 'done', fileName: basename(entry.outputPath), info })
        } catch (error) {
          summary.failed++
          send({ id, status: 'error', message: errorMessage(error) })
        }
      })
    } finally {
      converting = false
    }
    return summary
  })

  handle('convert:cancel', () => {
    cancelRequested = true
    return null
  })
}

// --- Okno ---

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 920,
    minHeight: 600,
    show: false,
    title: 'WebP Converter',
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#161817' : '#f5f6f4',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  mainWindow = window

  // Nowe okno zaczyna z pustą listą, więc zwalniamy obrazy z poprzedniego.
  images.clear()
  thumbs.clear()

  window.once('ready-to-show', () => window.show())
  window.on('closed', () => {
    cancelRequested = true
    mainWindow = null
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
  const pageUrl = devUrl ?? pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href
  window.webContents.on('will-navigate', (event) => {
    if (new URL(event.url).href !== new URL(pageUrl).href) event.preventDefault()
  })
  void window.loadURL(pageUrl)
}

void app.whenReady().then(() => {
  outputDir = readOutputDir()
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, done) => done(false))
  protocol.handle('media', serveMedia)
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (!mainWindow) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// Sprzątamy tylko własny katalog tymczasowy z kopiami HEIC.
app.on('quit', () => rmSync(tempDir, { recursive: true, force: true }))
