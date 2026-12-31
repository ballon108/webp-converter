import { useLayoutEffect, useRef, useState } from 'react'

/** Rozmiar wnętrza elementu, aktualizowany przy każdej zmianie układu. */
export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return [ref, size] as const
}

/** Największy rozmiar o danych proporcjach mieszczący się w polu, bez powiększania ponad oryginał. */
export function fitInside(
  box: { width: number; height: number },
  content: { width: number; height: number }
) {
  const scale = Math.min(box.width / content.width, box.height / content.height, 1)
  return { width: content.width * scale, height: content.height * scale }
}
