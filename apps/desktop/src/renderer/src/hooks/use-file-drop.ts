import { useRef, useState } from 'react'
import { droppedPaths, hasFiles } from '@/lib/file-drop'

interface FileDropHandlers {
  onDragEnter: React.DragEventHandler
  onDragOver: React.DragEventHandler
  onDragLeave: React.DragEventHandler
  onDrop: React.DragEventHandler
}

/**
 * A drop zone for files from disk. Spread `handlers` on the zone; `dragging` is true while files
 * are held over it. Only drags that carry files are accepted, and only while `enabled`.
 */
export function useFileDrop(
  onFiles: (paths: string[]) => void,
  enabled = true
): { dragging: boolean; handlers: FileDropHandlers } {
  const [dragging, setDragging] = useState(false)
  // dragenter/dragleave fire for every child crossed; count them so the overlay doesn't flicker.
  const depth = useRef(0)

  const accepts = (e: React.DragEvent): boolean => enabled && hasFiles(e.dataTransfer)

  const handlers: FileDropHandlers = {
    onDragEnter: (e) => {
      if (!accepts(e)) return
      e.preventDefault()
      depth.current++
      setDragging(true)
    },
    onDragOver: (e) => {
      if (!accepts(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (e) => {
      if (!accepts(e)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setDragging(false)
    },
    onDrop: (e) => {
      depth.current = 0
      setDragging(false)
      if (!accepts(e)) return
      e.preventDefault()
      const paths = droppedPaths(e.dataTransfer)
      if (paths.length > 0) onFiles(paths)
    }
  }

  return { dragging, handlers }
}
