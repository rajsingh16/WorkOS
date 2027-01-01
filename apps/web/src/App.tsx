import { useEffect, useState, type FormEvent } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ArrowRight, Eye, EyeOff, Sun, Moon } from 'lucide-react'
import { ApiError, cache, logout, message, restore, signIn } from './api'
import { Brand, State } from './ui'
import Shell from './Shell'
import type { User } from './domain'
import './App.css'

function Auth({ login, notice }: { login: (u: User) => void; notice: string }) {
  const [register, setRegister] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [visible, show] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      login(await signIn(register, Object.fromEntries(new FormData(event.currentTarget))))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="auth">
      <div className="auth-side">
        <Brand />
        <form onSubmit={submit}>
          <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
          <p>{register ? 'Get started with your organization.' : 'Sign in to your WorkOS account.'}</p>
          {(error || notice) && (
            <p className="error" role="alert">
              {error || notice}
            </p>
          )}
          {register && (
            <>
              <label>
                Full name
                <input name="name" required minLength={2} maxLength={80} autoComplete="name" />
              </label>
              <label>
                Organization name
                <input
                  name="organizationName"
                  required
                  minLength={2}
                  maxLength={80}
                  autoComplete="organization"
                />
              </label>
            </>
          )}
          <label>
            Email address
            <input
              name="email"
              autoComplete="email"
              type="email"
              required
              maxLength={254}
              placeholder="you@company.com"
            />
          </label>
          <label>
            Password
            <span className="password">
              <input
                name="password"
                type={visible ? 'text' : 'password'}
                required
                autoComplete={register ? 'new-password' : 'current-password'}
                minLength={register ? 12 : 1}
                maxLength={128}
                placeholder={register ? 'At least 12 characters' : 'Enter your password'}
              />
              <button
                className="icon"
                type="button"
                aria-label={visible ? 'Hide password' : 'Show password'}
                onClick={() => show(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </span>
          </label>
          <button className="primary" disabled={busy}>
            {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
            <ArrowRight />
          </button>
          <div className="switch">
            {register ? 'Already have an account?' : 'New to WorkOS?'}{' '}
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => {
                setRegister(!register)
                setError('')
                show(false)
              }}
            >
              {register ? 'Sign in' : 'Create account'}
            </button>
          </div>
        </form>
      </div>
      <div className="art">
        <div>
          <span>WORKOS / PROJECT BOARDS</span>
          <h2>
            Make space
            <br />
            for progress.
          </h2>
        </div>
      </div>
    </main>
  )
}

export default function App() {
  const [user, setUser] = useState<User | null>(),
    [notice, setNotice] = useState('')
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark')
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, [dark])
  useEffect(() => {
    let active = true
    const expired = () => {
      setUser(null)
      setNotice('Your session expired. Please sign in again.')
    }
    window.addEventListener('expired', expired)
    restore()
      .then((u) => {
        if (active) setUser(u)
      })
      .catch((e) => {
        if (active) {
          setUser(null)
          if (!(e instanceof ApiError && e.status === 401)) setNotice(message(e))
        }
      })
    return () => {
      active = false
      window.removeEventListener('expired', expired)
    }
  }, [])
  async function exit() {
    setUser(undefined)
    setNotice('')
    try {
      await logout()
    } catch {
      setNotice(
        'Local data cleared. Server logout failed. Check your connection and retry before leaving this device.',
      )
    }
    history.replaceState(null, '', '/')
    setUser(null)
  }
  const theme = (
    <button
      className="icon theme"
      aria-label={dark ? 'Light theme' : 'Dark theme'}
      onClick={() => setDark(!dark)}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
  return (
    <QueryClientProvider client={cache}>
      {user === undefined ? (
        <State text="Connecting to WorkOS…" />
      ) : user ? (
        <Shell user={user} theme={theme} exit={exit} />
      ) : (
        <>
          {theme}
          <Auth
            notice={notice}
            login={(u) => {
              setNotice('')
              setUser(u)
            }}
          />
        </>
      )}
    </QueryClientProvider>
  )
}
