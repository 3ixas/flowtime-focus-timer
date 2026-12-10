// History sync's property test (#44): three simulated devices with random
// offline changes, against the server's rules in memory. Everything
// converges, no Session is lost and deletes win. On failure fast-check
// reports the seed and the path to the smallest failing run; rerun it with
// SYNC_SEED=<seed> (and SYNC_PATH=<path>).
import "fake-indexeddb/auto";
import fc from "fast-check";
import { describe, it } from "vitest";
import { fakeServer, opArbitrary, simulate } from "./simulation";

const runs = Number(process.env.SYNC_RUNS ?? 200);
const seed = process.env.SYNC_SEED === undefined ? undefined : Number(process.env.SYNC_SEED);
const path = process.env.SYNC_PATH;

describe("three devices syncing History", () => {
  it(
    "converge, lose no Session and let deletes win, whatever happens offline",
    async () => {
      // Clocks hours apart, so a later change can carry an earlier time; or
      // a few steps apart, so two devices can stamp the same instant.
      const skew = fc.oneof(
        fc.integer({ min: -3 * 3_600_000, max: 3 * 3_600_000 }),
        fc.constantFrom(-14_000, -7_000, 0, 7_000, 14_000),
      );
      const property = fc.asyncProperty(
        fc.array(opArbitrary(3), { minLength: 10, maxLength: 120, size: "max" }),
        fc.tuple(skew, skew, skew),
        (ops, skews) => simulate(ops, fakeServer(), skews),
      );
      const details = await fc.check(property, { numRuns: runs, seed, path });
      if (details.failed) {
        console.error(`History sync property failed: SYNC_SEED=${details.seed} SYNC_PATH=${details.counterexamplePath}`);
        throw new Error(`${fc.defaultReportMessage(details)}\n${String(details.errorInstance)}`);
      }
    },
    300_000,
  );
});
