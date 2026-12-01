import { DocCursors, readPoint, locatePoint } from './doc-cursors'
import { textAnchors, type TextOp } from './lib/doc-sequence'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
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
  const command = (name: string, value?: string) => {
    body.current!.focus()
    document.execCommand(name, false, value)
    sync()
  }
  const table = () =>
    command(
      'insertHTML',
      '<table><tbody><tr><th><br></th><th><br></th></tr><tr><td><br></td><td><br></td></tr></tbody></table><p><br></p>',
    )
  const extend = (row: boolean) => {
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
  const blocks = [
    ['Heading 1', () => command('formatBlock', 'h1')],
    ['Heading 2', () => command('formatBlock', 'h2')],
    ['Heading 3', () => command('formatBlock', 'h3')],
    ['Bulleted list', () => command('insertUnorderedList')],
    ['Numbered list', () => command('insertOrderedList')],
    ['Quote', () => command('formatBlock', 'blockquote')],
    ['Code block', () => command('formatBlock', 'pre')],
    ['Table', table],
  ] as const
  const matches = blocks.filter(
    ([label]) => slash !== null && label.toLowerCase().includes(slash.toLowerCase()),
  )
  const insertBlock = (run: () => void) => {
    const sel = window.getSelection()
    const node = sel?.anchorNode
    if (!sel || !node || !body.current?.contains(node) || node.textContent !== '/' + slash)
      return setSlash(null)
    sel.setBaseAndExtent(node, 0, node, node.textContent.length)
    command('delete')
    run()
    setSlash(null)
  }
  const tools = [
    ['Bold', Bold, () => command('bold')],
    ['Italic', Italic, () => command('italic')],
    ['Underline', Underline, () => command('underline')],
    ['Bulleted list', List, () => command('insertUnorderedList')],
    ['Numbered list', ListOrdered, () => command('insertOrderedList')],
    ['Insert table', Table2, table],
    ['Add row to selected table', Rows3, () => extend(true)],
    ['Add column to selected table', Columns3, () => extend(false)],
    ['Undo', Undo2, () => command('undo')],
    ['Redo', Redo2, () => command('redo')],
  ] as const
  return (
    <>
      <div className="doc-toolbar" role="toolbar" aria-label="Text formatting">
        <select
          className="dv-input"
          aria-label="Paragraph style"
          value=""
          onChange={(e) => command('formatBlock', e.target.value)}
        >
          <option value="" disabled>
            Text style
          </option>
          {Object.entries({
            p: 'Paragraph',
            h1: 'Heading 1',
            h2: 'Heading 2',
            h3: 'Heading 3',
            blockquote: 'Quote',
            pre: 'Code block',
          }).map(([tag, label]) => (
            <option key={tag} value={tag}>
              {label}
            </option>
          ))}
        </select>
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
        {tools.map(([label, Icon, run]) => (
          <button
            key={label}
            className="dv-icon"
            title={label}
            aria-label={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={run}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
      {matches.length > 0 && (
        <div className="doc-block-menu" role="listbox" aria-label="Insert block">
          {matches.map(([label, run], i) => (
            <button
              role="option"
              aria-selected={i === choice}
              key={label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertBlock(run)}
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
              if (!matches.length || e.nativeEvent.isComposing) return
              if (e.key === 'Escape') {
                e.preventDefault()
                setSlash(null)
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                insertBlock(matches[choice][1])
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
