import { useState, type FormEvent } from 'react'
import { Archive, ArrowLeft, ArrowRight, MoveRight } from 'lucide-react'
import { api, ApiError, message } from './api'
import {
  statuses,
  priorities,
  position,
  movement,
  taskCode,
  type Board,
  type Column,
  type Drop,
  type Member,
  type Task,
  type User,
} from './domain'
import { Modal } from './ui'

type Common = {
  path: string
  board: Board
  busy: boolean
  close: () => void
  error: string
  save: (run: () => Promise<unknown>) => Promise<void>
}
export function Options({ values }: { values?: readonly string[] }) {
  return values
    ? values.map((v) => (
        <option key={v} value={v}>
          {v[0].toUpperCase() + v.slice(1)}
        </option>
      ))
    : Object.entries(statuses).map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))
}
export function ColumnForm({
  column: c,
  board,
  path,
  busy,
  error,
  close,
  save,
  filtered,
}: Common & { column?: Column; filtered: boolean }) {
  const url = path + '/board/columns' + (c ? '/' + c.id : '')
  const [color, setColor] = useState(c?.color || '')
  const index = board.columns.findIndex((v) => v.id === c?.id)
  function reorder(by: number) {
    const pos = position(
      board.columns.filter((v) => v.id !== c?.id),
      index + by,
    )
    void save(() => api(url + '/move', 'PATCH', { position: pos }))
  }
  return (
    <Modal title={c ? 'Column settings' : 'Add column'} busy={busy} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          void save(() =>
            api(url, c ? 'PATCH' : 'POST', {
              name: data.get('name'),
              ...(c ? {} : { status: data.get('status') }),
              color: color || null,
              wipLimit: Number(data.get('limit')) || null,
            }),
          )
        }}
      >
        <label>
          Column name
          <input name="name" required maxLength={100} defaultValue={c?.name} />
        </label>
        <label>
          Workflow status
          <select name="status" disabled={!!c} defaultValue={c?.status}>
            <Options />
          </select>
        </label>
        <label>
          Work in progress limit
          <input
            type="number"
            name="limit"
            min={1}
            max={10000}
            placeholder="No limit"
            defaultValue={c?.wipLimit ?? ''}
          />
        </label>
        <div className="colors">
          <label>
            Color
            <input type="color" value={color || '#64748b'} onChange={(e) => setColor(e.target.value)} />
          </label>
          <button type="button" disabled={!color} onClick={() => setColor('')}>
            {color || 'Automatic'} · Reset
          </button>
        </div>
        {error && <span role="alert">{error}</span>}
        <button className="primary" disabled={busy}>
          {c ? 'Save changes' : 'Create column'}
        </button>
      </form>
      {c && (
        <>
          <div className="tools">
            <button disabled={busy || filtered || index === 0} onClick={() => reorder(-1)}>
              <ArrowLeft />
              Move left
            </button>
            <button
              disabled={busy || filtered || index === board.columns.length - 1}
              onClick={() => reorder(1)}
            >
              Move right
              <ArrowRight />
            </button>
          </div>
          {c.defaultFor ? (
            <p>Default columns cannot be archived.</p>
          ) : c.taskCount ? (
            <p>Move all active tasks before archiving this column.</p>
          ) : (
            <button disabled={busy} onClick={() => save(() => api(url + '/archive', 'POST', {}))}>
              <Archive />
              Archive column
            </button>
          )}
        </>
      )}
    </Modal>
  )
}

function local(value?: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
function iso(value: string, previous?: string | null) {
  return value === local(previous) ? (previous ?? null) : value ? new Date(value).toISOString() : null
}
type TaskProps = Common & {
  task?: Task
  column?: Column
  user: User
  people: Member[]
  choices: Member[]
  movable: boolean
  onMove: () => void
}
export function TaskForm({
  task: t,
  column,
  user,
  board,
  people,
  choices,
  movable,
  onMove,
  busy,
  error,
  save,
  close,
  path,
}: TaskProps) {
  const [invalid, warn] = useState(''),
    [created, setCreated] = useState(false)
  const manage = board.mutable && board.canManage
  const statusAllowed = manage || (board.mutable && t?.assigneeId === user.id)
  const url = path + '/tasks' + (t ? '/' + t.id : '')
  const assignee = people.find((m) => m.userId === t?.assigneeId)
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || created) return
    const fields = new FormData(e.currentTarget)
    const get = (key: string) => String(fields.get(key) ?? '').trim()
    const status = get('status')
    if (!manage) {
      if (t && statusAllowed) void save(() => api(url + '/status', 'PATCH', { status }))
      return
    }
    const details = {
      title: get('title'),
      description: get('description') || null,
      startAt: iso(get('start'), t?.startAt),
      dueAt: iso(get('due'), t?.dueAt),
    }
    if (!details.title) return warn('Enter a title.')
    if (details.startAt && details.dueAt && Date.parse(details.startAt) > Date.parse(details.dueAt))
      return warn('Due date cannot be earlier than start date.')
    warn('')
    const priority = get('priority'),
      assigneeId = get('assignee') || null
    void save(async () => {
      if (!t) {
        const card = await api<Task>(url, 'POST', { ...details, priority, status, assigneeId })
        setCreated(true)
        if (column && column.status === status && card.columnId !== column.id) {
          try {
            await api(
              url + '/' + card.id + '/move',
              'PATCH',
              movement(card, column, column.tasks.length),
            )
          } catch (e) {
            throw new ApiError(
              409,
              'Task created. Placement failed. Move the existing card instead of creating it again. ' +
                message(e),
            )
          }
        }
        return
      }
      const changes = Object.fromEntries(
        Object.entries(details).filter(([key, v]) => t[key as keyof Task] !== v),
      )
      try {
        if (Object.keys(changes).length) await api(url, 'PATCH', changes)
        if (priority !== t.priority) await api(url + '/priority', 'PATCH', { priority })
        if (assigneeId !== t.assigneeId) await api(url + '/assignee', 'PATCH', { assigneeId })
        if (status !== t.status) await api(url + '/status', 'PATCH', { status })
      } catch (e) {
        throw new ApiError(
          e instanceof ApiError ? e.status : 0,
          'Some changes may have been saved. Review the task before retrying. ' + message(e),
        )
      }
    })
  }
  return (
    <Modal
      title={t ? 'Task #' + taskCode(t) : column ? 'Add task · ' + column.name : 'Add task'}
      drawer
      busy={busy}
      close={close}
    >
      <form onSubmit={submit}>
        <label>
          Title
          <textarea
            name="title"
            rows={2}
            required
            maxLength={200}
            defaultValue={t?.title}
            readOnly={!manage}
            placeholder="What needs to be done?"
          />
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={4}
            maxLength={5000}
            defaultValue={t?.description ?? ''}
            readOnly={!manage}
          />
        </label>
        <div className="pair">
          <label>
            Status
            <select
              name="status"
              disabled={!statusAllowed}
              defaultValue={t?.status || column?.status || 'todo'}
            >
              <Options />
            </select>
          </label>
          <label>
            Priority
            <select name="priority" disabled={!manage} defaultValue={t?.priority || 'medium'}>
              <Options values={priorities} />
            </select>
          </label>
        </div>
        <label>
          Assignee
          <select name="assignee" defaultValue={t?.assigneeId || ''} disabled={!manage}>
            <option value="">Unassigned</option>
            {t?.assigneeId && !choices.some((m) => m.userId === t.assigneeId) && (
              <option value={t.assigneeId}>{assignee?.name || 'Unavailable member'}</option>
            )}
            {choices.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name} · {m.email}
              </option>
            ))}
          </select>
        </label>
        <label>
          Start date
          <input
            type="datetime-local"
            name="start"
            readOnly={!manage}
            defaultValue={local(t?.startAt)}
          />
        </label>
        <label>
          Due date
          <input type="datetime-local" name="due" readOnly={!manage} defaultValue={local(t?.dueAt)} />
        </label>
        {t && (
          <div className="dates">
            Created {new Date(t.createdAt).toLocaleString()}
            <br />
            Updated {new Date(t.updatedAt).toLocaleString()}
            {t.completedAt && (
              <>
                <br />
                Completed {new Date(t.completedAt).toLocaleString()}
              </>
            )}
          </div>
        )}
        {(invalid || error) && <span role="alert">{invalid || error}</span>}
        {statusAllowed && (
          <button className="primary" disabled={busy || created}>
            {busy ? 'Saving…' : !t ? 'Create task' : manage ? 'Save changes' : 'Update status'}
          </button>
        )}
      </form>
      <div className="tools">
        {movable && (
          <button disabled={busy} onClick={onMove}>
            <MoveRight />
            Move task
          </button>
        )}
        {manage && t && (
          <button disabled={busy} onClick={() => save(() => api(url + '/archive', 'POST', {}))}>
            <Archive />
            Archive task
          </button>
        )}
      </div>
    </Modal>
  )
}
export function MoveForm({
  task,
  board,
  busy,
  error,
  close,
  move,
}: Common & { task: Task; move: (task: Task, drop: Drop) => void }) {
  const columns = board.columns.filter((c) => board.canManage || c.id !== task.columnId)
  const [id, choose] = useState(columns[0]?.id)
  const others = columns.find((c) => c.id === id)?.tasks.filter((t) => t.id !== task.id) ?? []
  return (
    <Modal title="Move task" busy={busy} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          move(task, { columnId: id, index: Number(new FormData(e.currentTarget).get('position')) })
        }}
      >
        <label>
          Destination
          <select value={id} onChange={(e) => choose(e.target.value)}>
            {columns.map((c) => (
              <option value={c.id} key={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Position
          <select name="position" key={id} defaultValue={others.length}>
            {others.map((t, i) => (
              <option value={i} key={t.id}>
                Before {t.title}
              </option>
            ))}
            <option value={others.length}>At end</option>
          </select>
        </label>
        {error && <span role="alert">{error}</span>}
        <button disabled={busy} className="primary">
          Move task
        </button>
      </form>
    </Modal>
  )
}
