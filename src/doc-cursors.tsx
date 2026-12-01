import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { useRoom } from './lib/room-context'
import { cleanHexColor } from './lib/sanitize'
import { z } from 'zod'

const pointSchema = z.object({
  anchor: z.string(),
  offset: z.number().int().nonnegative(),
  path: z.array(z.number().int().nonnegative()).max(100),
  local: z.number().int().nonnegative(),
})
const cursorSchema = z.object({
  peer: z.string(),
  section: z.string(),
  point: pointSchema.nullable(),
})
type Point = z.infer<typeof pointSchema>

export function readPoint(body: HTMLElement, node: Node, local: number, anchors: string[]): Point {
  const range = document.createRange()
  range.selectNodeContents(body)
  range.setEnd(node, local)
  const offset = range.toString().length
  const path = []
  let child = node
  while (child !== body && child.parentNode) {
    path.unshift(Array.prototype.indexOf.call(child.parentNode.childNodes, child))
    child = child.parentNode
  }
  return { offset, anchor: anchors[offset - 1] ?? '', path, local }
}

export function locatePoint(body: HTMLElement, p: Point, anchors: string[]): Range {
  const idx = p.anchor ? anchors.lastIndexOf(p.anchor) : -1
  let offset = idx >= 0 ? idx + 1 : p.offset
  const range = document.createRange()
  // Preserve the precise line/cell when multiple DOM positions share a text offset.
  let target: Node | undefined = body
  for (const step of p.path) target = target?.childNodes[step]
  if (
    target &&
    p.local <= (target.nodeType === 3 ? target.textContent!.length : target.childNodes.length)
  ) {
    range.selectNodeContents(body)
    range.setEnd(target, p.local)
    if (range.toString().length === offset) {
      range.collapse(false)
      return range
    }
  }
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    if (offset <= node.textContent!.length) {
      range.setStart(node, offset)
      range.collapse(true)
      return range
    }
    offset -= node.textContent!.length
  }
  range.selectNodeContents(body)
  range.collapse(false)
  return range
}

export function DocCursors({
  body,
  section,
  anchors,
  active,
}: {
  body: RefObject<HTMLDivElement | null>
  section: string
  anchors: string[]
  active: boolean
}) {
  const { me, peers, on, send } = useRoom()
  const [positions, setPositions] = useState<Record<string, { point: Point; time: number }>>({})
  const [marks, setMarks] = useState<
    { id: string; x: number; y: number; height: number; name: string; color: string }[]
  >([])
  const [layout, refresh] = useState(0)
  useEffect(() => {
    if (!active) return
    const off = on('docs:cursor', (payload) => {
      const parsed = cursorSchema.safeParse(payload)
      if (!parsed.success || parsed.data.section !== section) return
      const { peer, point } = parsed.data
      setPositions((old) => {
        const next = { ...old }
        if (point) next[peer] = { point, time: Date.now() }
        else delete next[peer]
        return next
      })
    })
    const resize = () => refresh((n) => n + 1)
    window.addEventListener('resize', resize)
    const tick = setInterval(resize, 4000)
    return () => {
      off()
      clearInterval(tick)
      window.removeEventListener('resize', resize)
      send('docs:cursor', { peer: me.id, section, point: null })
    }
  }, [on, send, section, active, me.id])
  useEffect(() => {
    if (!active) return
    const publish = () => {
      const selection = window.getSelection()
      const el = body.current
      const point =
        el &&
        document.activeElement === el &&
        selection?.focusNode &&
        el.contains(selection.focusNode)
          ? readPoint(el, selection.focusNode, selection.focusOffset, anchors)
          : null
      send('docs:cursor', { peer: me.id, section, point })
    }
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(publish)
    }
    schedule()
    document.addEventListener('selectionchange', schedule)
    window.addEventListener('blur', schedule)
    const heartbeat = setInterval(publish, 5000)
    return () => {
      cancelAnimationFrame(frame)
      clearInterval(heartbeat)
      document.removeEventListener('selectionchange', schedule)
      window.removeEventListener('blur', schedule)
    }
  }, [body, section, anchors, active, me.id, send])
  useLayoutEffect(() => {
    const el = body.current
    if (!el || !active) return
    const parent = el.parentElement!.getBoundingClientRect()
    setMarks(
      peers.flatMap((peer) => {
        const pos = positions[peer.id]
        if (!pos || Date.now() - pos.time > 16000) return []
        const range = locatePoint(el, pos.point, anchors)
        let rect = range.getBoundingClientRect()
        if (!rect.height) {
          const n = range.startContainer
          const element = n instanceof Element ? n : n.parentElement
          if (!element) return []
          rect = element.getBoundingClientRect()
        }
        return [
          {
            id: peer.id,
            name: peer.name,
            color: cleanHexColor(peer.color, '#6677cc'),
            x: rect.left - parent.left,
            y: rect.top - parent.top,
            height: Math.min(42, rect.height || 20),
          },
        ]
      }),
    )
  }, [active, anchors, body, layout, peers, positions])
  return (
    active &&
    marks.map((m) => (
      <div
        aria-hidden="true"
        className="doc-remote-cursor"
        key={m.id}
        style={{ left: m.x, top: m.y, height: m.height, borderColor: m.color }}
      >
        <span style={{ backgroundColor: m.color }}>{m.name}</span>
      </div>
    ))
  )
}
