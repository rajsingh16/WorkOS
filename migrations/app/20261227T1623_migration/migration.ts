#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/31bfdadaf4e38d4ea3945395cabc1ad6b2d466e8cbc6579814003957d486de07/contract';
import startContract from '../../snapshots/31bfdadaf4e38d4ea3945395cabc1ad6b2d466e8cbc6579814003957d486de07/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f4697a4115905f9b2db85ad254e78ef6e8b5cf6fdab968ef6670ae6bee584188/contract';
import endContract from '../../snapshots/f4697a4115905f9b2db85ad254e78ef6e8b5cf6fdab968ef6670ae6bee584188/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'refresh_tokens',
        column: col('familyId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'refresh_tokens',
        index: 'refresh_tokens_familyId_revokedAt_idx_1ea740d5',
        columns: ['familyId', 'revokedAt'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
