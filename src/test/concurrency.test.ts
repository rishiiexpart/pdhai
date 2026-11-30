import { describe, expect, it } from "vitest";
import { mapWithConcurrency } from "@/lib/concurrency";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("mapWithConcurrency", () => {
  it("never keeps more than the limit in flight", async () => {
    let active = 0;
    let peak = 0;
    const items = Array.from({ length: 12 }, (_, i) => i);

    const out = await mapWithConcurrency(items, 3, async (n) => {
      active += 1;
      peak = Math.max(peak, active);
      await sleep(5);
      active -= 1;
      return n * 2;
    });

    expect(peak).toBe(3);
    expect(out).toEqual(items.map((n) => n * 2));
  });

  it("returns results in input order even when later items finish first", async () => {
    const items = [0, 1, 2, 3, 4];

    const out = await mapWithConcurrency(items, 5, async (n) => {
      // The last item resolves first.
      await sleep((5 - n) * 4);
      return `item-${n}`;
    });

    expect(out).toEqual(items.map((n) => `item-${n}`));
  });

  it("returns an empty array without calling the worker", async () => {
    let calls = 0;
    const out = await mapWithConcurrency<number, number>([], 3, async () => {
      calls += 1;
      return 0;
    });

    expect(out).toEqual([]);
    expect(calls).toBe(0);
  });

  it("treats a limit below one as a single worker", async () => {
    let active = 0;
    let peak = 0;

    await mapWithConcurrency([1, 2, 3], 0, async () => {
      active += 1;
      peak = Math.max(peak, active);
      await sleep(2);
      active -= 1;
      return 0;
    });

    expect(peak).toBe(1);
  });

  it("does not start more work than there are items", async () => {
    let calls = 0;
    const out = await mapWithConcurrency([1, 2], 8, async (n) => {
      calls += 1;
      return n;
    });

    expect(out).toEqual([1, 2]);
    expect(calls).toBe(2);
  });

  it("rejects when a worker throws", async () => {
    await expect(
      mapWithConcurrency([1, 2, 3], 2, async (n) => {
        if (n === 2) throw new Error("boom");
        return n;
      }),
    ).rejects.toThrow("boom");
  });
});
