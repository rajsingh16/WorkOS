export type Resource = { id: string; name: string; status?: string }
export type User = Resource & { email: string }
export type Member = { userId: string; name: string; email: string; role: string }
export const statuses = {
  todo: 'To Do',
  in_progress: 'In Progress',
  in_review: 'In Review',
  done: 'Done',
}
export type Status = keyof typeof statuses
export const priorities = ['low', 'medium', 'high', 'urgent'] as const
export type Task = {
  id: string
  title: string
  description: string | null
  status: Status
  priority: (typeof priorities)[number]
  assigneeId: string | null
  columnId: string | null
  startAt: string | null
  dueAt: string | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
  archivedAt: string | null
}
export type Column = Resource & {
  status: Status
  color: string | null
  defaultFor: Status | null
  wipLimit: number | null
  taskCount: number
  wipExceeded: boolean
  tasks: Task[]
}
export type Board = {
  project: Resource
  board: Resource | null
  mutable: boolean
  canManage: boolean
  columns: Column[]
  archivedColumns?: Resource[]
  tasks?: Task[]
}
export type Drop = { columnId: string; index: number }
export const allTasks = (b: Board) => b.tasks ?? b.columns.flatMap((c) => c.tasks)
export const canMove = (b: Board, t: Task, user: string) =>
  !!b.board &&
  b.mutable &&
  !t.archivedAt &&
  (b.canManage || (t.assigneeId === user && b.columns.some((c) => c.id !== t.columnId)))
export const eligible = (members: Member[], workspace: { userId: string }[]) =>
  members.filter(
    (m) => ['owner', 'admin'].includes(m.role) || workspace.some((w) => w.userId === m.userId),
  )

export function position(items: { id: string }[], index: number) {
  if (index <= 0) return 'start'
  if (index >= items.length) return 'end'
  return { previousId: items[index - 1].id, nextId: items[index].id }
}
export function movement(task: Task, column: Column, index: number) {
  return {
    columnId: column.id,
    position: position(
      column.tasks.filter((t) => t.id !== task.id),
      index,
    ),
    expectedColumnId: task.columnId,
    expectedUpdatedAt: task.updatedAt,
  }
}
export function preview(board: Board, task: Task, drop: Drop): Board {
  return {
    ...board,
    columns: board.columns.map((c) => {
      const tasks = c.tasks.filter((t) => t.id !== task.id)
      if (c.id === drop.columnId) tasks.splice(drop.index, 0, { ...task, columnId: c.id })
      return {
        ...c,
        tasks,
        taskCount: tasks.length,
        wipExceeded: c.wipLimit !== null && tasks.length > c.wipLimit,
      }
    }),
  }
}
export function parsePath(path: string) {
  const match =
    /^\/(?:organizations\/([\da-f-]{36})(?:\/workspaces\/([\da-f-]{36})(?:\/projects\/([\da-f-]{36})\/board)?)?)?\/?$/i.exec(
      path,
    )
  return match
    ? { org: match[1]?.toLowerCase(), space: match[2]?.toLowerCase(), project: match[3]?.toLowerCase() }
    : null
}
export const taskCode = (task: Task) => task.id.slice(0, 8).toUpperCase()
export const dueText = (date: string) =>
  new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
