import { DocCursors, readPoint, locatePoint } from './doc-cursors'
import { textAnchors, type TextOp } from './lib/doc-sequence'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Pilcrow,
  Heading1,
  Heading2,
  Heading3,
  Quote,
  Code2,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Table2,
  Undo2,
  Redo2,
  Rows3,
  Columns3,
} from 'lucide-react'
import { cleanDocumentHtml } from './lib/documents'

const toolGroups = [
  [
    ['Normal text', Pilcrow, 'p'],
    ['Heading 1', Heading1, 'h1'],
    ['Heading 2', Heading2, 'h2'],
    ['Heading 3', Heading3, 'h3'],
  ],
  [
    ['Bold', Bold, 'bold'],
    ['Italic', Italic, 'italic'],
    ['Underline', Underline, 'underline'],
  ],
  [
    ['Bulleted list', List, 'insertUnorderedList'],
    ['Numbered list', ListOrdered, 'insertOrderedList'],
    ['Quote', Quote, 'blockquote'],
    ['Code block', Code2, 'pre'],
  ],
  [
    ['Insert table', Table2, 'insertTable'],
    ['Add row', Rows3, 'addRow'],
    ['Add column', Columns3, 'addColumn'],
  ],
  [
    ['Undo', Undo2, 'undo'],
    ['Redo', Redo2, 'redo'],
  ],
] as const
const blockTools = toolGroups
  .flat()
  .filter(([, , action]) =>
    [
      'h1',
      'h2',
      'h3',
      'insertUnorderedList',
      'insertOrderedList',
      'blockquote',
      'pre',
      'insertTable',
    ].includes(action),
  )
const contextual = (action: string) => action === 'addRow' || action === 'addColumn'
const toggleable = (action: string) =>
  !contextual(action) && !['undo', 'redo', 'insertTable'].includes(action)

export function DocumentEditor({
  html,
  change,
  ops,
  section,
  active,
}: {
  html: string
  change: (html: string) => void
  ops: TextOp[]
  section: string
  active: boolean
}) {
  const anchors = useMemo(() => textAnchors(ops), [ops])
  const previous = useRef(anchors)
  const body = useRef<HTMLDivElement>(null)
  const [slash, setSlash] = useState<string | null>(null)
  const [choice, setChoice] = useState(0)
  const [outline, setOutline] = useState<string[]>([])
  const refreshOutline = () => {
    setOutline(
      Array.from(
        body.current!.querySelectorAll('h1,h2,h3'),
        (h) => h.textContent || 'Untitled heading',
      ),
    )
  }
  const last = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (html !== last.current) {
      const el = body.current!
      const selection = window.getSelection()
      const inside =
        selection?.anchorNode &&
        selection.focusNode &&
        el.contains(selection.anchorNode) &&
        el.contains(selection.focusNode)
      const start =
        inside && readPoint(el, selection.anchorNode!, selection.anchorOffset, previous.current)
      const end =
        inside && readPoint(el, selection.focusNode!, selection.focusOffset, previous.current)
      el.innerHTML = cleanDocumentHtml(html)
      if (start && end) {
        const a = locatePoint(el, start, anchors),
          b = locatePoint(el, end, anchors)
        selection!.setBaseAndExtent(
          a.startContainer,
          a.startOffset,
          b.startContainer,
          b.startOffset,
        )
      }
      last.current = html
      refreshOutline()
    }
    previous.current = anchors
  }, [html, anchors])
  const sync = () => {
    const clean = cleanDocumentHtml(body.current!.innerHTML)
    if (last.current !== clean) {
      last.current = clean
      change(clean)
    }
    refreshOutline()
    const selection = window.getSelection()
    const node = selection?.anchorNode
    const line = node?.parentElement?.closest('p,div,li')
    const match =
      node?.nodeType === Node.TEXT_NODE &&
      selection?.isCollapsed &&
      selection.anchorOffset === node.textContent?.length &&
      line?.textContent === node.textContent
        ? /^\/([a-z0-9 ]*)$/i.exec(node.textContent || '')
        : null
    setSlash(match?.[1] ?? null)
    setChoice(0)
  }
  const bookmark = useRef<Range | null>(null)
  const focusText = () => {
    const el = body.current!
    const range = bookmark.current
    if (document.activeElement !== el && range && el.contains(range.commonAncestorContainer)) {
      el.focus()
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    } else el.focus()
  }
  const command = (name: string, value?: string) => {
    focusText()
    document.execCommand(name, false, value)
    sync()
  }
  const table = () => {
    const existing = new Set(body.current!.querySelectorAll('table'))
    command(
      'insertHTML',
      '<table><tbody><tr><th><br></th><th><br></th></tr><tr><td><br></td><td><br></td></tr></tbody></table><p><br></p>',
    )
    const inserted = Array.from(body.current!.querySelectorAll('table')).find(
      (t) => !existing.has(t),
    )
    const first = inserted?.rows[0]?.cells[0]
    if (first) window.getSelection()?.collapse(first, 0)
  }
  const extend = (row: boolean) => {
    focusText()
    const anchor = window.getSelection()?.anchorNode
    const cell = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('td,th')
    const grid = cell?.closest('table')
    if (!grid || !body.current?.contains(grid)) return
    if (row) {
      const next = grid.insertRow()
      for (let i = 0; i < grid.rows[0].cells.length; i++)
        next.insertCell().append(document.createElement('br'))
    } else {
      for (const r of grid.rows) {
        const cell = document.createElement(r.cells[0]?.tagName === 'TH' ? 'th' : 'td')
        cell.append(document.createElement('br'))
        r.append(cell)
      }
    }
    sync()
  }
  const matches = blockTools.filter(
    ([label]) => slash !== null && label.toLowerCase().includes(slash.toLowerCase()),
  )
  const insertBlock = (action: string) => {
    const sel = window.getSelection()
    const node = sel?.anchorNode
    if (!sel || !node || !body.current?.contains(node) || node.textContent !== '/' + slash)
      return setSlash(null)
    sel.setBaseAndExtent(node, 0, node, node.textContent.length)
    command('delete')
    applyTool(action, false)
    setSlash(null)
  }
  const [format, setFormat] = useState<string[]>([])
  const readFormat = () => {
    const node = window.getSelection()?.anchorNode
    if (!node || !body.current?.contains(node)) return
    const el = node instanceof Element ? node : node.parentElement
    const block = el?.closest('h1,h2,h3,pre,blockquote,li')
    const selection = window.getSelection()
    if (selection?.rangeCount) bookmark.current = selection.getRangeAt(0).cloneRange()
    const states = [
      'bold',
      'italic',
      'underline',
      'insertOrderedList',
      'insertUnorderedList',
    ].filter((name) => document.queryCommandState?.(name))
    setFormat([
      ...states,
      block?.tagName.toLowerCase() || 'p',
      ...(el?.closest('td,th') ? ['table'] : []),
    ])
  }
  useEffect(() => {
    if (!active) return
    document.addEventListener('selectionchange', readFormat)
    return () => document.removeEventListener('selectionchange', readFormat)
  }, [active])
  const normal = () => {
    focusText()
    for (const list of ['insertOrderedList', 'insertUnorderedList']) {
      if (document.queryCommandState(list)) document.execCommand(list)
    }
    document.execCommand('formatBlock', false, 'p')
    document.execCommand('removeFormat')
    if (window.getSelection()?.isCollapsed) {
      for (const mark of ['bold', 'italic', 'underline']) {
        if (document.queryCommandState(mark)) document.execCommand(mark)
      }
    }
    sync()
  }
  const applyTool = (action: string, toggle = true) => {
    if (action === 'p') normal()
    else if (action === 'insertTable') table()
    else if (contextual(action)) extend(action === 'addRow')
    else if (['h1', 'h2', 'h3', 'blockquote', 'pre'].includes(action)) {
      if (toggle && format.includes(action)) normal()
      else command('formatBlock', action)
    } else command(action)
    readFormat()
  }
  return (
    <>
      <div className="doc-toolbar" role="toolbar" aria-label="Text formatting">
        {toolGroups.map((group, i) => (
          <div className="doc-tool-group" key={i}>
            {group
              .filter(([, , action]) => !contextual(action) || format.includes('table'))
              .map(([label, Icon, state]) => (
                <button
                  className="dv-iconbtn"
                  key={label}
                  aria-label={label}
                  title={label}
                  data-active={!!state && format.includes(state)}
                  aria-pressed={toggleable(state) ? format.includes(state) : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    applyTool(state)
                  }}
                >
                  <Icon size={17} />
                  {label === 'Normal text' && <span>Text</span>}
                </button>
              ))}
          </div>
        ))}
        {outline.length > 0 && (
          <select
            className="dv-input"
            aria-label="Jump to heading"
            value=""
            onChange={(e) =>
              body.current
                ?.querySelectorAll('h1,h2,h3')
                [Number(e.target.value)]?.scrollIntoView({ block: 'center' })
            }
          >
            <option disabled value="">
              Outline
            </option>
            {outline.map((label, i) => (
              <option key={i} value={i}>
                {label}
              </option>
            ))}
          </select>
        )}
      </div>
      {matches.length > 0 && (
        <div className="doc-block-menu" role="listbox" aria-label="Insert block">
          {matches.map(([label, , action], i) => (
            <button
              role="option"
              aria-selected={i === choice}
              key={label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertBlock(action)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="doc-paper-scroll">
        <div className="doc-sheet">
          <div
            className="doc-paper"
            role="textbox"
            aria-label="Document content"
            aria-multiline
            contentEditable
            suppressContentEditableWarning
            ref={body}
            onInput={sync}
            onClick={() => setSlash(null)}
            onBlur={() => setSlash(null)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (!matches.length) {
                const nodeAtCaret = window.getSelection()?.focusNode
                const cell = (
                  nodeAtCaret instanceof Element ? nodeAtCaret : nodeAtCaret?.parentElement
                )?.closest('td,th')
                if (cell && e.key === 'Escape') {
                  const grid = cell.closest('table')!
                  let next = grid.nextElementSibling
                  if (!next?.matches('p,div')) {
                    next = document.createElement('p')
                    next.append(document.createElement('br'))
                    grid.after(next)
                    sync()
                  }
                  e.preventDefault()
                  window.getSelection()?.collapse(next, 0)
                  return
                }
                if (cell && e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                  const grid = cell.closest('table')!
                  const cells = Array.from(grid.querySelectorAll('td,th'))
                  const next = cells[cells.indexOf(cell) + (e.shiftKey ? -1 : 1)]
                  if (next) {
                    e.preventDefault()
                    window.getSelection()?.collapse(next, 0)
                  } else if (!e.shiftKey) {
                    e.preventDefault()
                    extend(true)
                    window.getSelection()?.collapse(grid.rows[grid.rows.length - 1].cells[0], 0)
                  }
                  return
                }
                if (e.key !== 'Enter' || e.shiftKey || e.altKey) return
                const sel = window.getSelection()
                if (!sel?.isCollapsed || !sel.rangeCount) return
                const node = sel.anchorNode
                const el = node instanceof Element ? node : node?.parentElement
                const block = el?.closest('h1,h2,h3,blockquote,pre')
                if (!block || !body.current?.contains(block)) return
                const tail = sel.getRangeAt(0).cloneRange()
                tail.setEnd(block, block.childNodes.length)
                if (tail.toString()) return
                e.preventDefault()
                const paragraph = document.createElement('p')
                paragraph.append(document.createElement('br'))
                block.after(paragraph)
                sel.collapse(paragraph, 0)
                sync()
                readFormat()
                return
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                setSlash(null)
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                insertBlock(matches[choice][2])
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                setChoice(
                  (choice + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length,
                )
              }
            }}
            onDrop={(e) => e.preventDefault()}
            onPaste={(e) => {
              e.preventDefault()
              const markup = e.clipboardData.getData('text/html')
              if (markup) command('insertHTML', cleanDocumentHtml(markup))
              else command('insertText', e.clipboardData.getData('text/plain'))
            }}
          />
          <DocCursors body={body} section={section} anchors={anchors} active={active} />
        </div>
      </div>
    </>
  )
}
