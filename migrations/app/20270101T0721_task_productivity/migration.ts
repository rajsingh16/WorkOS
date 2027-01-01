#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/16c9cdedc7cbc16ce4212c91849fc20219e77030d28ebf2dfc65ede348fdcd53/contract';
import endContract from '../../snapshots/16c9cdedc7cbc16ce4212c91849fc20219e77030d28ebf2dfc65ede348fdcd53/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/1d72c26ed973c540684265b24c14b1f0cdfb4d5560e006f93c8693c9845009b8/contract';
import startContract from '../../snapshots/1d72c26ed973c540684265b24c14b1f0cdfb4d5560e006f93c8693c9845009b8/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'checklist_items',
        columns: [
          col('archivedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('completed', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('completedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('completedById', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('projectId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('rank', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('taskId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'checklist_completion_metadata_d7883098',
            sql`"completed" = ("completedAt" IS NOT NULL) AND "completed" = ("completedById" IS NOT NULL)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'labels',
        columns: [
          col('archivedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('color', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('normalizedName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('projectId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'task_labels',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('labelId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('projectId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('taskId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['taskId', 'labelId'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('parentTaskId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'labels',
        constraint: 'labels_id_projectId_organizationId_key',
        columns: ['id', 'projectId', 'organizationId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'labels',
        constraint: 'labels_projectId_normalizedName_key',
        columns: ['projectId', 'normalizedName'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'tasks',
        constraint: 'tasks_not_own_parent_a30f01aa',
        expression: sql`"parentTaskId" <> "id"`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'tasks',
        constraint: 'tasks_id_projectId_organizationId_key',
        columns: ['id', 'projectId', 'organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'checklist_items',
        index: 'checklist_items_completedById_idx_47fde12d',
        columns: ['completedById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'checklist_items',
        index: 'checklist_items_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'checklist_items',
        index: 'checklist_items_taskId_projectId_organizationId_idx_d5b584dc',
        columns: ['taskId', 'projectId', 'organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'checklist_items',
        index: 'checklist_project_archive_fcaec312',
        columns: ['organizationId', 'projectId', 'archivedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'labels',
        index: 'labels_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'labels',
        index: 'labels_projectId_organizationId_idx_c933f812',
        columns: ['projectId', 'organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'task_labels',
        index: 'task_labels_labelId_projectId_organizationId_idx_a04dd5ea',
        columns: ['labelId', 'projectId', 'organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'task_labels',
        index: 'task_labels_organizationId_projectId_idx_5305efd9',
        columns: ['organizationId', 'projectId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'task_labels',
        index: 'task_labels_taskId_projectId_organizationId_idx_d5b584dc',
        columns: ['taskId', 'projectId', 'organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'tasks',
        index: 'tasks_parentTaskId_projectId_organizationId_idx_220d8bf9',
        columns: ['parentTaskId', 'projectId', 'organizationId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'checklist_items',
        foreignKey: {
          name: 'checklist_items_completedById_fkey',
          columns: ['completedById'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'checklist_items',
        foreignKey: {
          name: 'checklist_items_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'checklist_items',
        foreignKey: {
          name: 'checklist_items_taskId_projectId_organizationId_fkey',
          columns: ['taskId', 'projectId', 'organizationId'],
          references: {
            schema: 'public',
            table: 'tasks',
            columns: ['id', 'projectId', 'organizationId'],
          },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'labels',
        foreignKey: {
          name: 'labels_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'labels',
        foreignKey: {
          name: 'labels_projectId_organizationId_fkey',
          columns: ['projectId', 'organizationId'],
          references: { schema: 'public', table: 'projects', columns: ['id', 'organizationId'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'task_labels',
        foreignKey: {
          name: 'task_labels_labelId_projectId_organizationId_fkey',
          columns: ['labelId', 'projectId', 'organizationId'],
          references: {
            schema: 'public',
            table: 'labels',
            columns: ['id', 'projectId', 'organizationId'],
          },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'task_labels',
        foreignKey: {
          name: 'task_labels_taskId_projectId_organizationId_fkey',
          columns: ['taskId', 'projectId', 'organizationId'],
          references: {
            schema: 'public',
            table: 'tasks',
            columns: ['id', 'projectId', 'organizationId'],
          },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'tasks',
        foreignKey: {
          name: 'tasks_parentTaskId_projectId_organizationId_fkey',
          columns: ['parentTaskId', 'projectId', 'organizationId'],
          references: {
            schema: 'public',
            table: 'tasks',
            columns: ['id', 'projectId', 'organizationId'],
          },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
