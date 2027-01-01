import { useEffect, useRef, useState } from 'react'
import { useQuery, useIsMutating, useMutation } from '@tanstack/react-query'
import { Archive, Filter, LockKeyhole, Pencil, Plus, RefreshCw, Search, X } from 'lucide-react'
import { api, cache, message, ApiError, pages, sessionVersion } from './api'
import {
  allTasks,
  canMove,
  movement,
  preview,
  priorities,
  statuses,
  type Board,
  type Drop,
  type Member,
  type Task,
  type User,
} from './domain'
import { Modal, State } from './ui'
import Lanes, { Card } from './Lanes'
import { ColumnForm, TaskForm, MoveForm, Options } from './Forms'

type Props = { path: string; user: User; people: Member[]; choices: Member[]; directoryError: boolean }
type Panel = { type: 'create' | 'task' | 'column' | 'archive' | 'rename' | 'move'; id?: string }
type Job = { run: () => Promise<unknown>; optimistic?: Board; keep?: boolean }
const empty = { search: '', priority: '', assignee: '', status: '' }
export default function BoardPage(props: Props) {
  const { path, people, user, choices } = props
  const [panel, open] = useState<Panel>(),
    [notice, say] = useState(''),
    [error, fail] = useState(''),
    [show, toggle] = useState(false)
  const [filters, set] = useState(empty)
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => say(''), 3000)
    return () => clearTimeout(id)
  }, [notice])
  const key = [path, 'board'],
    url = path + '/board'
  const locked = useRef(false)
  const busy = useIsMutating({ mutationKey: key }) > 0
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<Board>(url),
    enabled: !busy,
    staleTime: 10000,
    refetchOnMount: 'always',
  })
  const archive = useQuery({
    queryKey: [path, 'archive'],
    enabled: panel?.type === 'archive' && !busy,
    queryFn: async () =>
      (await pages<Task>(path + '/tasks?includeArchived=true')).filter((t) => t.archivedAt),
  })
  const board = query.data
  const close = () => {
    open(undefined)
    fail('')
  }
  const mutation = useMutation({
    mutationKey: key,
    mutationFn: async (job: Job) => {
      const version = sessionVersion()
      await cache.cancelQueries({ queryKey: key })
      if (version !== sessionVersion()) return
      if (job.optimistic) cache.setQueryData(key, job.optimistic)
      try {
        await job.run()
        if (!job.keep) close()
        say('Changes saved')
      } catch (e) {
        if (version !== sessionVersion()) return
        if (job.optimistic) cache.setQueryData(key, board)
        const conflict = e instanceof ApiError && e.status === 409
        if (conflict) open(undefined)
        fail(
          conflict ? 'The workflow changed. Review the board and try again. ' + message(e) : message(e),
        )
      } finally {
        if (version === sessionVersion()) {
          await cache.invalidateQueries({ queryKey: [path, 'archive'], refetchType: 'none' })
          await query.refetch()
        }
      }
    },
  })
  async function save(run: Job['run'], optimistic?: Board, keep = false) {
    if (locked.current || busy || cache.isMutating({ mutationKey: key }) || !board?.mutable) return
    locked.current = true
    say('')
    fail('')
    try {
      await mutation.mutateAsync({ run, optimistic, keep })
    } finally {
      locked.current = false
    }
  }
  if (query.error)
    return <State text={error || message(query.error)} retry={() => void query.refetch()} />
  if (!board) return <State text="Loading board…" />
  const manage = board.canManage && board.mutable
  const { columns } = board
  const tasks = allTasks(board)
  const filtered = Object.values(filters).some(Boolean)
  const visible = (t: Task) =>
    (!filters.search ||
      (t.title + ' ' + t.id)
        .toLowerCase()
        .includes(filters.search.trim().replace(/^#/, '').toLowerCase())) &&
    (!filters.priority || t.priority === filters.priority) &&
    (!filters.status || t.status === filters.status) &&
    (!filters.assignee || (t.assigneeId || 'none') === filters.assignee)
  const selected = tasks.find((t) => t.id === panel?.id),
    column = columns.find((c) => c.id === panel?.id)
  const draggable = (t: Task) => !busy && !filtered && !query.isFetching && canMove(board, t, user.id)
  function move(task: Task, drop: Drop) {
    const target = columns.find((c) => c.id === drop.columnId)
    if (!target || !board || !draggable(task) || (!manage && task.columnId === target.id)) return
    const payload = movement(task, target, drop.index)
    void save(
      () => api(path + '/tasks/' + task.id + '/move', 'PATCH', payload),
      preview(board, task, drop),
    )
  }
  const common = { busy, close, error, save, path, board }
  const field = (name: keyof typeof filters) => ({
    value: filters[name],
    onChange: (e: { target: { value: string } }) => set({ ...filters, [name]: e.target.value }),
  })
  return (
    <div className="board" aria-busy={busy}>
      <div className="row heading">
        <div>
          <h1>
            {board.board?.name || board.project.name}
            {board.board && manage && (
              <button
                className="icon"
                disabled={busy}
                aria-label="Rename board"
                onClick={() => open({ type: 'rename' })}
              >
                <Pencil />
              </button>
            )}
          </h1>
          <small>
            {filtered ? tasks.filter(visible).length + ' of ' : ''}
            {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
            {board.board ? ' · ' + columns.length + ' columns' : ''}
          </small>
        </div>
        {manage && (
          <button disabled={busy} className="primary" onClick={() => open({ type: 'create' })}>
            <Plus />
            Add task
          </button>
        )}
      </div>
      {!board.mutable && (
        <div className="banner">
          <LockKeyhole />
          Read only · The project or workspace is archived.
        </div>
      )}
      {props.directoryError && (
        <div className="banner">
          Member list unavailable. <button onClick={() => void cache.invalidateQueries()}>Retry</button>
        </div>
      )}
      <div className="tools">
        <label className="search">
          <Search />
          <input
            type="search"
            placeholder="Search tasks or ID"
            aria-label="Search tasks or ID"
            {...field('search')}
          />
        </label>
        <button aria-expanded={show} onClick={() => toggle(!show)}>
          <Filter />
          Filters
        </button>
        {filtered && (
          <button className="link" onClick={() => set(empty)}>
            Clear
          </button>
        )}
        <span className="spacer" />
        {manage && board.board && (
          <button disabled={busy} onClick={() => open({ type: 'column' })}>
            <Plus />
            Add column
          </button>
        )}
        {manage && (
          <button
            className="icon"
            aria-label="View archive"
            title="View archive"
            disabled={busy}
            onClick={() => open({ type: 'archive' })}
          >
            <Archive />
          </button>
        )}
        <button
          className="icon"
          aria-label="Refresh board"
          disabled={busy || query.isFetching}
          onClick={() => {
            fail('')
            say('')
            void cache.invalidateQueries()
          }}
        >
          <RefreshCw className={query.isFetching ? 'spin' : ''} />
        </button>
      </div>
      {show && (
        <div className="tools filters">
          <select aria-label="Priority filter" {...field('priority')}>
            <option value="">All priorities</option>
            <Options values={priorities} />
          </select>
          <select aria-label="Assignee filter" {...field('assignee')}>
            <option value="">All assignees</option>
            <option value="none">Unassigned</option>
            {people.map((p) => (
              <option value={p.userId} key={p.userId}>
                {p.name}
              </option>
            ))}
          </select>
          <select aria-label="Status filter" {...field('status')}>
            <option value="">All statuses</option>
            <Options />
          </select>
        </div>
      )}
      {filtered && (
        <small className="hint">
          Clear filters to move tasks or reorder columns. Column totals include hidden cards.
        </small>
      )}
      {!panel && (error || notice || busy) && (
        <div className={'toast ' + (error ? 'error' : '')} role={error ? 'alert' : 'status'}>
          {busy ? 'Saving…' : error || notice}
          {!busy && (
            <button
              className="icon"
              aria-label="Dismiss"
              onClick={() => {
                say('')
                fail('')
              }}
            >
              <X />
            </button>
          )}
        </div>
      )}
      {board.board ? (
        <Lanes
          columns={columns}
          manage={manage}
          busy={busy}
          visible={visible}
          people={people}
          move={move}
          draggable={draggable}
          filtered={filtered}
          edit={(id) => open({ type: 'column', id })}
          create={(id) => open({ type: 'create', id })}
          inspect={(id) => open({ type: 'task', id })}
        />
      ) : (
        <div className="uninitialized">
          <h2>Set up your board</h2>
          <p>
            {manage
              ? 'Organize existing tasks into four starting columns.'
              : 'A project manager can initialize this board.'}
          </p>
          {manage && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => save(() => api(url + '/initialize', 'POST', {}))}
            >
              Initialize board
            </button>
          )}
          <div className="loose">
            {tasks.filter(visible).map((t) => (
              <div key={t.id}>
                <small>{statuses[t.status]}</small>
                <Card task={t} people={people} inspect={() => open({ type: 'task', id: t.id })} />
              </div>
            ))}
          </div>
        </div>
      )}
      {panel?.type === 'rename' && (
        <Modal title="Rename board" close={close} busy={busy}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const name = new FormData(e.currentTarget).get('name')
              void save(() => api(url, 'PATCH', { name }))
            }}
          >
            <label>
              Board name
              <input name="name" required maxLength={100} defaultValue={board.board?.name} />
            </label>
            {error && <span role="alert">{error}</span>}
            <button className="primary" disabled={busy}>
              Save name
            </button>
          </form>
        </Modal>
      )}
      {panel?.type === 'archive' && (
        <Modal title="Archive" close={close} busy={busy}>
          {error && <p role="alert">{error}</p>}
          <h3>Columns</h3>
          {board.archivedColumns?.length
            ? board.archivedColumns.map((c) => (
                <div className="person" key={c.id}>
                  {c.name}
                  <button
                    disabled={busy}
                    onClick={() =>
                      save(() => api(url + '/columns/' + c.id + '/restore', 'POST', {}), undefined, true)
                    }
                  >
                    Restore
                  </button>
                </div>
              ))
            : 'No archived columns.'}
          <h3>Tasks</h3>
          {archive.error
            ? message(archive.error)
            : !archive.data
              ? 'Loading…'
              : archive.data.length
                ? archive.data.map((t) => (
                    <div className="person" key={t.id}>
                      {t.title}
                      <button
                        disabled={busy}
                        onClick={() =>
                          save(
                            () => api(path + '/tasks/' + t.id + '/restore', 'POST', {}),
                            undefined,
                            true,
                          )
                        }
                      >
                        Restore
                      </button>
                    </div>
                  ))
                : 'No archived tasks.'}
        </Modal>
      )}
      {panel?.type === 'column' && <ColumnForm {...common} column={column} filtered={filtered} />}
      {(panel?.type === 'create' || (panel?.type === 'task' && selected)) && (
        <TaskForm
          {...common}
          task={selected}
          column={column}
          people={people}
          choices={choices}
          user={user}
          movable={!!selected && !filtered && canMove(board, selected, user.id)}
          onMove={() => open({ type: 'move', id: selected?.id })}
        />
      )}
      {panel?.type === 'move' && selected && <MoveForm {...common} task={selected} move={move} />}
    </div>
  )
}
