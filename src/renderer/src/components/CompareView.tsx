import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import type { Rect } from '@shared/types'
import { mediaUrl, type Item } from '../lib'
import type { Preview } from '../usePreview'
import { fitInside, useElementSize } from '../useElementSize'

interface Props {
  item: Item
  crop: Rect
  preview: Preview
}

export function CompareView({ item, crop, preview }: Props) {
  const [stageRef, stage] = useElementSize<HTMLDivElement>()
  const [split, setSplit] = useState(50)
  const { result, url, loading, error } = preview

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div ref={stageRef} className="relative min-h-0 flex-1">
        {error && (
          <p role="alert" className="absolute inset-0 m-auto h-fit max-w-sm text-center text-danger">
            {error}
          </p>
        )}
        {!error && result && url && (
          <div
            className="checker absolute inset-0 m-auto overflow-hidden"
            style={fitInside(stage, result)}
          >
            <img src={url} alt={`After conversion: ${item.name}`} draggable={false} className="size-full" />
            <div
              className="checker absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
            >
              <img
                src={mediaUrl(item.id, 'preview')}
                alt={`Before conversion: ${item.name}`}
                draggable={false}
                className="absolute max-w-none"
                style={{
                  width: `${100 / crop.width}%`,
                  height: `${100 / crop.height}%`,
                  left: `${(-crop.x / crop.width) * 100}%`,
                  top: `${(-crop.y / crop.height) * 100}%`
                }}
              />
            </div>
            <div
              aria-hidden
              className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_4px_rgb(0_0_0/0.6)]"
              style={{ left: `${split}%` }}
            />
            <span className="absolute top-2 left-2 rounded-md bg-black/70 px-2 py-0.5 text-xs text-white">
              Before
            </span>
            <span className="absolute top-2 right-2 rounded-md bg-black/70 px-2 py-0.5 text-xs text-white">
              After
            </span>
          </div>
        )}
        {loading && (
          <LoaderCircle
            aria-label="Preparing preview"
            className="absolute inset-0 m-auto size-8 animate-spin rounded-full bg-black/60 p-1.5 text-white"
          />
        )}
      </div>

      <div className="mx-auto flex h-8 items-center gap-3 text-muted">
        <label htmlFor="split" className="whitespace-nowrap">Before and after split</label>
        <input
          id="split"
          type="range"
          min={0}
          max={100}
          value={split}
          aria-valuetext={`${split}% before`}
          onChange={(event) => setSplit(Number(event.target.value))}
          className="w-44"
        />
      </div>
    </div>
  )
}
