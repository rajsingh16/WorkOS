#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/12042da5117faf7dbab39b372951539605761cb6164af0105bd65cc60e691b9b/contract';
import endContract from '../../snapshots/12042da5117faf7dbab39b372951539605761cb6164af0105bd65cc60e691b9b/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/6150c6fafdc7f5ad88bc9b993e490bf4a9ce4895de39fe6a54133d3a0385b09b/contract';
import startContract from '../../snapshots/6150c6fafdc7f5ad88bc9b993e490bf4a9ce4895de39fe6a54133d3a0385b09b/contract.json' with { type: 'json' };
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import { Migration, MigrationCLI, col, fn, sql } from '@prisma/orm-postgres/migration';

const { sql: db } = postgres({ contract: contractFromJson<End>(endContract) });

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      // Fail closed before schema changes. The Postgres contract builder cannot
      // create per-organization workspaces from a SELECT and then assign
      // projects through a joined update. Any legacy project therefore needs
      // a dedicated follow-up backfill before this migration can proceed.
      this.dataTransform(this.endContract, 'legacy-projects-require-dedicated-legacy-project-backfill', {
        check: () => db.public.projects.select('id').limit(1),
        run: () => db.public.projects.update((project) => ({ id: project.id })),
      }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('archivedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('completedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('dueAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('startAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('statusBeforeArchive', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('updatedAt', 'timestamptz(3)', {
          notNull: true,
          default: fn(sql`now()`),
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('createdById', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.dataTransform(this.endContract, 'backfill-projects-createdById', {
        backfillsColumn: { schema: 'public', table: 'projects', column: 'createdById' },
        check: () => db.public.projects.select('id').where((project, fns) => fns.eq(project.createdById, null)).limit(1),
        run: () => db.public.projects.update((project) => ({ createdById: project.createdById })).where((project, fns) => fns.eq(project.createdById, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'projects', column: 'createdById' }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('ownerId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.dataTransform(this.endContract, 'backfill-projects-ownerId', {
        backfillsColumn: { schema: 'public', table: 'projects', column: 'ownerId' },
        check: () => db.public.projects.select('id').where((project, fns) => fns.eq(project.ownerId, null)).limit(1),
        run: () => db.public.projects.update((project) => ({ ownerId: project.ownerId })).where((project, fns) => fns.eq(project.ownerId, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'projects', column: 'ownerId' }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('slug', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.dataTransform(this.endContract, 'backfill-projects-slug', {
        backfillsColumn: { schema: 'public', table: 'projects', column: 'slug' },
        check: () => db.public.projects.select('id').where((project, fns) => fns.eq(project.slug, null)).limit(1),
        run: () => db.public.projects.update((project) => ({ slug: project.slug })).where((project, fns) => fns.eq(project.slug, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'projects', column: 'slug' }),
      this.addColumn({
        schema: 'public',
        table: 'projects',
        column: col('workspaceId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.dataTransform(this.endContract, 'backfill-projects-workspaceId', {
        backfillsColumn: { schema: 'public', table: 'projects', column: 'workspaceId' },
        check: () => db.public.projects.select('id').where((project, fns) => fns.eq(project.workspaceId, null)).limit(1),
        run: () => db.public.projects.update((project) => ({ workspaceId: project.workspaceId })).where((project, fns) => fns.eq(project.workspaceId, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'projects', column: 'workspaceId' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'projects',
        constraint: 'projects_statusBeforeArchive_check_3d87a400',
        expression: sql`"statusBeforeArchive" IN ('active', 'completed', 'archived')`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'projects',
        constraint: 'projects_id_workspaceId_organizationId_key',
        columns: ['id', 'workspaceId', 'organizationId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'projects',
        constraint: 'projects_workspaceId_slug_key',
        columns: ['workspaceId', 'slug'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'projects',
        index: 'projects_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'projects',
        index: 'projects_organizationId_workspaceId_idx_1d993604',
        columns: ['organizationId', 'workspaceId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'projects',
        index: 'projects_ownerId_idx_e2d0c1ef',
        columns: ['ownerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'projects',
        index: 'projects_workspaceId_organizationId_idx_39bfc1be',
        columns: ['workspaceId', 'organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'projects',
        index: 'projects_workspaceId_status_idx_76d68132',
        columns: ['workspaceId', 'status'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'projects',
        foreignKey: {
          name: 'projects_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'projects',
        foreignKey: {
          name: 'projects_ownerId_fkey',
          columns: ['ownerId'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'projects',
        foreignKey: {
          name: 'projects_workspaceId_organizationId_fkey',
          columns: ['workspaceId', 'organizationId'],
          references: { schema: 'public', table: 'workspaces', columns: ['id', 'organizationId'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
