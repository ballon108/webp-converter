import { useEffect, useState } from 'react'
import type { ConvertItem, EncodeInfo, Settings } from '@shared/types'

export interface Preview {
  result: EncodeInfo | null
  url: string | null
  loading: boolean
  error: string | null
}

const EMPTY: Preview = { result: null, url: null, loading: false, error: null }

/** Podgląd po konwersji, liczony po krótkiej przerwie od ostatniej zmiany. */
export function usePreview(item: ConvertItem | null, settings: Settings, enabled: boolean) {
  const [preview, setPreview] = useState<Preview & { id: string | null }>({ ...EMPTY, id: null })
  const id = item?.id ?? null
  const key = item && enabled ? JSON.stringify([item, settings]) : null

  useEffect(() => {
    if (!key) return
    const [current, currentSettings] = JSON.parse(key) as [ConvertItem, Settings]
    const itemId = current.id
    let active = true
    setPreview((p) => (p.id === itemId ? { ...p, loading: true } : { ...EMPTY, id: itemId, loading: true }))
    const timer = setTimeout(async () => {
      const response = await window.api.preview(current, currentSettings)
      if (!active) return
      if (!response.ok) {
        setPreview({ ...EMPTY, id: itemId, error: response.message })
        return
      }
      const { data, ...result } = response.value
      const url = URL.createObjectURL(new Blob([data], { type: 'image/webp' }))
      setPreview({ id: itemId, result, url, loading: false, error: null })
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [key])

  const { url } = preview
  useEffect(() => (url ? () => URL.revokeObjectURL(url) : undefined), [url])

  return key && preview.id === id ? preview : EMPTY
}
