# Day 7B · WorkOS project boards

## Run locally

From PowerShell, use two terminals in `D:\Projects\WorkOS`. The API needs the existing Day 7A contract. Nothing here migrates the database.

```powershell
npm.cmd install
npm.cmd run dev:api
```

```powershell
npm.cmd run dev:web
```

Open [WorkOS](http://localhost:5173). Vite proxies `/api` to http://localhost:4000 so the existing HttpOnly cookie path works. Production hosting must serve the SPA for project deep links and proxy `/api/v1` to Express. Alternatively set `VITE_API_URL` to a compatible API base including `/api/v1` with credentialed CORS and same-site cookies. No secrets belong in Vite variables.

## Design and API mapping

| File under apps/web/src | Responsibility |
| --- | --- |
| App.tsx | Sign-in, registration, protected shell, logout, persisted light/dark theme |
| api.ts | JSON envelopes, errors, pagination, bearer token, shared refresh, TanStack Query client |
| Shell.tsx | Browser history, tenant selection, workspace and project lists and creation, organization members, account |
| domain.ts | API shapes, route parsing, eligibility, effective placement, neighbor calculation, immutable optimistic preview |
| BoardPage.tsx | Project-scoped cache and write coordination, board settings, filters, archive and recovery |
| Lanes.tsx | Dynamic columns, card rendering, dnd-kit pointer sensor and overlay, keyboard movement |
| Forms.tsx | Task drawer, move dialog, column settings, endpoint-specific payloads |
| ui.tsx | Shared identity, avatar, native dialog and loading/error components |
| index.css, App.css | Tokens, theme, responsive layouts, focus and reduced motion |

The canonical browser route is `/organizations/:org/workspaces/:workspace/projects/:project/board`. A root visit selects the first available resources. Direct links check each ID against the accessible lists. Navigation includes paginated workspace and project results and permitted archived parents. The organization member directory resolves names. Assignee choices combine workspace membership with owner/admin access.

- Authentication uses POST register, login, refresh and logout under `/auth`, and GET `/auth/me`. The access token stays in memory. Concurrent expired requests share a refresh within the tab and each retries once. Refreshed identity must match before replay. Sign-out and expiry clear cached queries and invalidate old in-flight results. No cross-tab refresh mutex is implemented.
- The board uses the [Day 7A endpoints](day-7a-kanban.md). Initialization is explicit. The task archive pages through GET tasks with includeArchived=true. Creation uses POST tasks. Edits send only changed ordinary fields via PATCH tasks/:id and use separate PATCH status, priority and assignee endpoints. Archive and restore use POST. Multiple edits are separate HTTP transactions and can partially succeed.
- For a custom column, creation uses its status followed by a move with the created card's version. If that move fails, find the existing card in its semantic default and move it again. Never repeat creation for a placement failure.
- Manager controls require canManage and mutable. Members can move only their assigned tasks to a different active column. The API authorizes every request. Filters pause ordering and keep WIP based on full counts.
- Moving excludes the moving card before resolving neighbors. The payload includes the effective source column and original updatedAt. A per-project mutation guard prevents overlapping writes. The UI projects placement and counts, rolls back on failure and fetches the board after writes. Completion, semantic status and ranking come from the server. Use Refresh to pick up other sessions' changes.

## Verification

Use the checked-in test commands from repository root. The browser suite needs installed Edge (or set BROWSER_CHANNEL to a locally installed Playwright channel such as chrome), the existing isolated workos_test configuration, and the applied Day 7A contract. The suite starts Vite and the real Express app on loopback, uses random test identities, and cleans up its own fixtures. Do not redirect these tests to development.

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd run lint -w apps/web
npm.cmd test -w apps/web
node --import tsx --test tests/board.test.ts
npm.cmd run test:integration
npm.cmd run test:browser -w apps/web
```

For a manual check, use a dedicated fixture project.

1. Sign in and select an organization, workspace and project. Refresh its URL and check the same project opens. Verify an inaccessible link shows an unavailable state.
2. Check pre-existing tasks, initialize explicitly and verify the four defaults. Rename the board and create a second To Do mapping with a limit of one. Change its name, color and position.
3. Add two tasks there. Check the warning, filter by name, priority, assignee and status, then clear filters. Confirm the full count remains unchanged while filtered.
4. Drag by a card grip. Also focus the grip, press Space, use arrows and Home/End, then Enter to drop or Escape to cancel. Try the drawer's Move task command. Reload to check order. Confirm completion time survives moves between done columns.
5. Change assignment, priority and dates. Test invalid date order. Archive a task, archive its empty custom column, restore the task and verify default fallback. Restore the column from Archive.
6. Repeat as an assigned member. Confirm no configuration, same-column reordering or movement of other users' tasks. Check an archived parent as owner. Use two separate browser profiles to test a stale drag and confirm the refreshed board contains a single card.
7. Test touch scrolling, keyboard focus, Escape, narrow widths, theme persistence, sign-out and direct-link protection.

No real-time updates, virtualization or offline queue are included. The active board loads in full. The browser regression simulates a rejected move and session expiry through test-only network interception. It does not exercise a physical touch device, a screen reader or a genuine simultaneous database race.
