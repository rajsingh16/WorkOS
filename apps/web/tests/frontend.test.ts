import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  movement,
  canMove,
  preview,
  position,
  parsePath,
  eligible,
  allTasks,
  type Board,
  type Task,
  type Column,
} from '../src/domain.ts'
import { api, cache, logout, signIn } from '../src/api.ts'

const source = {
  id: 'a',
  title: 'Review',
  assigneeId: 'me',
  columnId: 'one',
  updatedAt: new Date().toISOString(),
  status: 'todo',
} as Task
const b = { ...source, id: 'b' },
  c = { ...source, id: 'c' }
const first = { id: 'one', status: 'todo', tasks: [b, source, c], taskCount: 3 } as Column
const second = {
  ...first,
  id: 'two',
  tasks: [{ ...b, id: 'd', columnId: 'two' }],
  taskCount: 1,
  wipLimit: 1,
}
const board: Board = {
  project: { id: 'p', name: 'test' },
  board: { id: 'x', name: 'test' },
  mutable: true,
  canManage: true,
  columns: [first, second],
}
test('paths retain tenant scope and reject arbitrary routes', () => {
  const org = randomUUID(),
    space = randomUUID(),
    project = randomUUID()
  assert.deepEqual(
    parsePath('/organizations/' + org + '/workspaces/' + space + '/projects/' + project + '/board'),
    { org, space, project },
  )
  assert.equal(parsePath('/other'), null)
})
test('position uses remaining neighbors, captures original version and never sends rank', () => {
  assert.deepEqual(movement(source, first, 1), {
    columnId: 'one',
    expectedColumnId: 'one',
    expectedUpdatedAt: source.updatedAt,
    position: { previousId: 'b', nextId: 'c' },
  })
  assert.equal(position([b, c], 0), 'start')
  assert.equal(position([b, c], 2), 'end')
  assert.equal(movement(source, second, 1).position, 'end')
})
test('same-status preview leaves the server snapshot intact and reflects actual WIP', () => {
  const next = preview(board, source, { columnId: 'two', index: 1 })
  assert.equal(next.columns[1].wipExceeded, true)
  assert.equal(next.columns[1].tasks[1].status, 'todo')
  assert.equal(allTasks(next).filter((t) => t.id === 'a').length, 1)
  assert.equal(first.tasks[1], source)
  assert.deepEqual(
    preview(board, source, { columnId: 'one', index: 0 }).columns[0].tasks.map((t) => t.id),
    ['a', 'b', 'c'],
  )
})
test('manager capabilities, assigned member, archived parents and legacy uninitialized tasks', () => {
  assert.ok(canMove(board, source, 'other'))
  const member = { ...board, canManage: false }
  assert.ok(canMove(member, source, 'me'))
  assert.ok(!canMove(member, source, 'other'))
  assert.ok(!canMove(member, { ...source, assigneeId: null }, 'me'))
  assert.ok(!canMove({ ...member, columns: [first] }, source, 'me'))
  assert.ok(!canMove({ ...board, mutable: false }, source, 'me'))
  const legacy = { ...board, board: null, columns: [], tasks: [source] }
  assert.ok(!canMove(legacy, source, 'me'))
  assert.deepEqual(allTasks(legacy), [source])
})
test('assignee list combines elevated roles and scoped memberships', () => {
  const people = ['owner', 'admin', 'manager', 'member', 'other'].map((role) => ({
    role,
    userId: role,
    name: role,
    email: '',
  }))
  assert.deepEqual(eligible(people, [{ userId: 'manager' }, { userId: 'member' }]), people.slice(0, 4))
})
test('concurrent 401s use one refresh, requests replay once and logout clears cached data', async (t) => {
  let refreshes = 0,
    calls = 0
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(options.credentials, 'include')
    const success = (data: unknown) => Response.json({ success: true, data })
    const user = { id: 'me' }
    if (url.endsWith('/login')) return success({ accessToken: 'first', user })
    if (url.endsWith('/refresh')) {
      refreshes++
      return success({ accessToken: 'second' })
    }
    if (url.endsWith('/me')) return success({ user })
    if (url.endsWith('/logout')) return success({})
    calls++
    return new Headers(options.headers).get('authorization') === 'Bearer second'
      ? success(42)
      : Response.json({ success: false }, { status: 401 })
  })
  await signIn(false, {})
  assert.deepEqual(await Promise.all([api('/a'), api('/b')]), [42, 42])
  assert.equal(refreshes, 1)
  assert.equal(calls, 4)
  cache.setQueryData(['private'], true)
  await logout()
  assert.equal(cache.getQueryData(['private']), undefined)
  await assert.rejects(api('/a'), { status: 401 })
})
