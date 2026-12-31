#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/12042da5117faf7dbab39b372951539605761cb6164af0105bd65cc60e691b9b/contract';
import startContract from '../../snapshots/12042da5117faf7dbab39b372951539605761cb6164af0105bd65cc60e691b9b/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/204feec2460ba5d15bff5887fab146dbe4f627a9c41a89cf4e4bfe85ee6e2a7c/contract';
import endContract from '../../snapshots/204feec2460ba5d15bff5887fab146dbe4f627a9c41a89cf4e4bfe85ee6e2a7c/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('archivedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('completedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('startAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('statusBeforeArchive', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('updatedAt', 'timestamptz(3)', {
          notNull: true,
          default: fn(sql`now()`),
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'tasks',
        constraint: 'tasks_statusBeforeArchive_check_f3518895',
        expression: sql`"statusBeforeArchive" IN ('todo', 'in_progress', 'in_review', 'done')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
