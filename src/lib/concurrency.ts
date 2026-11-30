/**
 * Runs `worker` for every item with at most `limit` calls in flight.
 *
 * Built on `Promise.all`: a slow page never blocks the pages queued behind it,
 * while the cap keeps concurrent provider requests low enough to stay clear of
 * rate limits and per-request timeouts. Results keep the input order, so page
 * numbers stay stable no matter which request finishes first.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const total = items.length;
  const results = new Array<R>(total);
  if (!total) return results;

  // A missing, zero or negative limit degrades to a single worker.
  const width = Math.min(Math.max(1, Math.floor(limit) || 1), total);
  let next = 0;

  const runners = Array.from({ length: width }, async () => {
    while (next < total) {
      const index = next++;
      results[index] = await worker(items[index] as T, index);
    }
  });

  await Promise.all(runners);
  return results;
}
