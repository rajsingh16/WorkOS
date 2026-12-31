#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1d72c26ed973c540684265b24c14b1f0cdfb4d5560e006f93c8693c9845009b8/contract';
import endContract from '../../snapshots/1d72c26ed973c540684265b24c14b1f0cdfb4d5560e006f93c8693c9845009b8/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/204feec2460ba5d15bff5887fab146dbe4f627a9c41a89cf4e4bfe85ee6e2a7c/contract';
import startContract from '../../snapshots/204feec2460ba5d15bff5887fab146dbe4f627a9c41a89cf4e4bfe85ee6e2a7c/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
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
        table: 'board_columns',
        columns: [
          col('archivedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('boardId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('color', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('defaultFor', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('projectId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('rank', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('wipLimit', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'board_columns_defaultFor_check_422e9beb',
            sql`"defaultFor" IN ('todo', 'in_progress', 'in_review', 'done')`,
          ),
          checkExpression(
            'board_columns_status_check_688fff80',
            sql`"status" IN ('todo', 'in_progress', 'in_review', 'done')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'boards',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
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
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('columnId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('rank', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'board_columns',
        constraint: 'board_columns_boardId_defaultFor_key',
        columns: ['boardId', 'defaultFor'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'board_columns',
        constraint: 'board_columns_id_projectId_organizationId_status_key',
        columns: ['id', 'projectId', 'organizationId', 'status'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'boards',
        constraint: 'boards_id_projectId_organizationId_key',
        columns: ['id', 'projectId', 'organizationId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'boards',
        constraint: 'boards_projectId_key',
        columns: ['projectId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'board_columns',
        index: 'board_columns_boardId_projectId_organizationId_idx_d9101dd9',
        columns: ['boardId', 'projectId', 'organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'boards',
        index: 'boards_projectId_organizationId_idx_c933f812',
        columns: ['projectId', 'organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'tasks',
        index: 'tasks_columnId_archivedAt_idx_1a40f05a',
        columns: ['columnId', 'archivedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'tasks',
        index: 'tasks_columnId_projectId_organizationId_status_idx_561a3a10',
        columns: ['columnId', 'projectId', 'organizationId', 'status'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'board_columns',
        foreignKey: {
          name: 'board_columns_boardId_projectId_organizationId_fkey',
          columns: ['boardId', 'projectId', 'organizationId'],
          references: {
            schema: 'public',
            table: 'boards',
            columns: ['id', 'projectId', 'organizationId'],
          },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'boards',
        foreignKey: {
          name: 'boards_projectId_organizationId_fkey',
          columns: ['projectId', 'organizationId'],
          references: { schema: 'public', table: 'projects', columns: ['id', 'organizationId'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'tasks',
        foreignKey: {
          name: 'tasks_columnId_projectId_organizationId_status_fkey',
          columns: ['columnId', 'projectId', 'organizationId', 'status'],
          references: {
            schema: 'public',
            table: 'board_columns',
            columns: ['id', 'projectId', 'organizationId', 'status'],
          },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
