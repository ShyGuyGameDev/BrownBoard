// Replicated growable array. Insertions name an immutable predecessor. Deletions name
// individual tokens, so neither concurrent typing nor an out-of-order delivery loses text.
import { z } from 'zod'

export const opSchema = z.object({
  id: z.string(),
  clock: z.number().int().nonnegative(),
  after: z.string(),
  insert: z.string(),
  remove: z.array(z.string()),
})
export type TextOp = z.infer<typeof opSchema>
type Token = { id: string; value: string }
const tokens = (html: string) =>
  html.match(/<[a-z/][^>]*>|&(?:#\d+|#x[\da-f]+|[a-z]+);|[\s\S]/giu) ?? []
export const baseOps = (html: string): TextOp[] =>
  html ? [{ id: 'base', clock: 0, after: '', insert: html, remove: [] }] : []
export function unionOps(a: TextOp[], b: TextOp[]) {
  const entries = new Map(a.map((op) => [op.id, op]))
  for (const op of b) if (!entries.has(op.id)) entries.set(op.id, op)
  return [...entries.values()]
}
export function visibleTokens(ops: TextOp[]): Token[] {
  const children = new Map<string, Token[]>()
  const deleted = new Set<string>()
  // New insertions at the same anchor precede the old continuation. UUID breaks clock ties.
  for (const op of unionOps([], ops).sort((a, b) => a.clock - b.clock || (a.id < b.id ? -1 : 1))) {
    let after = op.after
    tokens(op.insert).forEach((value, i) => {
      const token = { id: op.id + '.' + i, value }
      const siblings = children.get(after)
      if (siblings) siblings.push(token)
      else children.set(after, [token])
      after = token.id
    })
    for (const id of op.remove) deleted.add(id)
  }
  const stack = [...(children.get('') ?? [])]
  const result: Token[] = []
  while (stack.length) {
    const current = stack.pop()!
    if (!deleted.has(current.id)) result.push(current)
    for (const child of children.get(current.id) ?? []) stack.push(child)
  }
  return result
}
export const renderOps = (ops: TextOp[]) =>
  visibleTokens(ops)
    .map((t) => t.value)
    .join('')

export function editSequence(ops: TextOp[], html: string): TextOp[] {
  const before = visibleTokens(ops)
  const after = tokens(html)
  let start = 0
  while (start < before.length && before[start].value === after[start]) start++
  let oldEnd = before.length,
    newEnd = after.length
  while (oldEnd > start && newEnd > start && before[oldEnd - 1].value === after[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  if (start === oldEnd && start === newEnd) return []
  const result: TextOp[] = []
  const clock = ops.reduce((n, op) => Math.max(n, op.clock), 0) + 1
  const splice = (i: number, j: number, x: number, y: number) => {
    if (i === j && x === y) return
    result.push({
      id: crypto.randomUUID(),
      clock,
      after: before[i - 1]?.id ?? '',
      insert: after.slice(x, y).join(''),
      remove: before.slice(i, j).map((t) => t.id),
    })
  }
  // Format commands wrap existing words. Keep the character IDs so concurrent typing and
  // remote cursors stay inside those words when a paragraph becomes a heading or list.
  let i = start,
    x = start,
    from = i,
    newFrom = x
  while (i < oldEnd && x < newEnd) {
    if (before[i].value === after[x]) {
      splice(from, i, newFrom, x)
      from = ++i
      newFrom = ++x
    } else if (before[i].value.startsWith('<')) i++
    else if (after[x].startsWith('<')) x++
    else break
  }
  splice(from, oldEnd, newFrom, newEnd)
  return result
}

// Positions use character tokens, so typing before a collaborator moves their cursor with the text.
export function textAnchors(ops: TextOp[]) {
  const ids: string[] = []
  for (const token of visibleTokens(ops)) {
    if (token.value.startsWith('<') && token.value.endsWith('>')) continue
    const width = token.value.startsWith('&') ? 1 : token.value.length
    for (let i = 0; i < width; i++) ids.push(token.id)
  }
  return ids
}
