export class WorkflowError extends Error {
  constructor(readonly code: 400 | 403 | 404 | 409, message: string) {
    super(message);
  }
}

type Ranked = { id: string; rank: string };
export type Position = "start" | "end" | { previousId: string; nextId: string };

export function compareRank(a: Ranked, b: Ranked) {
  return a.rank === b.rank ? a.id.localeCompare(b.id) : a.rank < b.rank ? -1 : 1;
}

// Fractional hex digits. Trailing zeroes are insignificant and never stored.
export function isCanonicalRank(rank: string | null): rank is string {
  return rank !== null && /^[0-9a-f]*[1-9a-f]$/.test(rank);
}

export function legacyRank(task: { id: string; createdAt: Date }) {
  return "8" + task.createdAt.getTime().toString(16).padStart(14, "0") + task.id.replaceAll("-", "") + "8";
}

export function insertRank(sorted: Ranked[], position: Position): string {
  let index = position === "start" ? 0 : sorted.length;
  if (typeof position === "object") {
    index = sorted.findIndex(row => row.id === position.previousId) + 1;
    if (!index || sorted[index]?.id !== position.nextId)
      throw new WorkflowError(409, "Destination neighbors changed. Reload the board.");
  }
  const left = sorted[index - 1]?.rank ?? "";
  const right = sorted[index]?.rank;
  if (right && left >= right) throw new WorkflowError(409, "Ordering conflict. Move a neighbor first.");

  // Reserve space for many consecutive appends/prepends before extending precision.
  const width = Math.max(16, left.length, right?.length ?? 0);
  const full = 16n ** BigInt(width);
  const low = BigInt("0x" + left.padEnd(width, "0"));
  const high = right ? BigInt("0x" + right.padEnd(width, "0")) : full;
  const step = full >> 32n;
  if (high - low > step * 2n && (!left || !right) && (left || right)) {
    return (left ? low + step : high - step).toString(16).padStart(width, "0").replace(/0+$/, "");
  }
  return ((low + high) * 8n).toString(16).padStart(width + 1, "0").replace(/0+$/, "");
}

export function checkMoveAccess(manager: boolean, userId: string, assignee: string | null, sameColumn: boolean, stale = false) {
  if (!manager && assignee !== userId) throw new WorkflowError(403, "Insufficient permissions.");
  if (stale) throw new WorkflowError(409, "Task changed. Reload the board.");
  if (!manager && sameColumn) throw new WorkflowError(403, "Insufficient permissions.");
}
