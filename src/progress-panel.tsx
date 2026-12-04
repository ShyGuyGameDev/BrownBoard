import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ChartNoAxesColumn, Check, ChevronDown, ChevronRight, Circle, Download, X } from 'lucide-react'
import { supabase } from './lib/supabase'
import { useRoom } from './lib/room-context'
import { colorFor } from './lib/room-links'
import { describeActivity, dueLabel, type ActivityNames } from './lib/cards'
import { saveBlob } from './lib/files'
import {
  cardsCsv,
  isOverdue,
  summarize,
  type ProgressCard,
  type ProgressEvent,
  type ProgressPerson,
} from './lib/progress'
import { fullDate, relative } from './lib/time'
import { Avatar } from './avatar'

const DAY = 86_400_000
/** Rows read per table; older history past this is left out (and the panel says so). */
const LIMIT = 500
const FEED_PAGE = 25

const RANGES = [
  { key: '7', label: '7 days', days: 7 },
  { key: '30', label: '30 days', days: 30 },
  { key: 'all', label: 'All time', days: null },
] as const
type RangeKey = (typeof RANGES)[number]['key']

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** The room's history in the period (activity log and comments), newest first. */
async function fetchEvents(roomId: string, days: number | null) {
  const since = days ? new Date(Date.now() - days * DAY).toISOString() : null
  let activity = supabase
    .from('task_activity')
    .select('id, task_id, actor_id, actor_name, kind, detail, created_at')
    .eq('room_id', roomId)
  let comments = supabase
    .from('task_comments')
    .select('id, task_id, author_id, author_name, body, created_at')
    .eq('room_id', roomId)
  if (since) {
    activity = activity.gte('created_at', since)
    comments = comments.gte('created_at', since)
  }
  const [a, c] = await Promise.all([
    activity.order('created_at', { ascending: false }).limit(LIMIT),
    comments.order('created_at', { ascending: false }).limit(LIMIT),
  ])
  if (a.error || c.error) throw new Error((a.error ?? c.error)!.message)
  const events: ProgressEvent[] = [
    ...(a.data ?? []).map((r) => ({
      id: `a${r.id}`,
      taskId: String(r.task_id),
      actorId: str(r.actor_id) || null,
      actorName: str(r.actor_name) || 'Someone',
      kind: String(r.kind),
      detail: r.detail && typeof r.detail === 'object' ? (r.detail as Record<string, unknown>) : {},
      body: '',
      at: String(r.created_at),
    })),
    ...(c.data ?? []).map((r) => ({
      id: `c${r.id}`,
      taskId: String(r.task_id),
      actorId: str(r.author_id) || null,
      actorName: str(r.author_name) || 'Someone',
      kind: 'comment',
      detail: {},
      body: str(r.body),
      at: String(r.created_at),
    })),
  ].sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0))
  return { events, cut: (a.data?.length ?? 0) >= LIMIT || (c.data?.length ?? 0) >= LIMIT }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Progress: who is on which cards, what's done, and what changed lately, for a teacher or lead
 * checking in on a room. Read-only; opened from the "x of y done" count in the board toolbar.
 */
export const ProgressPanel: React.FC<{
  cards: ProgressCard[]
  /** Archived cards' titles, so their history still reads well. */
  archivedTitles: Map<string, string>
  people: ProgressPerson[]
  names: ActivityNames
  onOpenCard: (id: string) => void
  onClose: () => void
}> = ({ cards, archivedTitles, people, names, onOpenCard, onClose }) => {
  const { roomId, roomName, on } = useRoom()
  const [range, setRange] = useState<RangeKey>('7')
  const days = RANGES.find((r) => r.key === range)!.days
  const [data, setData] = useState<{
    key: string
    events: ProgressEvent[]
    cut: boolean
    error: string | null
  } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [shown, setShown] = useState(FEED_PAGE)

  // State is set after the fetch, never synchronously inside the effect below.
  const load = useCallback(
    () =>
      fetchEvents(roomId, days).then(
        ({ events, cut }) => setData({ key: range, events, cut, error: null }),
        (e: unknown) =>
          setData({
            key: range,
            events: [],
            cut: false,
            error: e instanceof Error ? e.message : 'Could not load recent changes',
          }),
      ),
    [roomId, days, range],
  )
  useEffect(() => {
    load()
    let timer = 0
    const off = on('board', () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(load, 400)
    })
    return () => {
      off()
      window.clearTimeout(timer)
    }
  }, [load, on])

  const loading = data?.key !== range
  const events = useMemo(() => (loading ? [] : (data?.events ?? [])), [loading, data])
  const { rows, totals } = useMemo(() => summarize(people, cards, events), [people, cards, events])
  const cardsById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards])
  const avatars = useMemo(() => new Map(people.map((p) => [p.id, p.avatarUrl])), [people])
  const feed = selected ? events.filter((e) => e.actorId === selected) : events
  const selectedName = rows.find((r) => r.person.id === selected)?.person.name
  const periodText = days ? `in the last ${days} days` : 'so far'

  const exportCsv = () => {
    const base = roomName.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() || 'Room'
    saveBlob(new Blob([cardsCsv(cards, people)], { type: 'text/csv;charset=utf-8' }), `${base} cards.csv`)
  }

  const cardTitle = (id: string) => cardsById.get(id)?.title ?? archivedTitles.get(id) ?? 'A card'

  return (
    <div
      className="dv-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <section
        className="dv-floating dv-modal dv-progress"
        role="dialog"
        aria-modal="true"
        aria-labelledby="progress-title"
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="progress-title" className="m-0 flex items-center gap-2 text-lg font-semibold">
              <ChartNoAxesColumn size={17} />
              Progress
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--dv-muted)' }}>
              Who's on which cards, what's finished, and what's changed. Anyone in this room can
              open this.
            </p>
          </div>
          <button className="dv-iconbtn" aria-label="Close progress" autoFocus onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="dv-seg" role="radiogroup" aria-label="Changes from">
            {RANGES.map((r) => (
              <button
                key={r.key}
                role="radio"
                aria-checked={range === r.key}
                data-active={range === r.key}
                onClick={() => {
                  setRange(r.key)
                  setShown(FEED_PAGE)
                }}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button
            className="dv-btn !h-8"
            disabled={cards.length === 0}
            title="Every card with its list, people, due date and whether it's done"
            onClick={exportCsv}
          >
            <Download size={13} />
            Download CSV
          </button>
        </div>

        {/* Room totals */}
        <div className="flex flex-col gap-2">
          <div
            className="dv-progress-bar"
            role="progressbar"
            aria-label="Cards done"
            aria-valuemin={0}
            aria-valuemax={totals.all}
            aria-valuenow={totals.done}
          >
            <span style={{ width: totals.all ? `${(totals.done / totals.all) * 100}%` : 0 }} />
          </div>
          <p className="m-0 text-sm" style={{ color: 'var(--dv-muted)' }}>
            <strong style={{ color: 'var(--dv-text)' }}>
              {totals.done} of {plural(totals.all, 'card')} done
            </strong>
            {totals.overdue > 0 && <> · <span className="dv-progress-late">{totals.overdue} overdue</span></>}
            {totals.unassigned > 0 && <> · {totals.unassigned} with no one on them</>}
          </p>
        </div>

        {/* People */}
        <div className="flex flex-col gap-2">
          <h3 className="dv-progress-head">People</h3>
          {rows.length === 0 ? (
            <p className="dv-progress-empty">
              No one to show yet. Once people join and put themselves on cards, you'll see their
              work here.
            </p>
          ) : (
            <ul className="dv-progress-people">
              {rows.map((r) => {
                const open = selected === r.person.id
                return (
                  <li key={r.person.id} data-open={open}>
                    <button
                      type="button"
                      className="dv-progress-person"
                      aria-expanded={open}
                      onClick={() => {
                        setSelected(open ? null : r.person.id)
                        setShown(FEED_PAGE)
                      }}
                    >
                      <Avatar
                        name={r.person.name}
                        color={colorFor(r.person.id)}
                        src={r.person.avatarUrl}
                        size={26}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.person.name}</span>
                        <span className="block truncate text-xs" style={{ color: 'var(--dv-muted)' }}>
                          {r.cards.length === 0
                            ? 'Not on any cards'
                            : `On ${plural(r.cards.length, 'card')} · ${r.done} done`}
                          {r.overdue > 0 && (
                            <>
                              {' · '}
                              <span className="dv-progress-late">{r.overdue} overdue</span>
                            </>
                          )}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-xs" style={{ color: 'var(--dv-muted)' }}>
                        <span className="block">
                          {loading ? '…' : plural(r.changes, 'change')}
                        </span>
                        <span className="block" title={r.lastAt ? fullDate(r.lastAt) : undefined}>
                          {loading ? '' : r.lastAt ? relative(r.lastAt) : 'none ' + periodText}
                        </span>
                      </span>
                      {open ? (
                        <ChevronDown size={14} style={{ color: 'var(--dv-muted)' }} />
                      ) : (
                        <ChevronRight size={14} style={{ color: 'var(--dv-muted)' }} />
                      )}
                    </button>
                    {open && r.cards.length > 0 && (
                      <ul className="dv-progress-cards">
                        {r.cards.map((c) => (
                          <li key={c.id}>
                            <button type="button" onClick={() => onOpenCard(c.id)}>
                              {c.done ? (
                                <Check size={13} style={{ color: 'var(--dv-success)' }} aria-label="Done" />
                              ) : (
                                <Circle size={13} style={{ color: 'var(--dv-muted)' }} aria-label="Not done" />
                              )}
                              <span className="min-w-0 flex-1 truncate" data-done={c.done}>
                                {c.title}
                              </span>
                              <span className="shrink-0 text-xs" style={{ color: 'var(--dv-muted)' }}>
                                {c.listName}
                                {c.dueDate && !c.done && (
                                  <>
                                    {' · '}
                                    <span className={isOverdue(c) ? 'dv-progress-late' : undefined}>
                                      {dueLabel(c.dueDate)}
                                    </span>
                                  </>
                                )}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* Recent changes */}
        <div className="flex flex-col gap-2">
          <h3 className="dv-progress-head flex items-center gap-2">
            {selectedName ? `Changes by ${selectedName}` : 'Recent changes'}
            {selectedName && (
              <button
                type="button"
                className="dv-link text-xs"
                onClick={() => {
                  setSelected(null)
                  setShown(FEED_PAGE)
                }}
              >
                Show everyone
              </button>
            )}
          </h3>
          {data?.error && !loading ? (
            <p className="dv-progress-empty">Couldn't load recent changes. {data.error}</p>
          ) : loading ? (
            <p className="dv-progress-empty">Loading…</p>
          ) : feed.length === 0 ? (
            <p className="dv-progress-empty">No changes {periodText}.</p>
          ) : (
            <ul className="dv-progress-feed">
              {feed.slice(0, shown).map((e) => {
                const live = cardsById.has(e.taskId)
                return (
                  <li key={e.id}>
                    <Avatar
                      name={e.actorName}
                      color={colorFor(e.actorId ?? e.actorName)}
                      src={e.actorId ? avatars.get(e.actorId) : null}
                      size={20}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm">
                        <strong>{e.actorName}</strong>{' '}
                        {e.kind === 'comment' ? (
                          <>
                            commented: <span style={{ color: 'var(--dv-muted)' }}>“{e.body.length > 140 ? `${e.body.slice(0, 140)}…` : e.body}”</span>
                          </>
                        ) : (
                          describeActivity(e.kind, e.detail, names)
                        )}
                      </div>
                      <div className="truncate text-xs" style={{ color: 'var(--dv-muted)' }}>
                        {live ? (
                          <button type="button" className="dv-progress-cardlink" onClick={() => onOpenCard(e.taskId)}>
                            {cardTitle(e.taskId)}
                          </button>
                        ) : (
                          <span>{cardTitle(e.taskId)}{archivedTitles.has(e.taskId) && ' (archived)'}</span>
                        )}
                        {' · '}
                        <span title={fullDate(e.at)}>{relative(e.at)}</span>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {!loading && feed.length > shown && (
            <button type="button" className="dv-btn ghost self-center" onClick={() => setShown((n) => n + FEED_PAGE)}>
              Show more
            </button>
          )}
          {!loading && data?.cut && (
            <p className="m-0 text-xs" style={{ color: 'var(--dv-muted)' }}>
              Showing the most recent {LIMIT} changes and {LIMIT} comments {periodText}.
            </p>
          )}
        </div>

        <p className="m-0 text-xs" style={{ color: 'var(--dv-muted)' }}>
          Cards count as done when they match the board's done rule in Kanban settings.
        </p>
      </section>
    </div>
  )
}
