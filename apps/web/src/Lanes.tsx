import { useState, useEffect, useRef, type KeyboardEvent } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragMoveEvent,
} from '@dnd-kit/core'
import {
  CalendarDays,
  CheckCircle2,
  ChevronsDown,
  ChevronsUp,
  Equal,
  Ellipsis,
  Flame,
  GripVertical,
  Plus,
  TriangleAlert,
} from 'lucide-react'
import { dueText, statuses, taskCode, type Column, type Drop, type Member, type Task } from './domain'
import { Avatar } from './ui'

type Props = {
  columns: Column[]
  people: Member[]
  manage: boolean
  busy: boolean
  filtered: boolean
  visible: (t: Task) => boolean
  draggable: (t: Task) => boolean
  move: (t: Task, d: Drop) => void
  create: (id: string) => void
  edit: (id: string) => void
  inspect: (id: string) => void
}
type Selection = { task: Task; drop?: Drop; keyboard?: boolean }
const colors = { todo: '#8190a5', in_progress: '#3575d8', in_review: '#9861c8', done: '#16966d' }
const icons = { low: ChevronsDown, medium: Equal, high: ChevronsUp, urgent: Flame }

export function Card({
  task: t,
  people,
  inspect,
}: {
  task: Task
  people: Member[]
  inspect?: () => void
}) {
  const name = t.assigneeId
    ? people.find((m) => m.userId === t.assigneeId)?.name || 'Unavailable member'
    : 'Unassigned'
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!t.dueAt || t.status === 'done') return
    const delay = Date.parse(t.dueAt) - now
    if (delay < 0) return
    const id = setTimeout(() => tick(Date.now()), Math.min(delay + 1, 2147483647))
    return () => clearTimeout(id)
  }, [now, t.dueAt, t.status])
  const done = t.status === 'done',
    late = !done && t.dueAt && Date.parse(t.dueAt) < now
  const Priority = icons[t.priority]
  return (
    <button className="card" onClick={inspect} disabled={!inspect} tabIndex={inspect ? 0 : -1}>
      <span className="card-id">
        #{taskCode(t)}
        {done && <CheckCircle2 className="done" aria-label="Completed" />}
      </span>
      <strong>{t.title}</strong>
      <span className="facts">
        <span className={'priority ' + t.priority}>
          <Priority />
          {t.priority}
        </span>
        {t.dueAt && (
          <span className={late ? 'late' : ''} title={new Date(t.dueAt).toLocaleString()}>
            <CalendarDays />
            {late ? 'Overdue · ' : ''}
            {dueText(t.dueAt)}
          </span>
        )}
      </span>
      <span className="assigned">
        <Avatar name={t.assigneeId && name !== 'Unavailable member' ? name : undefined} />
        <span>{name}</span>
      </span>
    </button>
  )
}

function Item({ t, p, keys }: { t: Task; p: Props; keys: (e: KeyboardEvent, t: Task) => void }) {
  const enabled = p.draggable(t)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: t.id,
    disabled: !enabled,
    data: { task: t },
  })
  return (
    <div ref={setNodeRef} data-task={t.id} className={'item ' + (isDragging ? 'dragging' : '')}>
      <Card task={t} people={p.people} inspect={p.busy ? undefined : () => p.inspect(t.id)} />
      {enabled && (
        <button
          ref={setActivatorNodeRef}
          className="grip icon"
          {...attributes}
          {...listeners}
          aria-label={'Move ' + t.title}
          aria-describedby="instructions"
          onKeyDown={(e) => keys(e, t)}
        >
          <GripVertical />
        </button>
      )}
    </div>
  )
}

function Lane({
  c,
  p,
  selection,
  keys,
}: {
  c: Column
  p: Props
  selection?: Selection
  keys: (e: KeyboardEvent, t: Task) => void
}) {
  const { setNodeRef } = useDroppable({ id: c.id })
  const tasks = c.tasks.filter(p.visible),
    drop = selection?.drop
  const hover = drop?.columnId === c.id
  const others = tasks.filter((t) => t.id !== selection?.task.id)
  return (
    <section
      ref={setNodeRef}
      data-column={c.id}
      className={'lane ' + (hover ? 'over' : '')}
      aria-label={c.name}
    >
      <div className="lane-title">
        <i style={{ backgroundColor: c.color || colors[c.status] }} />
        <h2 title={statuses[c.status]}>{c.name}</h2>
        <span className={'count ' + (c.wipExceeded ? 'warn' : '')}>
          {p.filtered ? tasks.length + ' of ' : ''}
          {c.taskCount}
          {c.wipLimit ? ' / ' + c.wipLimit : ''}
        </span>
        {p.manage && (
          <>
            <button
              className="icon"
              disabled={p.busy}
              aria-label={'Add task to ' + c.name}
              onClick={() => p.create(c.id)}
            >
              <Plus />
            </button>
            <button
              className="icon"
              disabled={p.busy}
              aria-label={c.name + ' settings'}
              onClick={() => p.edit(c.id)}
            >
              <Ellipsis />
            </button>
          </>
        )}
      </div>
      {!c.defaultFor && <small className="mapping">{statuses[c.status]}</small>}
      {c.wipExceeded && (
        <div className="warn">
          <TriangleAlert />
          Above WIP limit
        </div>
      )}
      <div className="stack">
        {tasks.map((t) => (
          <div key={t.id} className={hover && others[drop.index]?.id === t.id ? 'before' : ''}>
            <Item t={t} p={p} keys={keys} />
          </div>
        ))}
        {hover && drop.index === others.length && <div className="line" />}
        {!tasks.length && (
          <div className="empty">{p.filtered ? 'No matching tasks' : 'No tasks yet'}</div>
        )}
        {p.manage && (
          <button className="quick" disabled={p.busy} onClick={() => p.create(c.id)}>
            <Plus />
            Add task
          </button>
        )}
      </div>
    </section>
  )
}

export default function Lanes(p: Props) {
  const [selection, select] = useState<Selection>()
  const pointerY = useRef<number | undefined>(undefined)
  const grabbed = useRef<Task | undefined>(undefined)
  useEffect(() => {
    const track = (e: PointerEvent) => {
      pointerY.current = e.clientY
    }
    window.addEventListener('pointermove', track)
    return () => window.removeEventListener('pointermove', track)
  }, [])
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  function target(e: DragMoveEvent) {
    const t: Task = e.active.data.current?.task
    const columnId = String(e.over?.id)
    const node = document.querySelector<HTMLElement>('[data-column="' + columnId + '"]')
    if (!node || (!p.manage && columnId === t.columnId)) return
    const rect = e.active.rect.current.initial
    const point = e.activatorEvent as PointerEvent
    const y = pointerY.current ?? (point.clientY ?? rect?.top ?? 0) + e.delta.y
    const nodes = Array.from(node.querySelectorAll<HTMLElement>('[data-task]')).filter(
      (n) => n.dataset.task !== t.id,
    )
    const index = nodes.filter((n) => {
      const r = n.getBoundingClientRect()
      return y > r.top + r.height / 2
    }).length
    return { columnId, index }
  }
  function keys(e: KeyboardEvent, t: Task) {
    if (
      ![
        ' ',
        'Enter',
        'Escape',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Home',
        'End',
        'Tab',
      ].includes(e.key)
    )
      return
    if (e.key === 'Tab') {
      select(undefined)
      return
    }
    const active = selection?.keyboard && selection.task.id === t.id
    if (!active && e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    if (e.key === 'Escape') {
      select(undefined)
      return
    }
    if (active && (e.key === ' ' || e.key === 'Enter')) {
      if (selection.drop) p.move(selection.task, selection.drop)
      select(undefined)
      return
    }
    let ci = p.columns.findIndex((c) => c.id === (active ? selection.drop?.columnId : t.columnId))
    const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (dir) {
      let next = ci + dir
      if (!p.manage && p.columns[next]?.id === t.columnId) next += dir
      if (p.columns[next]) ci = next
    }
    const column = p.columns[ci]
    if (!column) return
    const others = column.tasks.filter((item) => item.id !== t.id)
    let index = active
      ? (selection.drop?.index ?? 0)
      : column.tasks.findIndex((item) => item.id === t.id)
    if (dir || e.key === 'End') index = others.length
    if (e.key === 'Home') index = 0
    if (e.key === 'ArrowUp') index--
    if (e.key === 'ArrowDown') index++
    index = Math.min(others.length, Math.max(0, index))
    const node = document.querySelector('[data-column="' + column.id + '"]')
    const dest = node?.querySelector('[data-task="' + (others[index] ?? others.at(-1))?.id + '"]')
    ;(dest || node)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    select({ task: t, keyboard: true, drop: { columnId: column.id, index } })
  }
  const destination = p.columns.find((c) => c.id === selection?.drop?.columnId)
  function update(e: DragMoveEvent) {
    select({ task: e.active.data.current?.task, drop: target(e) })
  }
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={(e) => {
        grabbed.current = e.active.data.current?.task
        select({ task: e.active.data.current?.task })
      }}
      onDragMove={update}
      onDragOver={update}
      onDragCancel={() => select(undefined)}
      onDragEnd={(e) => {
        const drop = target(e)
        if (drop && grabbed.current) p.move(grabbed.current, drop)
        grabbed.current = undefined
        select(undefined)
      }}
    >
      <span className="sr" id="instructions">
        Press Space, use arrows to choose a column and position, then Enter to drop or Escape to cancel.
      </span>
      <div role="status" className={selection?.keyboard ? 'toast' : 'sr'}>
        {selection?.keyboard &&
          (!p.manage && destination?.id === selection.task.columnId
            ? 'Choose a different column with left or right.'
            : destination?.name +
              ' · Position ' +
              ((selection.drop?.index ?? 0) + 1) +
              ' · Enter to drop, Esc to cancel')}
      </div>
      <div className="lanes">
        {p.columns.map((c) => (
          <Lane key={c.id} c={c} p={p} selection={selection} keys={keys} />
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {selection && !selection.keyboard && (
          <div className="overlay">
            <Card task={selection.task} people={p.people} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}
