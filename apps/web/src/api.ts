import { QueryClient } from '@tanstack/react-query'
import type { User } from './domain'

export const cache = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, staleTime: 15000 },
    mutations: { retry: false },
  },
})
const base = import.meta.env?.VITE_API_URL || '/api/v1'
let token = '',
  identity = '',
  generation = 0,
  pending: Promise<User> | undefined
export const sessionVersion = () => generation
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Unable to finish this request. Please refresh and try again.'
async function request<T>(path: string, method: string, body?: unknown, access?: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(base + path, {
      method,
      credentials: 'include',
      headers: {
        ...(access ? { Authorization: 'Bearer ' + access } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    throw new ApiError(0, 'Connection interrupted. Refresh to check your changes before retrying.')
  }
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.success) {
    const fallback: Record<number, string> = {
      400: 'Check your entries.',
      401: 'Please sign in again.',
      403: 'You do not have permission.',
      404: 'This resource is unavailable.',
      409: 'The workflow changed. Review the latest board and try again.',
    }
    const detail = json?.errors?.[0]?.message || json?.message || json?.error?.message
    throw new ApiError(
      res.status,
      res.status >= 500
        ? 'The server could not complete this request.'
        : detail || fallback[res.status] || 'Unexpected response from the server.',
    )
  }
  return json.data
}
function clear() {
  generation++
  token = ''
  identity = ''
  cache.clear()
}
function refresh() {
  if (!pending) {
    const version = generation
    pending = request<{ accessToken: string }>('/auth/refresh', 'POST')
      .then(async (data) => {
        const { user } = await request<{ user: User }>('/auth/me', 'GET', undefined, data.accessToken)
        if (version !== generation || (identity && identity !== user.id))
          throw new ApiError(401, 'Session changed.')
        token = data.accessToken
        identity = user.id
        return user
      })
      .finally(() => {
        pending = undefined
      })
  }
  return pending
}
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (!token) throw new ApiError(401, 'Please sign in again.')
  const version = generation,
    initial = token
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await request<T>(path, method, body, token)
      if (version !== generation) throw new ApiError(401, 'Session changed.')
      return data
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401 || version !== generation) throw e
      if (!attempt) {
        try {
          if (token === initial) await refresh()
          if (version === generation) continue
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401) throw error
        }
      }
      if (version === generation) {
        clear()
        window.dispatchEvent(new Event('expired'))
      }
      throw e
    }
  }
  throw new ApiError(401, 'Session expired.')
}
export async function signIn(register: boolean, body: unknown) {
  const result = await request<{ user: User; accessToken: string }>(
    register ? '/auth/register' : '/auth/login',
    'POST',
    body,
  )
  clear()
  token = result.accessToken
  identity = result.user.id
  return result.user
}
export async function restore() {
  return refresh()
}
export async function logout() {
  clear()
  await pending?.catch(() => {})
  await request('/auth/logout', 'POST')
}
export async function pages<T>(path: string) {
  const items: T[] = []
  for (let page = 1; ; page++) {
    const result = await api<{ items: T[]; total: number }>(
      path + (path.includes('?') ? '&' : '?') + 'limit=100&page=' + page,
    )
    items.push(...result.items)
    if (items.length >= result.total || !result.items.length) return items
  }
}
