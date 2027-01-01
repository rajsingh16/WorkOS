import { randomUUID } from "node:crypto";

// In-memory model for route and service tests. Locks are no-ops. These tests
// cannot establish PostgreSQL constraint enforcement, isolation or rollback.
export type Row = Record<string, unknown>;
type Tables = { Task?: Row[]; Label?: Row[]; TaskLabel?: Row[] };
type Filter = Row | ((fields: Record<string, any>) => boolean);

export function table(rows: Row[] = [], tables: Tables = {}) {
  function matches(r: Row, filter: Filter): boolean {
    if (typeof filter !== "function") return Object.entries(filter).every(([k, v]) => r[k] === v);
    return filter(
      new Proxy(
        {},
        {
          get(_, k: string) {
            const v = r[k];
            if (k === "subtasks" || k === "taskLabels") {
              const related =
                k === "subtasks"
                  ? tables.Task?.filter((c) => c.parentTaskId === r.id)
                  : tables.TaskLabel?.filter((l) => l.taskId === r.id);
              const some = (f: Filter) => related?.some((row) => matches(row, f));
              return { some, none: (f: Filter) => !some(f) };
            }
            return {
              in: (values: unknown[]) => values.includes(v),
              neq: (x: unknown) => x !== v,
              gte: (x: Date) => v instanceof Date && v >= x,
              lt: (x: Date) => v instanceof Date && v < x,
              lte: (x: Date) => v instanceof Date && v <= x,
              ilike: (pattern: string) =>
                String(v).toLowerCase().includes(pattern.slice(1, -1).replace(/\\(.)/g, "$1").toLowerCase()),
            };
          },
        },
      ),
    );
  }
  function collection(items: Row[]) {
    return {
      where: (f: Filter) => collection(items.filter((row) => matches(row, f))),
      select() {
        return this;
      },
      include(name: string) {
        if (name !== "label") throw Error("Unexpected test include");
        return collection(
          items.map((row) => ({ ...row, label: tables.Label?.find((l) => l.id === row.labelId) })),
        );
      },
      aggregate: () => ({ total: items.length }),
      orderBy: () =>
        collection(
          [...items].sort(
            (a, b) => Number(b.createdAt) - Number(a.createdAt) || String(a.id).localeCompare(String(b.id)),
          ),
        ),
      offset: (n: number) => collection(items.slice(n)),
      limit: (n: number) => collection(items.slice(0, n)),
      all: () => items,
      first: () => items[0],
      forNoKeyUpdate() {
        return this;
      },
      forShare() {
        return this;
      },
      updateFirst: (patch: Row) => items[0] && Object.assign(items[0], patch),
      updateAndCount: (patch: Row) => {
        for (const item of items) Object.assign(item, patch);
        return items.length;
      },
      deleteFirst: () => items[0] && rows.splice(rows.indexOf(items[0]), 1)[0],
    };
  }
  return {
    create(data: Row) {
      const row = {
        id: randomUUID(),
        archivedAt: null,
        wipLimit: null,
        completedAt: null,
        completedById: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      };
      rows.push(row);
      return row;
    },
    where: (filter: Filter) => collection(rows.filter((r) => matches(r, filter))),
  };
}
