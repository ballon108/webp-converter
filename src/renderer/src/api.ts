import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import type { Api, ConvertEvent, EncodeInfo, PreviewResult, Result } from '@shared/types'

async function call<T>(command: string, args?: Record<string, unknown>): Promise<Result<T>> {
  try {
    return { ok: true, value: await invoke<T>(command, args) }
  } catch (error) {
    return { ok: false, message: String(error) }
  }
}

/** Rozpakowuje odpowiedź binarną: długość opisu (u32), opis JSON, plik WebP. */
function unpackPreview(buffer: ArrayBuffer): PreviewResult {
  const length = new DataView(buffer).getUint32(0, true)
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as EncodeInfo
  return { ...info, data: new Uint8Array(buffer, 4 + length) }
}

/** `listen` zwraca funkcję odłączającą dopiero po chwili, a React potrzebuje jej od razu. */
function subscribe(listening: Promise<() => void>): () => void {
  return () => void listening.then((stop) => stop())
}

export const api: Api = {
  addPaths: (paths) => call('add_images', { paths }),
  pickImages: () => call('pick_images'),
  removeImages: (ids) => call('remove_images', { ids }),
  getOutputDir: () => call('get_output_dir'),
  chooseOutputDir: () => call('choose_output_dir'),
  openOutputDir: () => call('open_output_dir'),
  revealOutput: (id) => call('reveal_output', { id }),
  preview: async (item, settings) => {
    const result = await call<ArrayBuffer>('preview', { item, settings })
    return result.ok ? { ok: true, value: unpackPreview(result.value) } : result
  },
  convert: (items, settings) => call('convert', { items, settings }),
  cancelConvert: () => call('cancel_convert'),
  onConvertEvent: (listener) =>
    subscribe(listen<ConvertEvent>('convert:event', (event) => listener(event.payload))),
  onFileDrag: (listener) =>
    subscribe(
      getCurrentWebview().onDragDropEvent(({ payload }) => {
        if (payload.type === 'drop') listener({ over: false, paths: payload.paths })
        else listener({ over: payload.type !== 'leave', paths: [] })
      })
    )
}
