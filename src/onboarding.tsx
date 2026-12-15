import React, { useEffect, useId, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  DoorOpen,
  Eye,
  EyeOff,
  Info,
  Kanban,
  KeyRound,
  LayoutTemplate,
  Link2,
  LogOut,
  Mail,
  Moon,
  MoreHorizontal,
  PenTool,
  Pencil,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { EMAIL_RE, MIN_PASSWORD, isElectron, useAuth, usernameFromEmail } from './lib/auth-context'
import {
  RoomRpcError,
  type RoomSummary,
  createQuickRoom,
  clearFlash,
  startRoomClaim,
  joinRoom,
  myRooms,
  peekFlash,
  actAndNotify,
  deleteRoom,
  leaveRoom,
  roomPeople,
  renameRoom,
  saveRoom,
  setRoomBanner,
  setGuestAccess,
  setFlash,
  roomBannerUrl,
  roomAccess,
  setRoomAccess,
  resetRoomInvite,
} from './lib/rooms'
import {
  type LeaveRoomActions,
  LeaveRoomSection,
  RoomBannerSettings,
  type RoomSettingsActions,
  RoomSettingsForm,
} from './room-settings'
import {
  buildShareLink,
  colorFor,
  goHome,
  goToRoom,
  hexColorFor,
  legalUrl,
} from './lib/room-links'
import { cleanHexColor } from './lib/sanitize'
import { Avatar } from './avatar'
import { BoardTemplatePicker } from './board-template-picker'
import { applyBoardTemplate } from './lib/board-templates'
import { getLastAccount, setSignInIntent, setStartRoomAfterSignIn } from './lib/sign-in-intent'
import { useTheme } from './lib/theme'
import { fullDate, relative } from './lib/time'
import './landing.css'

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

export const Brand: React.FC = () => (
  <div className="flex items-center gap-2">
    <img src="/brownboard-mark.svg" alt="" className="dv-logo h-8 w-8" />
    <span className="text-[14px] font-semibold tracking-tight">Chromatic</span>
  </div>
)

const ThemeButton: React.FC = () => {
  const { theme, toggle } = useTheme()
  return (
    <button
      className="dv-iconbtn"
      title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={toggle}
    >
      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  )
}

/** Full-screen dotted backdrop (echoes the canvas) with a centred card. */
const AuthLayout: React.FC<{
  children: React.ReactNode
  wide?: boolean
  top?: React.ReactNode
}> = ({ children, wide, top }) => {
  // StrictMode runs state initialisers twice, so read the notice and clear it in separate steps.
  const [flash] = useState(peekFlash)
  useEffect(() => clearFlash(), [])
  return (
    <div className="dv-auth">
      <div
        className="dv-drag absolute left-0 right-0 top-0 flex h-12 items-center gap-2 px-4"
        style={{ paddingLeft: isElectron && /Mac/i.test(navigator.platform) ? 84 : undefined }}
      >
        {top ?? (
          <>
            <Brand />
            <div className="flex-1" />
          </>
        )}
        <ThemeButton />
      </div>
      <div className={`dv-floating dv-auth-card ${wide ? 'wide' : ''}`}>
        {flash && <Alert tone="info">{flash}</Alert>}
        {children}
      </div>
    </div>
  )
}

const Field: React.FC<{
  label: string
  hint?: React.ReactNode
  children: (id: string) => React.ReactNode
}> = ({ label, hint, children }) => {
  const id = useId()
  return (
    <label className="dv-field" htmlFor={id}>
      <span>{label}</span>
      {children(id)}
      {hint && <span className="dv-hint">{hint}</span>}
    </label>
  )
}

const PasswordInput: React.FC<
  { id: string; value: string; onChange: (v: string) => void } & Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'onChange' | 'value' | 'type'
  >
> = ({ id, value, onChange, ...rest }) => {
  const [show, setShow] = useState(false)
  return (
    <div className="dv-pw">
      <input
        id={id}
        className="dv-input lg"
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
      <button
        type="button"
        className="dv-iconbtn"
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
        onClick={() => setShow((v) => !v)}
      >
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  )
}

const Alert: React.FC<{ tone?: 'error' | 'info' | 'warn'; children: React.ReactNode }> = ({
  tone = 'error',
  children,
}) => (
  <div
    className={`dv-alert ${tone === 'error' ? '' : tone}`}
    role={tone === 'error' ? 'alert' : 'status'}
  >
    {tone === 'error' ? <AlertCircle size={15} /> : <Info size={15} />}
    <div className="min-w-0 flex-1">{children}</div>
  </div>
)

const Submit: React.FC<{ busy: boolean; disabled?: boolean; children: React.ReactNode }> = ({
  busy,
  disabled,
  children,
}) => (
  <button
    type="submit"
    className="dv-btn primary lg block"
    disabled={busy || disabled}
    aria-busy={busy}
  >
    {busy ? <span className="dv-spinner" aria-hidden /> : children}
  </button>
)

const BackButton: React.FC<{ onClick: () => void; label?: string }> = ({
  onClick,
  label = 'Back',
}) => (
  <button type="button" className="dv-btn ghost -ml-2 self-start" onClick={onClick}>
    <ArrowLeft size={14} />
    {label}
  </button>
)

/** A Terms or Privacy link: opens in a new tab (the system browser in the desktop app). */
const LegalLink: React.FC<{ page: 'terms' | 'privacy'; children: React.ReactNode }> = ({
  page,
  children,
}) => (
  <a href={legalUrl(page)} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
)

/** "By continuing, you agree to…": small print under the ways in (accounts and guests). */
const LegalNote: React.FC<{ action?: string }> = ({ action = 'continuing' }) => (
  <p className="dv-legal-note">
    By {action}, you agree to our <LegalLink page="terms">Terms of Service</LegalLink> and{' '}
    <LegalLink page="privacy">Privacy Policy</LegalLink>.
  </p>
)

/** Terms · Privacy, for footers and settings. */
const LegalLinks: React.FC<{ className?: string }> = ({ className = '' }) => (
  <nav className={`dv-legal-links ${className}`} aria-label="Legal">
    <LegalLink page="terms">Terms</LegalLink>
    <span aria-hidden>·</span>
    <LegalLink page="privacy">Privacy</LegalLink>
  </nav>
)

const GoogleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
    <path
      fill="#FFC107"
      d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
    />
    <path
      fill="#FF3D00"
      d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
    />
    <path
      fill="#4CAF50"
      d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
    />
    <path
      fill="#1976D2"
      d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
    />
  </svg>
)

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong. Try again.'

/* ------------------------------------------------------------------ */
/* Sign in / sign up                                                   */
/* ------------------------------------------------------------------ */

const AccountForm: React.FC<{
  initialTab?: 'signin' | 'signup'
  /** Prefills the email (or old-style username), e.g. with the last account on this browser. */
  initialLogin?: string
  onForgot: () => void
}> = ({ initialTab = 'signin', initialLogin = '', onForgot }) => {
  const { signInWithPassword, signUp, signInWithGoogle } = useAuth()
  const [tab, setTab] = useState(initialTab)
  const [login, setLogin] = useState(initialLogin)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [emailTouched, setEmailTouched] = useState(false)
  /** Set after sign-up when Supabase wants the emailed link clicked first. */
  const [sentTo, setSentTo] = useState<string | null>(null)

  const signup = tab === 'signup'
  const email = login.trim()
  const emailOk = EMAIL_RE.test(email)
  const emailBad = signup && emailTouched && email.length > 0 && !emailOk
  const passwordShort = signup && password.length > 0 && password.length < MIN_PASSWORD
  const canSubmit = signup ? emailOk && password.length >= MIN_PASSWORD : !!email && !!password

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    setBusy(true)
    setError(null)
    try {
      if (signup) {
        if ((await signUp(email, password)) === 'confirm') {
          setSentTo(email)
          setBusy(false)
        }
      } else {
        // Older username-only accounts still sign in by typing their username here.
        await signInWithPassword(login, password)
      }
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  if (sentTo) {
    return (
      <div className="flex flex-col gap-4">
        <span className="dv-choice-icon">
          <Mail size={18} />
        </span>
        <div className="flex flex-col gap-2">
          <h2>Check your inbox</h2>
          <p className="dv-sub">
            We sent a link to <strong>{sentTo}</strong>. Open it on this device to finish creating
            your account. If it doesn't arrive in a few minutes, check your spam folder.
          </p>
        </div>
        <button
          type="button"
          className="dv-btn lg block"
          onClick={() => {
            setSentTo(null)
            setTab('signin')
            setPassword('')
          }}
        >
          Back to sign in
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="dv-tabs">
        <div className="dv-seg" role="tablist">
          {(['signin', 'signup'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              data-active={tab === t}
              onClick={() => {
                setTab(t)
                setError(null)
              }}
            >
              {t === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>
      </div>

      {!isElectron && (
        <>
          <button
            type="button"
            className="dv-btn lg block"
            onClick={async () => {
              setError(null)
              try {
                await signInWithGoogle()
              } catch (err) {
                setError(errorText(err))
              }
            }}
          >
            <GoogleIcon />
            Continue with Google
          </button>
          <div className="dv-divider">or</div>
        </>
      )}

      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <Field
          label="Email"
          hint={
            !signup
              ? undefined
              : emailBad
                ? 'Enter a valid email address, like you@example.com.'
                : emailOk
                  ? `In rooms, you'll appear as “${usernameFromEmail(email)}” (or similar, if that's taken).`
                  : 'In rooms, you appear with a name based on your email.'
          }
        >
          {(id) => (
            <input
              id={id}
              className="dv-input lg"
              type="email"
              inputMode="email"
              value={login}
              autoFocus={!initialLogin}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={254}
              autoComplete={signup ? 'email' : 'username'}
              placeholder="you@example.com"
              aria-invalid={emailBad}
              onBlur={() => setEmailTouched(true)}
              onChange={(e) => {
                setLogin(e.target.value)
                setError(null)
              }}
            />
          )}
        </Field>
        <Field
          label="Password"
          hint={
            signup
              ? passwordShort
                ? `${MIN_PASSWORD - password.length} more characters to go.`
                : `At least ${MIN_PASSWORD} characters.`
              : undefined
          }
        >
          {(id) => (
            <PasswordInput
              id={id}
              value={password}
              onChange={(v) => {
                setPassword(v)
                setError(null)
              }}
              autoComplete={signup ? 'new-password' : 'current-password'}
              autoFocus={!!initialLogin}
              aria-invalid={passwordShort}
            />
          )}
        </Field>
        {!signup && (
          <button
            type="button"
            className="dv-link -mt-2 self-end"
            style={{ fontSize: 'var(--dv-text-sm)' }}
            onClick={onForgot}
          >
            Forgot password?
          </button>
        )}

        {error && <Alert>{error}</Alert>}

        <Submit busy={busy} disabled={!canSubmit}>
          {signup ? 'Create account' : 'Sign in'}
        </Submit>
      </form>
      <LegalNote />
    </div>
  )
}

const ForgotForm: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { sendPasswordReset } = useAuth()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <>
      <BackButton onClick={onBack} />
      <div className="flex flex-col gap-2">
        <h2>Reset your password</h2>
        <p className="dv-sub">
          Enter the email you added to your account. Username-only accounts without an email can't
          be reset.
        </p>
      </div>
      {sent ? (
        <Alert tone="info">
          If an account uses {email.trim()}, a reset link is on its way. Check your inbox.
        </Alert>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError(null)
            try {
              await sendPasswordReset(email)
              setSent(true)
            } catch (err) {
              setError(errorText(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <Field label="Email">
            {(id) => (
              <input
                id={id}
                className="dv-input lg"
                type="email"
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
          {error && <Alert>{error}</Alert>}
          <Submit busy={busy} disabled={!email.includes('@')}>
            Send reset link
          </Submit>
        </form>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Onboarding                                                          */
/* ------------------------------------------------------------------ */

type Step = 'landing' | 'choose' | 'account' | 'forgot'

/** Public landing page shown before the existing account / guest onboarding choices. */
const LandingPage: React.FC<{ onStart: () => void; onSignIn: () => void }> = ({
  onStart,
  onSignIn,
}) => (
  <main className="dv-landing">
    <header className="dv-landing-header dv-drag">
      <Brand />
      <nav className="dv-landing-nav dv-no-drag" aria-label="Main navigation">
        <button
          type="button"
          className="dv-link"
          onClick={() => {
            const features = document.getElementById('features')
            features?.scrollIntoView()
            features?.focus({ preventScroll: true })
          }}
        >
          Features
        </button>
        <button className="dv-btn ghost" onClick={onSignIn}>Sign in</button>
        <ThemeButton />
      </nav>
    </header>

    <section className="dv-landing-hero">
      <div className="dv-landing-copy">
        <h1>Plan the work.<br /><em>See the whole picture.</em></h1>
        <p>
          Track tasks on a Kanban board, sketch ideas on an infinite canvas, and work with your
          team in the same room.
        </p>
        <div className="dv-landing-actions">
          <button className="dv-btn primary lg" onClick={onStart}>
            Get started <ArrowRight size={16} />
          </button>
          <button className="dv-btn lg" onClick={onSignIn}>I already have an account</button>
        </div>
        <div className="dv-landing-proof"><Users size={15} /> Invite teammates with a room link</div>
      </div>

      <div
        className="dv-landing-preview"
        role="img"
        aria-label="A sample Chromatic room with a task board, sticky notes, and a linked task on the canvas"
      >
        <div className="dv-preview-window">
          <div className="dv-preview-topbar">
            <span className="dv-preview-mark">b</span>
            <span>Launch plan</span>
            <span className="dv-preview-online"><i /> 3 here</span>
          </div>
          <div className="dv-preview-tabs">
            <strong><Kanban size={13} /> Board</strong><span><PenTool size={13} /> Canvas</span>
          </div>
          <div className="dv-preview-board">
            <div className="dv-preview-list">
              <b>Next up <small>2</small></b>
              <div className="dv-preview-card"><i className="violet" />Sketch first-run flow<span>▤ 3&nbsp; · &nbsp;◷ Fri</span></div>
              <div className="dv-preview-card"><i className="amber" />Collect launch feedback<span>◉ 2</span></div>
            </div>
            <div className="dv-preview-list">
              <b>In progress <small>1</small></b>
              <div className="dv-preview-card"><i className="green" />Build the shared board<span>▤ 2&nbsp; · &nbsp;◉ 2</span></div>
            </div>
            <div className="dv-preview-canvas">
              <span className="dv-preview-note">What should<br />we make clear?</span>
              <span className="dv-preview-sticky">Keep the next<br />step visible</span>
              <span className="dv-preview-connector" />
              <span className="dv-preview-task"><i /> User interviews</span>
            </div>
          </div>
          <div className="dv-preview-caption"><span><i /> One room, shared live</span><span>Board <b>↔</b> Canvas</span></div>
        </div>
      </div>
    </section>

    <section className="dv-landing-features" id="features" tabIndex={-1}>
      <div className="dv-landing-section-head">
        <h2>Keep the plan and the ideas connected.</h2>
      </div>
      <div className="dv-landing-feature-grid">
        <article className="dv-landing-feature">
          <span className="dv-landing-feature-icon"><Kanban size={19} /></span>
          <h3>Move work forward</h3>
          <p>Organize tasks into lists, set owners and due dates, and see what’s blocked or done.</p>
        </article>
        <article className="dv-landing-feature">
          <span className="dv-landing-feature-icon"><PenTool size={19} /></span>
          <h3>Think out loud</h3>
          <p>Sketch, collect notes, map connections, and put task cards right on an open canvas.</p>
        </article>
        <article className="dv-landing-feature">
          <span className="dv-landing-feature-icon"><Users size={19} /></span>
          <h3>Work in the same room</h3>
          <p>Share a room with a link and see teammates’ updates as the work takes shape.</p>
        </article>
      </div>
      <div className="dv-landing-bottom">
        <span><CalendarDays size={15} /> Boards, calendars, and a flexible canvas</span>
        <button className="dv-link" onClick={onStart}>Make a room to get started <ArrowRight size={14} /></button>
      </div>
    </section>
    <footer className="dv-landing-footer">
      <span>Chromatic</span>
      <LegalLinks />
    </footer>
  </main>
)

/** First screen for anyone without an account session (opened without a room link). */
export const Onboarding: React.FC = () => {
  const { signInAsGuest, signInWithGoogle } = useAuth()
  const [step, setStep] = useState<Step>('landing')
  const [accountBack, setAccountBack] = useState<'landing' | 'choose'>('choose')
  const openAccount = (from: 'landing' | 'choose') => {
    setAccountBack(from)
    setStep('account')
  }
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Set when "Start a blank room" is signing in the last account first.
  const [startingAs, setStartingAs] = useState<string | null>(null)

  const startAsGuest = async () => {
    setStarting(true)
    setError(null)
    setStartRoomAfterSignIn(false)
    try {
      await signInAsGuest()
      goToRoom((await createQuickRoom()).roomId)
    } catch (e) {
      setError(errorText(e))
      setStarting(false)
    }
  }

  /**
   * With an account used on this browser before, sign that one in first and the room opens once
   * it's back (see the Router). Google goes straight through; email asks for the password.
   */
  const startRoom = async () => {
    const last = getLastAccount()
    if (!last || (last.method === 'google' && isElectron)) return startAsGuest()
    setError(null)
    setStartRoomAfterSignIn(true)
    if (last.method === 'email') {
      setStartingAs(last.login)
      openAccount('choose')
      return
    }
    setStarting(true)
    try {
      await signInWithGoogle(last.login)
    } catch (e) {
      setStartRoomAfterSignIn(false)
      setError(errorText(e))
      setStarting(false)
    }
  }

  if (step === 'landing') {
    return <LandingPage onStart={() => setStep('choose')} onSignIn={() => openAccount('landing')} />
  }

  return (
    <AuthLayout>
      {step === 'choose' && (
        <>
          <BackButton label="About Chromatic" onClick={() => setStep('landing')} />
          <div className="flex flex-col gap-2">
            <h1>Welcome to Chromatic</h1>
            <p className="dv-sub">
              A shared task board and canvas for your team. How would you like to start?
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <button className="dv-choice" onClick={() => openAccount('choose')}>
              <span className="dv-choice-icon">
                <UserRound size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="dv-choice-title block">Sign in or create an account</span>
                <span className="dv-choice-desc block">
                  Keep every room you've worked in, under your own name.
                </span>
              </span>
              <ChevronRight size={16} style={{ color: 'var(--dv-muted)' }} />
            </button>
            <button className="dv-choice" disabled={starting} onClick={startRoom}>
              <span className="dv-choice-icon">
                <Plus size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="dv-choice-title block">Start a blank room</span>
                <span className="dv-choice-desc block">
                  Jump straight in as a guest. Sign in when you want to keep or share it.
                </span>
              </span>
              {starting ? (
                <span className="dv-spinner" style={{ color: 'var(--dv-muted)' }} />
              ) : (
                <ChevronRight size={16} style={{ color: 'var(--dv-muted)' }} />
              )}
            </button>
          </div>
          {error && <Alert>{error}</Alert>}
          <LegalNote />
        </>
      )}

      {step === 'account' && (
        <>
          <BackButton
            onClick={() => {
              setStartRoomAfterSignIn(false)
              setStartingAs(null)
              setStep(accountBack)
            }}
          />
          {startingAs && (
            <p className="dv-sub -mt-2">
              Sign in and your new room opens right away.{' '}
              <button type="button" className="dv-link" disabled={starting} onClick={startAsGuest}>
                Start as a guest instead
              </button>
            </p>
          )}
          <AccountForm
            key={startingAs ?? ''}
            initialLogin={startingAs ?? undefined}
            onForgot={() => setStep('forgot')}
          />
        </>
      )}

      {step === 'forgot' && <ForgotForm onBack={() => setStep('account')} />}
    </AuthLayout>
  )
}

/* ------------------------------------------------------------------ */
/* Share link, opened while signed out                                 */
/* ------------------------------------------------------------------ */

/**
 * Straight into the linked room as a guest, in one click. Signing in is one click away too.
 * `onHold(true)` keeps this screen up while the guest session starts and the join runs (the app
 * would otherwise switch to the room gate the moment a session exists); `onHold(false)` hands over.
 * Signing in with an account always hands over, since that isn't a guest session.
 */
export const InviteScreen: React.FC<{
  roomId: string
  roomName: string | null
  deleted: boolean
  onHold: (hold: boolean) => void
}> = ({ roomId, roomName, deleted, onHold }) => {
  const { signInAsGuest } = useAuth()
  const [step, setStep] = useState<'join' | 'account' | 'forgot'>('join')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Why a guest can't join (accounts only, or only certain email domains); null = they can. */
  const [accountsOnly, setAccountsOnly] = useState<string | null>(null)

  if (deleted) {
    return (
      <AuthLayout>
        <div className="flex flex-col gap-2">
          <h1>This room was deleted</h1>
          <p className="dv-sub">Its owner deleted it, so its board and canvas are gone.</p>
        </div>
        <button className="dv-btn lg block" onClick={goHome}>
          Go to the start page
        </button>
      </AuthLayout>
    )
  }

  if (step === 'account' || step === 'forgot') {
    return (
      <AuthLayout>
        {step === 'account' ? (
          <>
            <BackButton onClick={() => setStep('join')} />
            {roomName && (
              <p className="dv-sub -mt-2">
                After you sign in, you'll go straight to <strong>{roomName}</strong>.
              </p>
            )}
            <AccountForm onForgot={() => setStep('forgot')} />
          </>
        ) : (
          <ForgotForm onBack={() => setStep('account')} />
        )}
      </AuthLayout>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    onHold(true)
    try {
      await signInAsGuest()
      await joinRoom(roomId)
      onHold(false) // member now: the room gate takes over and opens the room
    } catch (err) {
      if (err instanceof RoomRpcError && err.code === 'guests_disabled')
        setAccountsOnly('This room only lets in signed-in accounts.')
      else if (err instanceof RoomRpcError && err.code === 'domain_not_allowed')
        setAccountsOnly(err.message)
      else setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <div className="flex flex-col gap-2">
        <h1>{roomName ? `Join “${roomName}”` : 'Join this room'}</h1>
        <p className="dv-sub">
          You've been invited to a shared board and canvas. Jump in as a guest, or sign in.
        </p>
      </div>

      {accountsOnly ? (
        <Alert tone="info">
          <div className="flex flex-col gap-2">
            <span>{accountsOnly}</span>
            <button
              type="button"
              className="dv-btn primary self-start"
              onClick={() => setStep('account')}
            >
              Sign in or create an account
            </button>
          </div>
        </Alert>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={submit}>
          {error && <Alert>{error}</Alert>}
          <Submit busy={busy}>Join as a guest</Submit>
          <p className="dv-sub text-center" style={{ fontSize: 'var(--dv-text-xs)' }}>
            You'll join as a guest, shown to others as an anonymous animal like “Anonymous Otter”.
          </p>
        </form>
      )}
      {!accountsOnly && <LegalNote action="joining" />}

      {!accountsOnly && (
        <>
          <div className="dv-divider">or</div>
          <button type="button" className="dv-btn lg block" onClick={() => setStep('account')}>
            <UserRound size={16} />
            Sign in to join with your account
          </button>
        </>
      )}
    </AuthLayout>
  )
}

/* ------------------------------------------------------------------ */
/* Join prompt for an invite link when you're signed in but not a member */
/* ------------------------------------------------------------------ */

export const JoinRoomScreen: React.FC<{
  roomId: string
  roomName: string | null
  deleted: boolean
  /** Why joining from the link failed. */
  error: unknown
}> = ({ roomName, deleted, error }) => {
  const { isGuest, signOut } = useAuth()
  const code = error instanceof RoomRpcError ? error.code : null
  const accountsOnly = code === 'guests_disabled'
  const wrongDomain = code === 'domain_not_allowed'
  const missing = deleted || code === 'not_found' || code === 'deleted'
  return (
    <AuthLayout>
      <BackButton
        onClick={() => (isGuest ? signOut().then(goHome) : goHome())}
        label={isGuest ? 'Back' : 'Your rooms'}
      />
      <div className="flex flex-col gap-2">
        <h2>
          {deleted || code === 'deleted'
            ? 'This room was deleted'
            : missing
              ? 'Room not found'
              : accountsOnly && roomName
                ? `“${roomName}” is for accounts only`
                : "Couldn't open this room"}
        </h2>
        <p className="dv-sub">
          {deleted || code === 'deleted'
            ? 'Its owner deleted it, so its board and canvas are gone.'
            : missing
              ? "This link doesn't point to a room. Check that you copied all of it."
              : accountsOnly
                ? 'This room only lets in signed-in accounts.'
                : errorText(error)}
        </p>
      </div>
      {/* Signing out of the guest session brings back the link's sign-in screen. */}
      {wrongDomain && (
        <button className="dv-btn primary lg block" onClick={signOut}>
          <UserRound size={16} />
          {isGuest ? 'Sign in or create an account' : 'Use a different account'}
        </button>
      )}
      {accountsOnly && isGuest && (
        <button className="dv-btn primary lg block" onClick={signOut}>
          <UserRound size={16} />
          Sign in or create an account
        </button>
      )}
    </AuthLayout>
  )
}

/* ------------------------------------------------------------------ */
/* Signed-in home: your rooms                                          */
/* ------------------------------------------------------------------ */

const AddEmailBanner: React.FC = () => {
  const { updateEmail } = useAuth()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="dv-alert warn flex-col">
      <div className="flex items-start gap-2">
        <Mail size={15} className="mt-0.5 shrink-0" />
        <div className="flex-1">
          <strong>Add an email so you can't lose your account.</strong> Without one, there's no way
          to reset a forgotten password.
        </div>
        {!open && (
          <button className="dv-btn shrink-0" onClick={() => setOpen(true)}>
            Add email
          </button>
        )}
      </div>
      {open && (
        <form
          className="mt-2 flex w-full flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError(null)
            try {
              await updateEmail(email)
            } catch (err) {
              setError(errorText(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <div className="flex gap-2">
            <input
              className="dv-input"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ color: 'var(--dv-text)' }}
            />
            <button className="dv-btn primary shrink-0" disabled={busy || !email.includes('@')}>
              {busy ? <span className="dv-spinner" /> : 'Save'}
            </button>
          </div>
          <span style={{ fontSize: 'var(--dv-text-xs)' }}>
            After this, sign in with your email instead of your username. Your username stays the
            same in rooms.
          </span>
          {error && <span style={{ color: 'var(--dv-danger)' }}>{error}</span>}
        </form>
      )}
    </div>
  )
}

/**
 * Text field that edits in place: Enter saves, Escape cancels. Blur saves when `saveOnBlur`,
 * otherwise cancels, so clicking away never changes anything by accident.
 */
export const InlineEdit: React.FC<{
  initial: string
  label: string
  placeholder?: string
  maxLength: number
  minLength: number
  saveOnBlur?: boolean
  onSave: (value: string) => Promise<void>
  onCancel: () => void
}> = ({ initial, label, placeholder, maxLength, minLength, saveOnBlur, onSave, onCancel }) => {
  const [value, setValue] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const done = useRef(false)

  const save = async () => {
    if (busy || done.current) return
    const v = value.trim()
    if (v === initial.trim()) return onCancel()
    if (v.length < minLength) {
      setError(`At least ${minLength} characters.`)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSave(v)
      done.current = true
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  return (
    <div className="dv-inline-edit">
      <input
        className="dv-input dv-inline-input"
        aria-label={label}
        aria-invalid={!!error}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={busy}
        autoFocus
        autoComplete="off"
        spellCheck={false}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setValue(e.target.value)
          setError(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
          else if (e.key === 'Escape') onCancel()
        }}
        onBlur={() => (saveOnBlur ? save() : !busy && onCancel())}
      />
      {error && (
        <p className="dv-inline-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * The ⋯ menu on a room card: open, copy link, settings (owner), leave. Members confirm leaving
 * right in the menu; owners go on to pick who takes over (`onOwnerLeave`).
 */
const RoomCardMenu: React.FC<{
  room: RoomSummary
  onSettings: () => void
  onOwnerLeave: () => void
  leave: () => Promise<void>
  onOpenChange: (open: boolean) => void
}> = ({ room, onSettings, onOwnerLeave, leave, onOpenChange }) => {
  const [open, setOpenState] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const setOpen = (next: boolean) => {
    setOpenState(next)
    onOpenChange(next)
    if (!next) {
      setConfirming(false)
      setError(null)
    }
  }

  // Click outside or Escape closes it.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy) return
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  })

  // Focus the first item on open, like a native menu.
  useEffect(() => {
    if (open && !confirming) menuRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
  }, [open, confirming])

  // Arrow keys move between items.
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])]
    if (!items.length) return
    e.preventDefault()
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next].focus()
  }

  const copyLink = async () => {
    try {
      // The owner's link carries the invite code (needed when only they may invite people).
      const code = room.isOwner
        ? await roomAccess(room.roomId).then(
            (a) => a.inviteCode,
            () => null,
          )
        : null
      await navigator.clipboard.writeText(buildShareLink(room.roomId, code))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setError("Couldn't copy the link.")
    }
  }

  return (
    <div className="dv-room-menu-root" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="dv-room-more"
        aria-label={`More for ${room.roomName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title="More"
        onClick={() => setOpen(!open)}
      >
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          className="dv-menu dv-room-menu"
          role={confirming ? 'group' : 'menu'}
          aria-label={confirming ? 'Confirm leaving' : `${room.roomName} actions`}
          onKeyDown={onMenuKey}
        >
          {confirming ? (
            <div className="dv-menu-confirm">
              <p>
                Leave <strong>{room.roomName}</strong>?
              </p>
              <p className="dv-menu-hint">You can rejoin any time from its link.</p>
              {error && (
                <p className="dv-inline-error" role="alert">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className="dv-btn ghost"
                  disabled={busy}
                  onClick={() => {
                    setConfirming(false)
                    setError(null)
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="dv-btn danger"
                  autoFocus
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    setError(null)
                    try {
                      await leave()
                    } catch (e) {
                      setError(errorText(e))
                      setBusy(false)
                    }
                  }}
                >
                  {busy ? <span className="dv-spinner" /> : 'Leave'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className="dv-menu-item"
                onClick={() => goToRoom(room.roomId)}
              >
                <ArrowUpRight size={14} aria-hidden />
                Open room
              </button>
              {/* Untitled rooms can't be joined, so there's no link to share yet. */}
              {!room.unnamed && (
                <button type="button" role="menuitem" className="dv-menu-item" onClick={copyLink}>
                  {copied ? <Check size={14} aria-hidden /> : <Link2 size={14} aria-hidden />}
                  {copied ? 'Link copied' : 'Copy link'}
                </button>
              )}
              {room.isOwner && (
                <button
                  type="button"
                  role="menuitem"
                  className="dv-menu-item"
                  onClick={() => {
                    setOpen(false)
                    onSettings()
                  }}
                >
                  <Settings size={14} aria-hidden />
                  Room settings
                </button>
              )}
              <div className="dv-menu-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="dv-menu-item danger"
                onClick={() => {
                  if (room.isOwner) {
                    setOpen(false)
                    onOwnerLeave()
                  } else {
                    setConfirming(true)
                  }
                }}
              >
                <LogOut size={14} aria-hidden />
                {room.isOwner ? 'Leave room…' : 'Leave room'}
              </button>
              {error && (
                <p className="dv-inline-error px-2 pb-1" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

const RoomCard: React.FC<{
  room: RoomSummary
  onSettings: () => void
  onOwnerLeave: () => void
  leave: () => Promise<void>
  /** Owners only: inline rename. */
  actions?: RoomSettingsActions
}> = ({ room, onSettings, onOwnerLeave, leave, actions }) => {
  const [renaming, setRenaming] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  // The name opens the room on a single click, but waits a moment in case it's a double-click.
  const clickTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(clickTimer.current), [])

  return (
    <article className="dv-room-card" data-menu-open={menuOpen}>
      {/* Stretched button: the whole card opens the room; in-card controls sit above it. */}
      <button
        type="button"
        className="dv-room-card-open"
        aria-label={`Open ${room.roomName}`}
        onClick={() => goToRoom(room.roomId)}
      />
      <div
        className="dv-room-cover"
        data-pattern={room.bannerPattern}
        style={{ '--room': room.bannerColor ?? colorFor(room.roomId) } as React.CSSProperties}
      >
        {room.bannerImagePath && (
          <img className="dv-room-cover-image" src={roomBannerUrl(room.bannerImagePath)} alt="" />
        )}
        <span className="dv-room-initial" aria-hidden>
          {room.roomName.slice(0, 1).toUpperCase()}
        </span>
        {room.isOwner && <span className="dv-room-owner">Owner</span>}
        <RoomCardMenu
          room={room}
          onSettings={onSettings}
          onOwnerLeave={onOwnerLeave}
          leave={leave}
          onOpenChange={setMenuOpen}
        />
      </div>
      <div className="dv-room-body">
        {renaming && actions ? (
          <InlineEdit
            initial={room.roomName}
            label="Room name"
            minLength={2}
            maxLength={48}
            saveOnBlur
            onSave={async (name) => {
              await actions.rename(name)
              setRenaming(false)
            }}
            onCancel={() => setRenaming(false)}
          />
        ) : actions ? (
          <h3
            className="dv-room-name editable"
            title="Double-click to rename"
            onClick={() => {
              window.clearTimeout(clickTimer.current)
              clickTimer.current = window.setTimeout(() => goToRoom(room.roomId), 220)
            }}
            onDoubleClick={() => {
              window.clearTimeout(clickTimer.current)
              setRenaming(true)
            }}
          >
            <span className="truncate">{room.roomName}</span>
            <Pencil size={12} className="dv-edit-hint" aria-hidden />
          </h3>
        ) : (
          <h3 className="dv-room-name" title={room.roomName}>
            {room.roomName}
          </h3>
        )}
        <p className="dv-room-meta">
          <Clock size={12} aria-hidden />
          Edited{' '}
          <time dateTime={room.lastEditedAt} title={fullDate(room.lastEditedAt)}>
            {relative(room.lastEditedAt)}
          </time>
          {!room.allowGuests && <span title="Guests can't join this room"> · Accounts only</span>}
        </p>
      </div>
    </article>
  )
}

const RoomCardSkeleton: React.FC = () => (
  <div className="dv-room-card dv-skeleton" aria-hidden>
    <div className="dv-room-cover" />
    <div className="dv-room-body">
      <div className="dv-skel-line" style={{ width: '60%' }} />
      <div className="dv-skel-line" style={{ width: '40%' }} />
      <div className="dv-skel-line" style={{ width: '75%' }} />
    </div>
  </div>
)

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({
  title,
  onClose,
  children,
}) => {
  const titleId = useId()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div
      className="dv-modal-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="dv-floating dv-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="flex items-center justify-between">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="dv-iconbtn" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

type Status = { tone: 'ok' | 'error'; text: string } | null
type ProfileArea = 'picture' | 'name' | 'highlight' | 'email' | 'password'

/** One titled part of the profile dialog, with its own result message. */
const ProfileSection: React.FC<{
  title: string
  status?: Status
  children: React.ReactNode
}> = ({ title, status, children }) => (
  <section
    className="flex flex-col gap-2 border-t pt-4"
    style={{ borderColor: 'var(--dv-border)' }}
  >
    <h3 className="dv-label m-0">{title}</h3>
    {children}
    {status && (
      <p
        className="m-0 text-xs"
        role={status.tone === 'error' ? 'alert' : 'status'}
        style={{ color: status.tone === 'error' ? 'var(--dv-danger)' : 'var(--dv-success)' }}
      >
        {status.text}
      </p>
    )}
  </section>
)

/**
 * Your profile: picture, the name others see, and how you sign in. Opened by clicking your
 * name or picture, on the rooms page or inside a room.
 */
export const ProfileSettings: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    user,
    profile,
    needsEmail,
    updateProfileName,
    updateEmail,
    updateAvatar,
    updateHighlight,
    setNewPassword,
    signOut,
  } = useAuth()
  const [deleting, setDeleting] = useState(false)
  const [removingPicture, setRemovingPicture] = useState(false)
  const google = user?.app_metadata?.provider === 'google'
  const currentEmail = needsEmail ? '' : (user?.email ?? '')
  const [name, setName] = useState(profile?.username ?? '')
  const [email, setEmail] = useState(currentEmail)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)
  const [highlightDraft, setHighlightDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState<ProfileArea | null>(null)
  const [status, setStatus] = useState<Record<string, Status>>({})
  const fileInput = useRef<HTMLInputElement>(null)

  const run = async (section: ProfileArea, action: () => Promise<string>) => {
    setBusy(section)
    setStatus((s) => ({ ...s, [section]: null }))
    try {
      const text = await action()
      setStatus((s) => ({ ...s, [section]: { tone: 'ok', text } }))
    } catch (e) {
      setStatus((s) => ({ ...s, [section]: { tone: 'error', text: errorText(e) } }))
    } finally {
      setBusy(null)
    }
  }

  const nameOk = /^[a-zA-Z0-9_]{3,24}$/.test(name.trim())
  const nameChanged = name.trim().toLowerCase() !== profile?.username
  const emailChanged = email.trim().toLowerCase() !== currentEmail.toLowerCase()
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword
  const displayName = profile?.username ?? user?.email ?? ''
  const highlightSync = !!profile?.highlight_sync
  const savedHighlight = cleanHexColor(
    profile?.highlight_color,
    user ? hexColorFor(user.id) : '#4da3ff',
  )
  const highlight = highlightDraft ?? savedHighlight

  return (
    <Modal title="Your profile" onClose={onClose}>
      <div className="flex items-center gap-4">
        <Avatar
          name={displayName}
          color={user ? colorFor(user.id) : 'var(--dv-muted)'}
          src={profile?.avatar_url}
          size={64}
        />
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="dv-btn"
              disabled={busy !== null || !profile}
              onClick={() => fileInput.current?.click()}
            >
              {busy === 'picture' ? <span className="dv-spinner" /> : null}
              {profile?.avatar_url ? 'Change picture' : 'Add a picture'}
            </button>
            {profile?.avatar_url && (
              <button
                type="button"
                className="dv-btn ghost"
                disabled={busy !== null}
                onClick={() => setRemovingPicture(true)}
              >
                Remove
              </button>
            )}
          </div>
          <span className="dv-hint">Any image up to 8 MB. It's cropped to a square.</span>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file)
                run('picture', async () => {
                  await updateAvatar(file)
                  return 'Picture updated.'
                })
            }}
          />
        </div>
      </div>
      {status.picture && (
        <p
          className="m-0 -mt-2 text-xs"
          role={status.picture.tone === 'error' ? 'alert' : 'status'}
          style={{
            color: status.picture.tone === 'error' ? 'var(--dv-danger)' : 'var(--dv-success)',
          }}
        >
          {status.picture.text}
        </p>
      )}

      <ProfileSection title="Display name" status={status.name}>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!nameOk || !nameChanged) return
            run('name', async () => {
              await updateProfileName(name)
              setName(name.trim().toLowerCase())
              return 'Name updated. Rooms show it from now on.'
            })
          }}
        >
          <input
            className="dv-input"
            aria-label="Display name"
            autoComplete="username"
            maxLength={24}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            className="dv-btn shrink-0"
            disabled={!profile || !nameOk || !nameChanged || busy !== null}
          >
            {busy === 'name' ? <span className="dv-spinner" /> : 'Save'}
          </button>
        </form>
        <span className="dv-hint">
          How others see you in rooms. 3–24 letters, numbers or underscores.
        </span>
      </ProfileSection>

      <ProfileSection title="Highlight color" status={status.highlight}>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (highlight === savedHighlight) return
            run('highlight', async () => {
              await updateHighlight(highlight, false)
              setHighlightDraft(null)
              return 'Highlight color updated.'
            })
          }}
        >
          <input
            type="color"
            aria-label="Highlight color"
            className="h-8 w-10 cursor-pointer rounded border-0 bg-transparent"
            disabled={!profile || highlightSync || busy !== null}
            value={highlight}
            onChange={(e) => setHighlightDraft(e.target.value)}
          />
          <span className="dv-sub flex-1">{highlight}</span>
          {!highlightSync && (
            <button
              className="dv-btn shrink-0"
              disabled={!profile || highlight === savedHighlight || busy !== null}
            >
              {busy === 'highlight' ? <span className="dv-spinner" /> : 'Save'}
            </button>
          )}
        </form>
        <label className="flex items-center justify-between gap-3">
          <span className="dv-sub">Sync with profile icon</span>
          <span className="dv-switch">
            <input
              type="checkbox"
              role="switch"
              checked={highlightSync}
              disabled={!profile || busy !== null}
              onChange={(e) => {
                const sync = e.target.checked
                run('highlight', async () => {
                  await updateHighlight(profile?.highlight_color ?? null, sync)
                  setHighlightDraft(null)
                  return sync ? 'Synced with your profile icon.' : 'Sync turned off.'
                })
              }}
            />
            <span aria-hidden />
          </span>
        </label>
        <span className="dv-hint">
          Others see this color around whatever you're editing in a room.
        </span>
      </ProfileSection>

      <ProfileSection title="Email" status={status.email}>
        {google ? (
          <p className="dv-sub m-0">
            You sign in with Google as <strong>{user?.email}</strong>. To change it, use your Google
            account.
          </p>
        ) : (
          <>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (!EMAIL_RE.test(email.trim()) || !emailChanged) return
                run('email', async () => {
                  await updateEmail(email)
                  return `Check ${email.trim()} for a link to confirm the change.`
                })
              }}
            >
              <input
                className="dv-input"
                aria-label="Email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button
                className="dv-btn shrink-0"
                disabled={!EMAIL_RE.test(email.trim()) || !emailChanged || busy !== null}
              >
                {busy === 'email' ? <span className="dv-spinner" /> : 'Save'}
              </button>
            </form>
            <span className="dv-hint">
              {user?.new_email
                ? `Waiting for you to confirm ${user.new_email}.`
                : 'You sign in with it, and it lets you reset a forgotten password.'}
            </span>
          </>
        )}
      </ProfileSection>

      {!google && (
        <ProfileSection title="Password" status={status.password}>
          {changingPassword ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (password.length < MIN_PASSWORD || password !== confirmPassword) return
                run('password', async () => {
                  await setNewPassword(password)
                  setPassword('')
                  setConfirmPassword('')
                  setChangingPassword(false)
                  return 'Password changed.'
                })
              }}
            >
              <PasswordInput
                id="profile-new-password"
                aria-label="New password"
                placeholder={`New password (at least ${MIN_PASSWORD} characters)`}
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
                autoFocus
              />
              <PasswordInput
                id="profile-confirm-password"
                aria-label="Confirm new password"
                placeholder="Type it again"
                value={confirmPassword}
                onChange={setConfirmPassword}
                autoComplete="new-password"
                aria-invalid={mismatch}
              />
              {mismatch && <span className="dv-hint">The two passwords don't match yet.</span>}
              <div className="flex gap-2">
                <button
                  className="dv-btn primary"
                  disabled={
                    password.length < MIN_PASSWORD || password !== confirmPassword || busy !== null
                  }
                >
                  {busy === 'password' ? <span className="dv-spinner" /> : 'Save password'}
                </button>
                <button
                  type="button"
                  className="dv-btn ghost"
                  onClick={() => {
                    setChangingPassword(false)
                    setPassword('')
                    setConfirmPassword('')
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              className="dv-btn self-start"
              onClick={() => {
                setStatus((s) => ({ ...s, password: null }))
                setChangingPassword(true)
              }}
            >
              <KeyRound size={14} />
              Change password
            </button>
          )}
        </ProfileSection>
      )}

      <div
        className="flex items-center justify-between border-t pt-4"
        style={{ borderColor: 'var(--dv-border)' }}
      >
        <button type="button" className="dv-btn ghost -ml-2" onClick={() => signOut().then(goHome)}>
          <LogOut size={14} />
          Sign out
        </button>
        <button
          type="button"
          className="dv-btn ghost -mr-2"
          style={{ color: 'var(--dv-danger)' }}
          disabled={!profile}
          onClick={() => setDeleting(true)}
        >
          <Trash2 size={14} />
          Delete account
        </button>
      </div>
      <LegalLinks className="-mt-2 justify-center" />
      {removingPicture && (
        <RemovePictureDialog
          onClose={() => setRemovingPicture(false)}
          onConfirm={() => {
            setRemovingPicture(false)
            run('picture', async () => {
              await updateAvatar(null)
              return 'Picture removed. Your initials show instead.'
            })
          }}
        />
      )}
      {deleting && profile && user && (
        <DeleteAccountDialog
          userId={user.id}
          username={profile.username}
          onClose={() => setDeleting(false)}
        />
      )}
    </Modal>
  )
}

/** "Remove your picture?": a plain yes/no before the profile picture goes. */
const RemovePictureDialog: React.FC<{ onClose: () => void; onConfirm: () => void }> = ({
  onClose,
  onConfirm,
}) => {
  const titleId = useId()

  // Esc closes just this popup, not the profile behind it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div
      className="dv-modal-backdrop z-[90]"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="dv-floating dv-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} className="m-0 text-lg font-semibold">
          Remove your picture?
        </h2>
        <p className="m-0 text-sm" style={{ color: 'var(--dv-muted)' }}>
          Your initials show instead, in every room. You can add a picture again any time.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className="dv-btn" autoFocus onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="dv-btn danger" onClick={onConfirm}>
            Remove picture
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * "Delete your account?": says exactly what goes (the rooms you own, by name) and what stays,
 * and asks for your name typed out, like deleting a room does.
 */
const DeleteAccountDialog: React.FC<{
  userId: string
  username: string
  onClose: () => void
}> = ({ userId, username, onClose }) => {
  const { deleteAccount } = useAuth()
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const titleId = useId()

  useEffect(() => {
    let cancelled = false
    myRooms(userId)
      .then((list) => !cancelled && setRooms(list))
      .catch(() => !cancelled && setRooms([]))
    return () => {
      cancelled = true
    }
  }, [userId])

  // Esc closes just this popup, not the profile behind it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      if (!busy) onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busy, onClose])

  const owned = rooms?.filter((r) => r.isOwner) ?? []
  const others = rooms ? rooms.length - owned.length : 0
  const confirmed = typed.trim().toLowerCase() === username

  const remove = async () => {
    if (!confirmed || busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteAccount()
      setFlash('Your account was deleted.')
      goHome()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  return (
    <div
      className="dv-modal-backdrop z-[90]"
      onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <form
        className="dv-floating dv-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(e) => {
          e.preventDefault()
          remove()
        }}
      >
        <h2 id={titleId} className="m-0 text-lg font-semibold">
          Delete your account?
        </h2>
        <div className="flex flex-col gap-2 text-sm" style={{ color: 'var(--dv-muted)' }}>
          <p className="m-0">This can't be undone.</p>
          {rooms === null ? (
            <p className="m-0">Checking your rooms…</p>
          ) : (
            <ul className="m-0 flex flex-col gap-1.5 pl-5">
              <li>
                {owned.length ? (
                  <>
                    {owned.length === 1
                      ? 'The room you own is'
                      : `The ${owned.length} rooms you own are`}{' '}
                    deleted for everyone:{' '}
                    <strong style={{ color: 'var(--dv-text)' }}>
                      {owned.map((r) => r.roomName).join(', ')}
                    </strong>
                    .
                  </>
                ) : (
                  "You don't own any rooms, so none are deleted."
                )}
              </li>
              {others > 0 && (
                <li>
                  You're removed from the {others === 1 ? 'other room' : `${others} other rooms`}{' '}
                  you're in. Your comments there stay, under your name.
                </li>
              )}
              <li>Your profile, picture and notifications are deleted.</li>
            </ul>
          )}
        </div>
        <label className="flex flex-col gap-1.5 text-sm">
          <span>
            Type <strong>{username}</strong> to confirm.
          </span>
          <input
            className="dv-input"
            value={typed}
            placeholder={username}
            autoComplete="off"
            autoFocus
            aria-label="Type your name to confirm"
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
        {error && (
          <p className="m-0 text-xs" role="alert" style={{ color: 'var(--dv-danger)' }}>
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="dv-btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="dv-btn danger" disabled={!confirmed || busy || rooms === null}>
            {busy ? <span className="dv-spinner" /> : 'Delete account'}
          </button>
        </div>
      </form>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Signing in from inside a room                                       */
/* ------------------------------------------------------------------ */

export type SignInReason = 'share' | 'save' | 'header'

const SIGN_IN_TITLES: Record<SignInReason, string> = {
  share: 'Sign in to share this room',
  save: 'Sign in to save this room',
  header: 'Sign in',
}

/**
 * The start screen's sign-in, over the room. Signing in swaps the guest session for the account,
 * which reopens the room as that account; a room the guest made moves to it (see claim_room).
 * Google leaves the page, so what to do afterwards is kept in a sign-in intent.
 */
export const SignInPanel: React.FC<{
  roomId: string
  reason: SignInReason
  /** The guest made this room, so it moves to the account. */
  claim: boolean
  guestName: string
  onClose: () => void
}> = ({ roomId, reason, claim, guestName, onClose }) => {
  const [step, setStep] = useState<'account' | 'forgot'>('account')
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const then = reason === 'share' ? 'share' : reason === 'save' ? 'settings' : undefined
    ;(claim ? startRoomClaim(roomId) : Promise.resolve(undefined))
      .then((token) => {
        if (cancelled) return
        setSignInIntent({ roomId, claim: token, then })
        setReady(true)
      })
      .catch((e) => !cancelled && setError(errorText(e)))
    return () => {
      cancelled = true
    }
  }, [roomId, reason, claim])

  return (
    <Modal title={SIGN_IN_TITLES[reason]} onClose={onClose}>
      {step === 'forgot' ? (
        <ForgotForm onBack={() => setStep('account')} />
      ) : (
        <>
          <p className="dv-sub -mt-2">
            {claim
              ? "Rooms belong to an account. Sign in or create one and this room moves to it. You'll come straight back here."
              : `You'll come straight back to this room, under your own name instead of “${guestName}”.`}
          </p>
          {error ? (
            <Alert>{error}</Alert>
          ) : ready ? (
            <AccountForm onForgot={() => setStep('forgot')} />
          ) : (
            <div className="flex justify-center py-6">
              <span className="dv-spinner" style={{ color: 'var(--dv-muted)' }} />
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

export const RoomsHome: React.FC = () => {
  const { user, profile, needsEmail, signOut } = useAuth()
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const [pickingTemplate, setPickingTemplate] = useState(false)
  const [query, setQuery] = useState('')
  const [settingsId, setSettingsId] = useState<string | null>(null)
  /** Owner leaving from the card menu: picking who takes over. */
  const [leavingId, setLeavingId] = useState<string | null>(null)
  const [profileSettingsOpen, setProfileSettingsOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const settingsRoom = rooms?.find((r) => r.roomId === settingsId) ?? null
  const leavingRoom = rooms?.find((r) => r.roomId === leavingId) ?? null

  const leaveActions = (room: RoomSummary): LeaveRoomActions => ({
    people: () => roomPeople(room.roomId),
    leave: async (newOwnerId) => {
      // Handing over tells the room, so the new owner gets the owner's controls right away.
      const left = newOwnerId
        ? await actAndNotify(
            room.roomId,
            () => leaveRoom(room.roomId, newOwnerId),
            'room:owner',
            (l) => ({ userId: newOwnerId, name: l.roomName }),
          )
        : await leaveRoom(room.roomId)
      setSettingsId(null)
      setLeavingId(null)
      setRooms((rs) => rs?.filter((r) => r.roomId !== room.roomId) ?? rs)
      setNotice(
        newOwnerId
          ? `You left “${room.roomName}”. ${left.newOwnerName ?? 'Your pick'} owns it now.`
          : `You left “${room.roomName}”.`,
      )
    },
  })

  const saveBanner = async (
    room: RoomSummary,
    color: string | null,
    pattern: RoomSummary['bannerPattern'],
    image: File | null,
    removeImage: boolean,
  ) => {
    const saved = await setRoomBanner(
      room.roomId,
      color,
      pattern,
      image,
      removeImage,
      room.bannerImagePath,
    )
    setRooms(
      (rs) =>
        rs?.map((r) =>
          r.roomId === room.roomId
            ? {
                ...r,
                bannerColor: saved.color,
                bannerPattern: saved.pattern,
                bannerImagePath: saved.imagePath,
              }
            : r,
        ) ?? rs,
    )
  }

  // From here we're not in the room, so each action briefly joins its channel to tell members.
  const settingsActions = (room: RoomSummary): RoomSettingsActions => ({
    // An untitled room is named instead. Only its owner is in it, so there's nobody to tell.
    rename: async (newName) => {
      const saved = room.unnamed
        ? await saveRoom(room.roomId, newName)
        : await actAndNotify(
            room.roomId,
            () => renameRoom(room.roomId, newName),
            'room:renamed',
            (n) => ({ name: n }),
          )
      setRooms(
        (rs) =>
          rs?.map((r) =>
            r.roomId === room.roomId
              ? { ...r, roomName: saved, unnamed: false, lastEditedAt: new Date().toISOString() }
              : r,
          ) ?? rs,
      )
      return saved
    },
    setGuestAccess: async (allow) => {
      await actAndNotify(
        room.roomId,
        () => setGuestAccess(room.roomId, allow),
        'room:guests',
        () => ({
          allow,
        }),
      )
      setRooms(
        (rs) => rs?.map((r) => (r.roomId === room.roomId ? { ...r, allowGuests: allow } : r)) ?? rs,
      )
    },
    access: {
      load: () => roomAccess(room.roomId),
      set: (change) =>
        actAndNotify(
          room.roomId,
          () => setRoomAccess(room.roomId, change),
          'room:access',
          (a) => ({ invitePolicy: a.invitePolicy, listsOwnerOnly: a.listsOwnerOnly }),
        ),
      resetInvite: () => resetRoomInvite(room.roomId),
    },
    remove: async () => {
      await actAndNotify(room.roomId, () => deleteRoom(room.roomId), 'room:deleted')
      setSettingsId(null)
      setRooms((rs) => rs?.filter((r) => r.roomId !== room.roomId) ?? rs)
      setNotice(`“${room.roomName}” was deleted.`)
    },
  })
  const [flash] = useState(peekFlash)
  useEffect(() => clearFlash(), [])

  useEffect(() => {
    if (!user) return
    myRooms(user.id)
      .then((r) => setRooms([...r].sort((a, b) => b.lastEditedAt.localeCompare(a.lastEditedAt))))
      .catch((e) => setError(errorText(e)))
  }, [user])

  const name = profile?.username ?? user?.email ?? ''
  const q = query.trim().toLowerCase()
  const shown = rooms?.filter((r) => !q || r.roomName.toLowerCase().includes(q)) ?? null

  return (
    <div className="dv-home dv-scroll">
      <header
        className="dv-home-bar dv-drag"
        style={{ paddingLeft: isElectron && /Mac/i.test(navigator.platform) ? 84 : undefined }}
      >
        <Brand />
        <div className="flex-1" />
        <button
          type="button"
          className="dv-me-btn"
          title="Your profile"
          aria-label={`Your profile (${name})`}
          onClick={() => setProfileSettingsOpen(true)}
        >
          <Avatar
            name={name}
            color={user ? colorFor(user.id) : 'var(--dv-muted)'}
            src={profile?.avatar_url}
          />
          <span className="max-sm:hidden">{name}</span>
        </button>
        <button className="dv-btn ghost" onClick={signOut}>
          <LogOut size={14} />
          <span className="max-sm:hidden">Sign out</span>
        </button>
        <ThemeButton />
      </header>

      <main className="dv-home-main">
        {flash && <Alert tone="info">{flash}</Alert>}
        {notice && <Alert tone="info">{notice}</Alert>}
        {needsEmail && <AddEmailBanner />}

        <div className="dv-home-head">
          <div className="flex min-w-0 flex-col gap-1">
            <h1>Your rooms</h1>
            <p className="dv-sub">
              You appear as {profile ? <strong>{profile.username}</strong> : 'yourself'} in every
              room.
            </p>
          </div>
          <div className="dv-home-actions">
            {rooms && rooms.length > 4 && (
              <label className="dv-search">
                <Search size={14} aria-hidden />
                <input
                  className="dv-input"
                  placeholder="Search rooms"
                  aria-label="Search rooms"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
            <button
              className="dv-btn primary"
              disabled={starting}
              onClick={async () => {
                setStarting(true)
                setStartError(null)
                try {
                  goToRoom((await createQuickRoom()).roomId)
                } catch (e) {
                  setStartError(errorText(e))
                  setStarting(false)
                }
              }}
            >
              {starting ? <span className="dv-spinner" /> : <Plus size={14} />}
              New room
            </button>
            <button
              className="dv-btn"
              disabled={starting}
              title="Start a room from a ready-made board or a copy of one of yours"
              onClick={() => {
                setStartError(null)
                setPickingTemplate(true)
              }}
            >
              <LayoutTemplate size={14} />
              From template
            </button>
          </div>
        </div>

        {error && <Alert>{error}</Alert>}
        {startError && <Alert>{startError}</Alert>}
        {pickingTemplate && user && (
          <BoardTemplatePicker
            title="New room from a template"
            intro="The room opens untitled, with these lists, labels, categories and card templates. Name it to keep it."
            userId={user.id}
            onPick={async (template) => {
              setStarting(true)
              const room = await createQuickRoom().catch((e) => {
                setStarting(false)
                throw e
              })
              try {
                await applyBoardTemplate(room.roomId, template)
              } catch (e) {
                setStarting(false)
                // Shown in the picker. The empty room still exists, under Untitled.
                throw new Error(
                  `${errorText(e)} An empty untitled room was made; open it to try again from its board.`,
                )
              }
              goToRoom(room.roomId)
            }}
            onClose={() => setPickingTemplate(false)}
          />
        )}

        {!error && (shown === null || shown.length > 0) && (
          <div className="dv-room-grid">
            {shown === null
              ? [0, 1, 2].map((i) => <RoomCardSkeleton key={i} />)
              : shown.map((r) => (
                  <RoomCard
                    key={r.roomId}
                    room={r}
                    actions={r.isOwner ? settingsActions(r) : undefined}
                    onSettings={() => {
                      setNotice(null)
                      setSettingsId(r.roomId)
                    }}
                    onOwnerLeave={() => {
                      setNotice(null)
                      setLeavingId(r.roomId)
                    }}
                    leave={() => leaveActions(r).leave()}
                  />
                ))}
          </div>
        )}

        {rooms && rooms.length > 0 && shown?.length === 0 && (
          <p className="dv-sub py-8 text-center">No rooms match “{query.trim()}”.</p>
        )}

        {rooms && rooms.length === 0 && (
          <div className="dv-empty">
            <span className="dv-choice-icon">
              <DoorOpen size={18} />
            </span>
            <span className="text-[15px] font-semibold">No rooms yet</span>
            <p className="dv-sub max-w-[360px]">
              Rooms you join or create will show up here. Open a link someone shared with you, or
              use <strong>New room</strong> to start your own.
            </p>
          </div>
        )}
      </main>
      <LegalLinks className="dv-home-footer" />

      {settingsRoom && (
        <Modal title="Room settings" onClose={() => setSettingsId(null)}>
          <p className="dv-sub -mt-2">
            <strong>{settingsRoom.roomName}</strong>. Only you can change these, because you created
            this room.
          </p>
          <RoomBannerSettings
            key={`banner-${settingsRoom.roomId}`}
            room={settingsRoom}
            save={(color, pattern, image, removeImage) =>
              saveBanner(settingsRoom, color, pattern, image, removeImage)
            }
          />
          <RoomSettingsForm
            key={settingsRoom.roomId}
            roomName={settingsRoom.roomName}
            allowGuests={settingsRoom.allowGuests}
            actions={settingsActions(settingsRoom)}
            leave={
              <LeaveRoomSection
                key={settingsRoom.roomId}
                roomName={settingsRoom.roomName}
                isOwner
                actions={leaveActions(settingsRoom)}
              />
            }
          />
        </Modal>
      )}
      {leavingRoom && (
        <Modal title="Leave room" onClose={() => setLeavingId(null)}>
          <p className="dv-sub -mt-2">
            <strong>{leavingRoom.roomName}</strong>
          </p>
          <LeaveRoomSection
            key={leavingRoom.roomId}
            roomName={leavingRoom.roomName}
            isOwner
            actions={leaveActions(leavingRoom)}
            startOpen
            divider={false}
            heading={false}
          />
        </Modal>
      )}
      {profileSettingsOpen && <ProfileSettings onClose={() => setProfileSettingsOpen(false)} />}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Password recovery                                                   */
/* ------------------------------------------------------------------ */

export const NewPasswordScreen: React.FC = () => {
  const { setNewPassword } = useAuth()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <AuthLayout>
      <div className="flex flex-col gap-2">
        <h2>Choose a new password</h2>
        <p className="dv-sub">You'll stay signed in on this device.</p>
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          try {
            await setNewPassword(password)
            goHome()
          } catch (err) {
            setError(errorText(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <Field label="New password" hint={`At least ${MIN_PASSWORD} characters.`}>
          {(id) => (
            <PasswordInput
              id={id}
              value={password}
              onChange={setPassword}
              autoFocus
              autoComplete="new-password"
            />
          )}
        </Field>
        {error && <Alert>{error}</Alert>}
        <Submit busy={busy} disabled={password.length < MIN_PASSWORD}>
          Save password
        </Submit>
      </form>
    </AuthLayout>
  )
}
