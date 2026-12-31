export type ResizeMode = 'crop' | 'fit'
export type CompressionMode = 'quality' | 'maxSize'

export interface Settings {
  mode: ResizeMode
  /** Wymiary docelowe w px. W trybie „fit” każde pole może być puste. */
  width: number | null
  height: number | null
  /** Czy powiększać zdjęcia mniejsze od podanego wymiaru. */
  enlarge: boolean
  compression: CompressionMode
  quality: number
  maxSizeKB: number
}

/** Położenie kadru: środek (0–1) i zbliżenie względem największego możliwego kadru. */
export interface Crop {
  cx: number
  cy: number
  zoom: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface ImageInfo {
  id: string
  name: string
  size: number
  width: number
  height: number
  animated: boolean
}

export interface AddResult {
  added: ImageInfo[]
  /** Nazwy plików, których nie udało się odczytać. */
  failed: string[]
}

export interface EncodeInfo {
  size: number
  width: number
  height: number
  quality: number
  /** false, gdy limitu wagi nie dało się spełnić nawet przy najniższej jakości. */
  limitMet: boolean
}

export interface PreviewResult extends EncodeInfo {
  data: Uint8Array<ArrayBuffer>
}

export interface ConvertItem {
  id: string
  /** Kadr w trybie „crop”. */
  crop: Crop
  /** Dowolny kadr w trybie „fit” w ułamkach obrazu. null oznacza całe zdjęcie. */
  area: Rect | null
}

export type ConvertEvent =
  | { id: string; status: 'processing' }
  | { id: string; status: 'done'; fileName: string; info: EncodeInfo }
  | { id: string; status: 'error'; message: string }

export interface ConvertSummary {
  done: number
  failed: number
  cancelled: boolean
}

export type Result<T> = { ok: true; value: T } | { ok: false; message: string }

export interface FileDrag {
  over: boolean
  paths: string[]
}

export interface Api {
  addPaths(paths: string[]): Promise<Result<AddResult>>
  pickImages(): Promise<Result<AddResult>>
  removeImages(ids: string[]): Promise<Result<null>>
  getOutputDir(): Promise<Result<string | null>>
  chooseOutputDir(): Promise<Result<string | null>>
  openOutputDir(): Promise<Result<null>>
  revealOutput(id: string): Promise<Result<null>>
  preview(item: ConvertItem, settings: Settings): Promise<Result<PreviewResult>>
  convert(items: ConvertItem[], settings: Settings): Promise<Result<ConvertSummary>>
  cancelConvert(): Promise<Result<null>>
  onConvertEvent(listener: (event: ConvertEvent) => void): () => void
  /** Pliki przeciągane nad oknem. `paths` jest niepuste dopiero po upuszczeniu. */
  onFileDrag(listener: (event: FileDrag) => void): () => void
}
