#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/15068c53334bc13f25cd424136d3026fe674b245a48924519e0db4804dc08f07/contract';
import startContract from '../../snapshots/15068c53334bc13f25cd424136d3026fe674b245a48924519e0db4804dc08f07/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/6150c6fafdc7f5ad88bc9b993e490bf4a9ce4895de39fe6a54133d3a0385b09b/contract';
import endContract from '../../snapshots/6150c6fafdc7f5ad88bc9b993e490bf4a9ce4895de39fe6a54133d3a0385b09b/contract.json' with { type: 'json' };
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
        table: 'workspace_memberships',
        columns: [
          col('addedById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('workspaceId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['workspaceId', 'userId'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspaces',
        columns: [
          col('archivedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('active'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'workspaces_status_check_28420b15',
            sql`"status" IN ('active', 'archived')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'workspaces',
        constraint: 'workspaces_id_organizationId_key',
        columns: ['id', 'organizationId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'workspaces',
        constraint: 'workspaces_organizationId_slug_key',
        columns: ['organizationId', 'slug'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_memberships',
        index: 'workspace_memberships_addedById_idx_e7278b5d',
        columns: ['addedById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_memberships',
        index: 'workspace_memberships_organizationId_userId_idx_28366c8d',
        columns: ['organizationId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_memberships',
        index: 'workspace_memberships_workspaceId_organizationId_idx_39bfc1be',
        columns: ['workspaceId', 'organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspaces',
        index: 'workspaces_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspaces',
        index: 'workspaces_organizationId_idx_2e17ef41',
        columns: ['organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspaces',
        index: 'workspaces_organizationId_status_idx_21af5e82',
        columns: ['organizationId', 'status'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_memberships',
        foreignKey: {
          name: 'workspace_memberships_addedById_fkey',
          columns: ['addedById'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_memberships',
        foreignKey: {
          name: 'workspace_memberships_organizationId_userId_fkey',
          columns: ['organizationId', 'userId'],
          references: {
            schema: 'public',
            table: 'memberships',
            columns: ['organizationId', 'userId'],
          },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_memberships',
        foreignKey: {
          name: 'workspace_memberships_workspaceId_organizationId_fkey',
          columns: ['workspaceId', 'organizationId'],
          references: { schema: 'public', table: 'workspaces', columns: ['id', 'organizationId'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspaces',
        foreignKey: {
          name: 'workspaces_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspaces',
        foreignKey: {
          name: 'workspaces_organizationId_fkey',
          columns: ['organizationId'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
