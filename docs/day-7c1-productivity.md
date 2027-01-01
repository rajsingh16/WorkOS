# Day 7C.1 · Task productivity backend

## Review status

The starting checkpoint was `1be1db1`. One generated migration, `20270101T0721_task_productivity`, is pending on both workos_db and workos_test. **Do not deploy this API against the previous contract.** The generated client expects the new Task column even when an endpoint does not request productivity data.

| Contract | Storage hash |
| --- | --- |
| Starting | `1d72c26ed973c540684265b24c14b1f0cdfb4d5560e006f93c8693c9845009b8` |
| Target | `16c9cdedc7cbc16ce4212c91849fc20219e77030d28ebf2dfc65ede348fdcd53` |

The 26 operations create three tables, add one nullable column, three unique constraints, one Task check, ten indexes and eight foreign keys. The checklist completion check is part of table creation. No table drops, backfills, data transforms or unresolved migration placeholders were found. Existing tasks have a null parent and empty relationships. Existing project, board, column, task and placement data stays in place. Building the new unique constraint and validating the new constraints can lock or scan tasks. Plan an appropriate deployment window.

## File inventory

| Modified | Purpose |
| --- | --- |
| `prisma/contract.prisma`, `prisma/contract.json`, `prisma/contract.d.ts` | Source and emitted contract |
| `apps/api/src/modules/projects/project.routes.ts` | Scoped router registration before task routes and workflow error handling |
| `apps/api/src/modules/boards/board.service.ts`, `apps/api/src/modules/boards/workflow.ts` | Board enrichment and parent version propagation |
| `apps/api/src/modules/tasks/task.routes.ts`, `task.schemas.ts`, `task.service.ts` in the same directory | Enriched reads, strict filters, shared creation, hierarchy and lifecycle checks |
| `tests/board.test.ts` | Shared model double and enrichment fixtures |

| Created | Purpose |
| --- | --- |
| `apps/api/src/modules/productivity/productivity.routes.ts`, `productivity.schemas.ts`, `labels.ts`, `checklist.ts` in that directory | Scoped endpoint handlers, schemas and services |
| `apps/api/src/modules/tasks/task.read.ts` | Batched enrichment and database filtering |
| `migrations/app/20270101T0721_task_productivity/` | `migration.json`, `migration.ts`, `ops.json` |
| `migrations/snapshots/16c9cdedc7cbc16ce4212c91849fc20219e77030d28ebf2dfc65ede348fdcd53/` | `contract.json`, `contract.d.ts` |
| `tests/support/table.ts`, `tests/productivity.test.ts`, `tests/productivity.postgres.test.ts` | In-memory model double, HTTP regression tests, opt-in PostgreSQL test |
| `docs/day-7c1-productivity.md` | This report |

No frontend, dependency, authentication, historical migration or database ref changes.

## Storage and policy

**Labels.** Label has a UUID, organizationId, projectId, name, normalizedName, color, optional description, createdById, createdAt, updatedAt and archivedAt. The project FK includes organizationId. Input names are trimmed, 1–100 characters, without control characters. The comparison key uses Unicode NFKC and lowercase. The unique project/name key reserves archived names. Restoring always recovers the original name and ID. To reuse a name, restore and rename its existing definition. Color is #RRGGBB and description allows up to 1000 characters or null.

TaskLabel has a composite taskId/labelId primary key, projectId, organizationId and createdAt. Both foreign keys include projectId and organizationId. Archiving hides labels from active reads and filters while retaining links. Assigning an active label again returns the same link without a version bump. Removing a link deletes only that pair. Managers may explicitly unlink an archived label. An absent link returns 404.

**Subtasks.** Task.parentTaskId is a nullable self-reference scoped by project and organization. A declarative database check rejects self-parenting. The service allows only active root parents and disallows attaching a task that already has any children, including archived children. With project serialization this prevents cycles and depth greater than one. Direct out-of-band database writes must respect the same depth rule. No separate subtask table exists.

Child creation reuses normal creation, assignee eligibility, default placement and completion rules. Reparenting retains rank, column, status and identity. Completion never cascades. Archive requires all children archived or detached. A child cannot be restored until its parent is active. Restore the parent first, then the child, then optionally detach it. No implicit detachment, delete, archive or restoration of children takes place. Existing administrative project deletion FKs still clean up project-owned data.

**Checklists.** ChecklistItem stores id, organizationId, projectId, taskId, title, completed, completedAt, completedById, createdById, rank, createdAt, updatedAt and archivedAt. The task FK checks project and organization. Title is trimmed and 1–200 characters. Completion records the authenticated actor and time. A repeated completion is a no-op. Reopening clears both fields. A check constraint enforces consistent completion metadata. Archiving keeps completion history. Restoration keeps a free valid rank or appends if another active item reused it. Ordering uses the same fractional keys and UUID tie-break as Kanban. Item completion never changes task status.

## API

All endpoints inherit Bearer authentication. Prefix every suffix with
`/api/v1/organizations/:organizationId/workspaces/:workspaceId/projects/:projectId`.
Use actual UUIDs in place of the placeholders. Send JSON and no extra fields. GET requests take no body. All four new collection GETs accept optional `?includeArchived=true`. Members still receive only active results. These collections are ordered arrays. Task listing retains its paginated object.

| Method and suffix | Example body | Successful data |
| --- | --- | --- |
| GET /labels | — | Project labels ordered by normalized name |
| POST /labels | `{"name":"QA","color":"#2266AA","description":"Quality review"}` | Label, 201 |
| GET /labels/:labelId | — | Label, archived visible to managers |
| PATCH /labels/:labelId | `{"name":"Review","description":null}` | Label, name/color/description may change |
| POST /labels/:labelId/archive | `{}` | Archived label |
| POST /labels/:labelId/restore | `{}` | Restored label |
| GET /tasks/:taskId/labels | — | Linked label definitions |
| POST /tasks/:taskId/labels | `{"labelId":"<label>"}` | TaskLabel, 200 even on repeat |
| DELETE /tasks/:taskId/labels/:labelId | — | `{"taskId":"<task>","labelId":"<label>","removed":true}` |
| GET /tasks/:taskId/subtasks | — | Enriched child tasks oldest first |
| POST /tasks/:taskId/subtasks | `{"title":"Check copy","priority":"high","status":"in_review","assigneeId":"<user>"}` | Task, 201. Also accepts normal description, startAt and dueAt |
| PATCH /tasks/:taskId/parent | `{"parentTaskId":"<parent>"}` or `{"parentTaskId":null}` | Updated child Task |
| GET /tasks/:taskId/checklist-items | — | Ordered items |
| POST /tasks/:taskId/checklist-items | `{"title":"Check links"}` | ChecklistItem, 201 |
| PATCH /tasks/:taskId/checklist-items/:itemId | `{"title":"Check all links"}` | Updated item |
| PATCH /tasks/:taskId/checklist-items/:itemId/completion | `{"completed":true}` or `{"completed":false}` | Item with actor and completion time or both cleared |
| PATCH /tasks/:taskId/checklist-items/:itemId/move | `{"position":{"previousId":"<left>","nextId":"<right>"}}` | Updated item. Also accepts `{"position":"start"}` or `{"position":"end"}` |
| POST /tasks/:taskId/checklist-items/:itemId/archive | `{}` | Archived item |
| POST /tasks/:taskId/checklist-items/:itemId/restore | `{}` | Restored item |

Other successes use HTTP 200. Position neighbors must be adjacent active items under this task after excluding the moving item. Invalid or stale pairs return 409. Protected columns, tenant IDs, ranks, creator and completion metadata are server-controlled.

**Existing routes.** Use GET /tasks/:taskId for either kind of task. PATCH /tasks/:taskId, /status, /priority, /assignee and /move and POST /archive and /restore retain the [existing task and board rules](day-7a-kanban.md). The new parent endpoint takes the child ID in the path. The subtask collection takes the parent ID.

GET /tasks, GET /tasks/:taskId, subtask lists and GET /board cards now include parentTaskId, active label projections and both progress summaries. Subtasks appear once as independent cards. Uninitialized board data.tasks is enriched too. Existing mutation endpoints still return canonical stored rows. Refetch the affected detail, task lists and board after a mutation rather than replacing an enriched card with the row response. No Day 7B interface changes were required.

Example task detail excerpt

```json
{
  "success": true,
  "data": {
    "id": "<task>",
    "parentTaskId": null,
    "title": "Prepare release",
    "status": "in_progress",
    "columnId": "<column>",
    "rank": "8",
    "labels": [{"id":"<label>","name":"Review","color":"#2266AA"}],
    "subtaskSummary": {"total":4,"completed":2,"percentage":50},
    "checklistSummary": {"total":3,"completed":2,"percentage":67}
  }
}
```

Example completion response excerpt

```json
{"success":true,"data":{"id":"<item>","taskId":"<task>","completed":true,"completedById":"<actor>","completedAt":"2027-01-01T08:00:00.000Z"}}
```

Example conflict

```json
{"success":false,"message":"Archive or detach active subtasks first."}
```

Validation returns 400 with issues or a message. Authentication failures return 401. Insufficient privileges return 403. Missing and hidden scoped resources return 404. Lifecycle conflicts, duplicate names and stale ordering return 409.

## Permissions and isolation

| Operation | Owner/admin | Assigned workspace manager | Assigned workspace member |
| --- | --- | --- | --- |
| Read active resources | Across organization | Yes | Yes |
| Inspect archived projects/workspaces | Yes, read only | No | No |
| Inspect archived task-owned records in a visible project | Yes | Yes | No |
| Manage labels and links | Yes | Yes | No |
| Create or restructure children | Yes | Yes | No |
| Create, edit, move, archive or restore checklist items | Yes | Yes | No |
| Complete or reopen checklist items | Yes | Yes | Only on currently assigned tasks |
| Change task status or move card | Yes | Yes | Own assigned task, different column for movement |

All writes require an active workspace and non-archived project. Completed projects remain mutable. Archived tasks reject ordinary writes. Assignment alone never grants workspace access. Middleware checks authentication, organization membership and workspace visibility. The workflow looks up project with workspace and organization together. Every resource query uses project and organization, and item access also requires the owning task ID.

## Progress, deadlines and filters

Only active children and active items contribute. Completed means child status done or item completed true. Percentages are rounded to the nearest integer. Empty summaries are `{"total":0,"completed":0,"percentage":0}`. Counts and percentages are computed from records, never stored. Three batched relation reads per group of up to 500 task IDs replace per-card lookups.

Example GET suffix

```text
/tasks?labelIds=<a>,<b>&hasSubtasks=true&deadline=upcoming&priority=high&page=1&limit=25
```

- Existing search is literal case-insensitive title containment. Status, priority, assigneeId (including unassigned), page, limit and includeArchived retain their meanings. Page starts at 1. Limit defaults to 25 and caps at 100.
- Filter categories combine with AND. labelIds accepts 1–50 UUIDs as a comma-separated value or repeated query keys, matching ANY active scoped label. Unknown or foreign IDs cannot match.
- parentTaskId matches the exact direct parent. hasSubtasks=true or false counts active children only, independent of other filters on the parent.
- deadline=overdue requires incomplete active tasks with dueAt strictly before the captured current instant. upcoming uses the half-open interval from now inclusive to now plus 168 hours exclusive for incomplete active tasks. none requires null dueAt.
- dueFrom and dueTo are inclusive ISO date-time bounds with Z or a numeric offset. Encode plus as %2B in query strings. Bounds normalize to UTC instants. A range alone includes completed tasks. Reversed ranges and combining none with a bound return 400. Any deadline or range filter excludes archived tasks even for managers requesting archives.
- Prisma applies the scoped filters, aggregate count and page in the database. Order is createdAt descending then UUID ascending. Results use `{success:true,data:{items,total,page,limit}}`. Unknown task query parameters now return 400.

## Consistency and limits

Project writes use FOR NO KEY UPDATE, then a shared workspace lock. New productivity writes recheck and share-lock the actor's membership and required workspace grant after the workflow lock. A role change while queued fails closed. The target task row is locked before checking current assignment and changing a checklist item. New checklist writes use a conditional item version and archive predicate. Reads use the workflow's shared parent locks. Existing middleware authorization on reads and older endpoints can still race membership revocation. Assignee eligibility for creation is checked inside the transaction without locking the candidate's membership. No global atomic revocation guarantee is claimed.

Task link and checklist writes advance the owning task version. Label edits and lifecycle operations advance linked task versions in locked batches. Child creation, archival, restoration, reparenting and transitions across the done boundary advance affected parent versions. The child retains its own version. Idempotent assignments and repeated completion do not bump versions. Monotonic timestamps keep the existing expectedUpdatedAt move guard useful. Label, hierarchy and item edits do not accept a separate optimistic version. Project serialization orders concurrent writes but a later valid edit can still supersede an earlier one.

Large boards still load every active card. Large label fan-outs can hold the project lock for multiple batches. Checklist ordering and collection sorting are in memory. The one-level rule relies on participating writers using the workflow. There are no new frontend screens or live invalidation events.

## PowerShell verification

Run now without changing either database

```powershell
Set-Location D:\Projects\WorkOS
npm.cmd run typecheck
npm.cmd run build
npx.cmd prisma migration check
npx.cmd prisma migration status
node --import tsx --test tests/board.test.ts
node --import tsx --test tests/productivity.test.ts
npm.cmd test -w apps/web
```

The 11 board regressions, 6 new service/Express tests with an in-memory ORM and 6 web tests passed. The four existing PostgreSQL tests and Edge scenario passed on the unchanged Day 7B baseline before contract emission. They have not run against Day 7C.1. The added PostgreSQL test was typechecked only.

After review and separate manual migration approval, use a fresh PowerShell window to verify the isolated test database. This block does not apply migrations. Check that the status shows workos_test at 16c9cde before continuing.

```powershell
Set-Location D:\Projects\WorkOS
$target = node -e "const u=require('dotenv').parse(require('fs').readFileSync('.env.test')).TEST_DATABASE_URL; if(new URL(u).pathname!='/workos_test')process.exit(1); console.log(u)"
if ($LASTEXITCODE -ne 0 -or !$target) { throw 'Expected workos_test' }
$env:DATABASE_URL = $target
$env:TEST_DATABASE_URL = $target
npx.cmd prisma migration status
```

Only after the isolated database matches the target, in the same window

```powershell
if (([uri]$env:DATABASE_URL).AbsolutePath -ne '/workos_test') { throw 'Wrong database' }
$env:WORKOS_PRODUCTIVITY_TEST = '1'
try { node --import tsx --test tests/productivity.postgres.test.ts }
finally { Remove-Item Env:WORKOS_PRODUCTIVITY_TEST }
npm.cmd run test:integration
npm.cmd run test:browser -w apps/web
```

The PostgreSQL test uses a disposable owner, organization and projects. It exercises real joins, progress, cross-project FK rejection and simultaneous child creation versus parent archive. The existing browser suite covers the original Kanban interface. For manual API review after approval, use a fixture project, create and attach a label twice, check versions and summaries, archive and restore the label, try a second nesting level, then repeat checklist completion before and after reassignment. Reload the board and verify parent and child placement, label visibility, filter totals and stale-move rejection.
