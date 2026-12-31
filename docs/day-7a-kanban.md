# Day 7A · Dynamic Kanban backend

## Delivery and verification

From repository root, the changed files are

- `prisma/contract.prisma`, emitted `prisma/contract.json` and `prisma/contract.d.ts`
- `apps/api/src/modules/projects/project.routes.ts` and `apps/api/src/modules/tasks/task.service.ts`

New files are

- `apps/api/src/modules/boards/` contains `board.routes.ts`, `board.schemas.ts`, `board.service.ts`, `ordering.ts` and `workflow.ts`
- `migrations/app/20261231T1148_dynamic_kanban/` contains `migration.json`, `migration.ts`, `ops.json`
- `migrations/snapshots/1d72c26ed973c540684265b24c14b1f0cdfb4d5560e006f93c8693c9845009b8/` contains `contract.json` and `contract.d.ts`
- `tests/board.test.ts` and this report

Typecheck, build, migration check and 11 database-free tests passed. Development dry-run selected only the new migration. Both databases were on 204feec during inspection. No migration was applied. The isolated integration suite was skipped because the target contract differs. Tests cover pure functions, task services and Express routes with in-memory ORM doubles and a stubbed identity. PostgreSQL locking, FK enforcement, rollback and JWT-authenticated flows still need live verification.

## Storage and provisioning

| Model | Fields and constraints |
|---|---|
| Board | UUID id, unique UUID projectId, UUID organizationId, name, createdAt, updatedAt. The only board is primary. Project exposes a collection so future additional boards can relax uniqueness. |
| BoardColumn | UUID id, boardId, projectId, organizationId, name, TaskStatus status, nullable TaskStatus defaultFor, text rank, nullable color, nullable integer wipLimit, nullable archivedAt, createdAt, updatedAt. Unique (boardId, defaultFor) allows multiple null custom mappings. |
| Task | Adds nullable UUID columnId and nullable text rank. Existing fields, assignment and project FK stay intact. |

Board references Project by project and organization. BoardColumn references Board by board, project and organization. Task references BoardColumn by column, project, organization **and status**. Non-null placements must match all four. Workspace is inherited through Project and checked on the route. The migration adds 15 operations without row transforms, required Task fields or unresolved placeholders. Deploy the new API after migrating.

For new and existing projects a manager with workspace access, owner or admin calls initialize once. The transaction locks the project, checks for a board and creates the board plus To Do, In Progress, In Review and Done together. Repeating initialization returns the existing board unchanged. GET never provisions. Before initialization, members can use the regular task endpoints and GET board returns a null board, empty columns and all active tasks under data.tasks. Ask a board manager to initialize to enable movement.

Once initialized, reads project null placements into the default column matching task status. Cards expose the effective columnId and rank. Regular task reads can still return the stored nulls. The virtual rank encodes creation time and UUID. Moves, actual status changes and restoration persist placement. Creation through the existing task endpoint takes a status (default todo) and appends to its default column. Use move for a custom destination. Before initialization placement stays null.

## HTTP contract

Use Bearer authentication and JSON. Prefix every route with
`/api/v1/organizations/:organizationId/workspaces/:workspaceId/projects/:projectId`.
Replace ID placeholders with UUIDs. Examples below show data projections. Returned rows include their full metadata.

| Method and suffix | Example request body | Success data |
|---|---|---|
| GET /board | none | project, mutable, canManage, board, columns and manager-only archivedColumns after initialization |
| POST /board/initialize | `{}` | Board, including id and name |
| PATCH /board | `{"name":"Delivery"}` | renamed Board |
| POST /board/columns | `{"name":"QA","status":"in_review","color":"#237ADA","wipLimit":3}` | new BoardColumn, HTTP 201 |
| PATCH /board/columns/:columnId | `{"name":"Testing","color":null,"wipLimit":2}` | updated BoardColumn |
| PATCH /board/columns/:columnId/move | `{"position":"start"}` | BoardColumn with new rank |
| POST /board/columns/:columnId/archive | `{}` | BoardColumn with archivedAt set |
| POST /board/columns/:columnId/restore | `{}` | BoardColumn with archivedAt null, appended at end |
| PATCH /tasks/:taskId/move | `{"columnId":"<target>","position":"end"}` | canonical Task with columnId, rank, status, completedAt and updatedAt |

Other successes use HTTP 200. Names are trimmed to 1–100 characters. Color accepts #RRGGBB and WIP accepts integers 1–10000. Clear either with null. Column PATCH requires at least one supported property. Status is immutable for all columns. Default mappings can be renamed and reordered but never archived. Active tasks block custom column archive. Archived tasks retain placement. Restoration keeps an active matching column and preserves a canonical free rank. A missing, malformed or reused rank appends the restored task in that column. The collision check includes effective legacy ranks and excludes the restoring task. An archived former column sends the task to the end of its semantic default. Restoring a column leaves tasks unchanged. WIP warnings appear only when active count exceeds the limit. They never block writes.

Example GET response excerpt after initialization

```json
{
  "success": true,
  "data": {
    "project": {"id":"<project>","workspaceId":"<workspace>","name":"Launch","slug":"launch","status":"active"},
    "mutable": true,
    "canManage": true,
    "board": {"id":"<board>","name":"Delivery"},
    "archivedColumns": [],
    "columns": [{
      "id":"<todo>","name":"To Do","status":"todo","defaultFor":"todo","rank":"2",
      "color":null,"wipLimit":1,"taskCount":1,"wipExceeded":false,
      "tasks":[{"id":"<task>","title":"Review copy","status":"todo","priority":"medium","assigneeId":"<user>","columnId":"<todo>","rank":"8","completedAt":null}]
    }]
  }
}
```

Both move endpoints accept start, end or a pair of immediate neighbors, evaluated after removing the moving item. Use column IDs for column moves and task IDs for task moves. The optional task expectations use the effective source column and the task timestamp from GET.

```json
{
  "columnId":"<qa>",
  "position":{"previousId":"<left>","nextId":"<right>"},
  "expectedColumnId":"<todo>",
  "expectedUpdatedAt":"2026-12-31T10:01:02.000Z"
}
```

Example move response excerpt

```json
{"success":true,"data":{"id":"<task>","columnId":"<qa>","rank":"6","status":"in_review","completedAt":null,"updatedAt":"2026-12-31T10:03:04.000Z"}}
```

A stale pair returns HTTP 409 with `{"success":false,"message":"Destination neighbors changed. Reload the board."}`. Invalid input returns 400, missing or invalid credentials 401, insufficient permissions 403 and hidden or missing resources 404. Invalid lifecycle transitions also return 409. Strict mutation schemas reject unknown fields.

## Authorization and workflow

| Actor | View | Configure and initialize | Move |
|---|---|---|---|
| Owner, admin | Organization-wide, including archived parents | Yes | All active tasks including reordering |
| Manager | Assigned active workspaces, visible projects | Yes | All active tasks including reordering |
| Member | Assigned active workspaces, visible projects | No | Own assigned active tasks to a different active column only |

All writes require active workspace and non-archived project. Completed projects remain mutable. Hidden parents yield 404. Visible archived parents are read-only and writes yield 409. Assignment never grants access. The mutation predicate includes the member's assignee ID. Board routing runs after authentication, organization membership and workspace checks. The workflow transaction validates project, workspace and organization together.

A move derives status from the destination. Same-status moves preserve completion time. Entering done fills an absent completion time and leaving done clears it. Existing status PATCH preserves placement for a repeated status and uses the matching default on a real change. Parent lifecycle operations do not rewrite tasks.

## Ordering and limits

Compare canonical hexadecimal fractions lexically, then UUID. The service reserves gaps at the edges and increases precision between adjacent ranks. Only the moving row changes. Existing ties still sort deterministically by UUID. Inserting directly between equal ranks returns 409 until one neighbor moves. No rebalance is needed. Keys can lengthen under repeated dense insertions.

Prisma callback transactions use a project FOR NO KEY UPDATE lock for workflow writes and a shared lock for board reads. Workspace state is read under a shared lock. Task edits lock the task after the project and workspace. Metadata edits validate merged dates and assignee changes recheck eligibility inside the transaction. The conditional write requires an active scoped task at the observed timestamp. This serializes participating writes per project and protects parent lifecycle state.

Actor membership and role checks happen in middleware before the transaction. Assignee eligibility reads do not lock membership rows. A concurrent revocation may take effect after validation and before commit. The member assignment predicate on status updates and moves only protects task assignment.

Task updates advance updatedAt to the later of wall-clock time and the previous persisted timestamp plus one millisecond. Repeated same-status requests preserve updatedAt and completedAt. The frontend should send both expectedColumnId and expectedUpdatedAt from the original card on every drag-and-drop. These optional values check the moving task only. Without them a later start/end request uses current state. Reload after HTTP 409 before retrying.

GET loads all active project tasks without pagination and groups and sorts in memory. Placement also loads matching status rows. Large projects may have higher latency and lock contention.

## Manual PowerShell verification

Run from the repository root. Check the displayed database and dry-run before the separate apply step.

```powershell
Set-Location D:\Projects\WorkOS
npm.cmd run typecheck
npm.cmd run build
node --import tsx --test tests/board.test.ts
npx.cmd prisma migration check
npm.cmd run db:status
npx.cmd prisma db migrate --dry-run --to 1d72c26
```

For development only, after confirming workos_db and the single Day 7A step

```powershell
npx.cmd prisma db migrate --to 1d72c26
npm.cmd run db:status
npm.cmd run dev:api
```

For isolated integration verification in a separate PowerShell window

```powershell
Set-Location D:\Projects\WorkOS
$testUrl = node -e "const u=require('dotenv').parse(require('fs').readFileSync('.env.test')).TEST_DATABASE_URL; if(new URL(u).pathname!='/workos_test')process.exit(1); console.log(u)"
if ($LASTEXITCODE -ne 0 -or !$testUrl) { throw 'Expected workos_test' }
$env:DATABASE_URL = $testUrl
$env:TEST_DATABASE_URL = $testUrl
npx.cmd prisma db migrate --dry-run --to 1d72c26 --no-advance-ref
```

Only after confirming workos_test, in that same isolated window

```powershell
if (([uri]$env:DATABASE_URL).AbsolutePath -ne '/workos_test') { throw 'Wrong database' }
npx.cmd prisma db migrate --to 1d72c26 --no-advance-ref
if ($LASTEXITCODE -ne 0) { throw 'Test migration failed' }
npx.cmd prisma migration status
if ($LASTEXITCODE -ne 0) { throw 'Check test database status' }
npm.cmd run test:integration
```

For a development smoke test in another window, choose an existing mutable project and manager token. Compare the initial tasks to the initialized view and confirm the same board ID on retry.

```powershell
$root = 'http://localhost:4000/api/v1/organizations/<org>/workspaces/<workspace>/projects/<project>'
$headers = @{ Authorization = "Bearer $env:WORKOS_ACCESS_TOKEN" }
Invoke-RestMethod "$root/board" -Headers $headers | ConvertTo-Json -Depth 10
1..2 | ForEach-Object {
  (Invoke-RestMethod "$root/board/initialize" -Method Post -Headers $headers -ContentType application/json -Body '{}').data.id
}
Invoke-RestMethod "$root/board" -Headers $headers | ConvertTo-Json -Depth 10
```

Then exercise the table above. Verify same-status custom moves, completion timestamps, stale neighbors, archive rejection with active tasks, restore fallback, WIP warnings and reload ordering. Repeat with a member token, another project's IDs and archived parents to check 403, 404 and 409 boundaries.
