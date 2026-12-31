#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/15068c53334bc13f25cd424136d3026fe674b245a48924519e0db4804dc08f07/contract';
import endContract from '../../snapshots/15068c53334bc13f25cd424136d3026fe674b245a48924519e0db4804dc08f07/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f4697a4115905f9b2db85ad254e78ef6e8b5cf6fdab968ef6670ae6bee584188/contract';
import startContract from '../../snapshots/f4697a4115905f9b2db85ad254e78ef6e8b5cf6fdab968ef6670ae6bee584188/contract.json' with { type: 'json' };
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
        table: 'invitations',
        columns: [
          col('acceptedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('acceptedById', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('expiresAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('inviterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('revokedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('pending'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('tokenHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'invitations_role_check_6ecef67e',
            sql`"role" IN ('owner', 'admin', 'manager', 'member')`,
          ),
          checkExpression(
            'invitations_status_check_74331475',
            sql`"status" IN ('pending', 'accepted', 'expired', 'revoked')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'invitations',
        constraint: 'invitations_tokenHash_key',
        columns: ['tokenHash'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invitations',
        index: 'invitations_acceptedById_idx_718fa3c6',
        columns: ['acceptedById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invitations',
        index: 'invitations_expiresAt_status_idx_63867ed3',
        columns: ['expiresAt', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invitations',
        index: 'invitations_inviterId_idx_c2d8c6d6',
        columns: ['inviterId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invitations',
        index: 'invitations_organizationId_idx_2e17ef41',
        columns: ['organizationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invitations',
        index: 'invitations_organizationId_status_email_idx_c3cdedc2',
        columns: ['organizationId', 'status', 'email'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invitations',
        foreignKey: {
          name: 'invitations_acceptedById_fkey',
          columns: ['acceptedById'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invitations',
        foreignKey: {
          name: 'invitations_inviterId_fkey',
          columns: ['inviterId'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invitations',
        foreignKey: {
          name: 'invitations_organizationId_fkey',
          columns: ['organizationId'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
