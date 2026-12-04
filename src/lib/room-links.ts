import { hslToHex } from './highlight'

/** Accepts a full share link, a Chromatic desktop link, or a bare room code. */
export const parseRoomId = (input: string): string | null => {
  const m = input
    .trim()
    .match(
      /(?:#\/r\/|(?:chromatic|brownboard|devboard):\/\/(?:join|r)\/|^)([A-Za-z0-9_-]{3,64})\/?(?:\?i=[A-Za-z0-9]{8,64})?$/,
    )
  return m ? m[1] : null
}

/** `#/r/<id>`, or `#/r/<id>?i=<code>` for the owner's invite link (see inviteCodeFor). */
const ROOM_HASH = /^#\/r\/([A-Za-z0-9_-]{3,64})\/?(?:\?i=([A-Za-z0-9]{8,64}))?$/

/** The room in the URL (`#/r/<id>`), or null on the home / onboarding screens. */
export const getRoomIdFromLocation = () => {
  const m = window.location.hash.match(ROOM_HASH)
  return m ? m[1] : null
}

const INVITE_KEY = 'devboard.invite'
const INVITE_TTL = 7 * 86_400_000

/**
 * Keeps the invite code from the URL until the join, since signing in can leave the page
 * (Google) or carry on in a new tab (a confirmation email). Call when the page loads or the
 * hash changes.
 */
export const rememberInviteFromLocation = () => {
  const m = window.location.hash.match(ROOM_HASH)
  if (!m?.[2]) return
  try {
    localStorage.setItem(INVITE_KEY, JSON.stringify({ roomId: m[1], code: m[2], at: Date.now() }))
  } catch {
    /* storage unavailable: the code in the URL still works on this page */
  }
}

/** The invite code for this room, from the URL or saved from it earlier; null for none. */
export const inviteCodeFor = (roomId: string): string | null => {
  const m = window.location.hash.match(ROOM_HASH)
  if (m?.[1] === roomId && m[2]) return m[2]
  try {
    const saved = JSON.parse(localStorage.getItem(INVITE_KEY) ?? 'null') as {
      roomId?: unknown
      code?: unknown
      at?: unknown
    } | null
    if (
      saved?.roomId === roomId &&
      typeof saved.code === 'string' &&
      typeof saved.at === 'number' &&
      Date.now() - saved.at < INVITE_TTL
    )
      return saved.code
  } catch {
    /* nothing saved */
  }
  return null
}

/** Once in the room: drop the saved code, and take it out of the address bar. */
export const forgetInvite = () => {
  try {
    localStorage.removeItem(INVITE_KEY)
  } catch {
    /* ignore */
  }
  const { hash, pathname, search } = window.location
  if (hash.includes('?i='))
    history.replaceState(history.state, '', pathname + search + hash.replace(/\?i=.*$/, ''))
}

export const goToRoom = (id: string) => {
  window.location.hash = `/r/${id}`
}

export const goHome = () => {
  window.location.hash = '/'
}

/** Remember the room in the URL across a full-page sign-in redirect (Google), which drops it. */
export const rememberReturnRoom = () => {
  const id = getRoomIdFromLocation()
  try {
    if (id) sessionStorage.setItem('devboard.returnRoom', id)
  } catch {
    /* storage unavailable: they'll land on their rooms page instead */
  }
}

export const takeReturnRoom = (): string | null => {
  try {
    const id = sessionStorage.getItem('devboard.returnRoom')
    sessionStorage.removeItem('devboard.returnRoom')
    return id
  } catch {
    return null
  }
}

/**
 * In a browser this is just the current URL. In Electron (file://) there is no public URL,
 * so set VITE_SHARE_BASE_URL to wherever you host the web build; otherwise we fall back to
 * a chromatic:// deep link that opens the desktop app. `inviteCode` (the owner's link) is added
 * as `?i=`, so it still works when only the owner may invite people.
 */
export const buildShareLink = (roomId: string, inviteCode?: string | null) => {
  const invite = inviteCode ? `?i=${inviteCode}` : ''
  const envBase = import.meta.env.VITE_SHARE_BASE_URL as string | undefined
  const httpBase = window.location.protocol.startsWith('http')
    ? window.location.origin + window.location.pathname
    : ''
  const base = (envBase || httpBase).replace(/#.*$/, '')
  return base ? `${base}#/r/${roomId}${invite}` : `chromatic://r/${roomId}${invite}`
}

/** Where the web build lives, for links the desktop app (file://) can't serve itself. */
const PUBLIC_SITE = 'https://chromatic.vercel.app'

/**
 * The Terms of Service or Privacy Policy page. In a browser it's on this site; in the desktop app
 * it's on the hosted site (Electron opens http links in the system browser).
 */
export const legalUrl = (page: 'terms' | 'privacy') => {
  if (window.location.protocol.startsWith('http')) return `/${page}.html`
  const envBase = import.meta.env.VITE_SHARE_BASE_URL as string | undefined
  let origin = PUBLIC_SITE
  try {
    if (envBase) origin = new URL(envBase).origin
  } catch {
    /* not a URL: use the public site */
  }
  return `${origin}/${page}.html`
}

/** Avatar letters: first letter of the first two words ("Anonymous Cat" → "AC", "shaayer" → "S"). */
export const initials = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  // [...word][0] takes a whole character, so names starting with an emoji or accent stay intact.
  return (
    words
      .slice(0, 2)
      .map((w) => [...w][0])
      .join('')
      .toUpperCase() || '?'
  )
}

const hueFor = (id: string) => {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360
  return h
}

export const colorFor = (id: string) => `hsl(${hueFor(id)} 70% 52%)`

/** colorFor as #rrggbb, for colour inputs. */
export const hexColorFor = (id: string) => hslToHex(hueFor(id), 0.7, 0.52)
