import { expect, it } from 'vitest'
import { baseOps, editSequence, renderOps, textAnchors, unionOps } from './doc-sequence'
import { locatePoint, readPoint } from '../doc-cursors'

it('converges for overlapping deletes, duplicate delivery, and inserts arriving before their parent', () => {
  const base = baseOps('abc')
  const first = editSequence(base, 'ac')
  const second = editSequence(base, 'abXc')
  const later = editSequence(unionOps(base, second), 'abXYc')
  const together = unionOps([...base, ...first], [...later, ...second])
  expect(renderOps(together)).toBe('aXYc')
  expect(renderOps([...together.reverse(), ...first, ...second])).toBe('aXYc')
})

it('keeps the caret anchored to its word when another user inserts before it', () => {
  const body = document.createElement('div')
  body.innerHTML = '<p>Blue fox</p>'
  const base = baseOps(body.innerHTML)
  const position = readPoint(body, body.firstChild!.firstChild!, 4, textAnchors(base))
  const updated = unionOps(base, editSequence(base, '<p>A Blue fox</p>'))
  body.innerHTML = renderOps(updated)
  const cursor = locatePoint(body, position, textAnchors(updated))
  expect(cursor.startContainer.textContent).toBe('A Blue fox')
  expect(cursor.startOffset).toBe(6)
})
