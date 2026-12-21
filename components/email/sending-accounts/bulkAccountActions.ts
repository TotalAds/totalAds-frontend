export type BulkItemResult = {
  id: string;
  email: string;
  outcome: "success" | "skipped" | "failed";
  reason?: string;
};

export type BulkOperationResult = {
  action: string;
  success: number;
  skipped: number;
  failed: number;
  items: BulkItemResult[];
};

export function summarizeBulk(action: string, items: BulkItemResult[]): BulkOperationResult {
  return {
    action,
    success: items.filter((item) => item.outcome === "success").length,
    skipped: items.filter((item) => item.outcome === "skipped").length,
    failed: items.filter((item) => item.outcome === "failed").length,
    items,
  };
}

export async function runBounded<T>(
  items: T[],
  worker: (item: T, index: number) => Promise<void>,
  concurrency = 2
) {
  const limit = Math.max(1, concurrency);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
}

export function uniqueDomains(emails: string[]) {
  return Array.from(new Set(emails.map((email) => (email.split("@").pop() || "").toLowerCase()).filter(Boolean)));
}
