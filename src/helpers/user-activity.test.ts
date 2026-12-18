import test from "node:test";
import assert from "node:assert/strict";
import { UserActivityTracker } from "./user-activity.js";

test("UserActivityTracker throttles DB persistence while keeping online presence accurate", async () => {
  let clock = 100_000;
  const persisted: Array<{ userId: number; at: number }> = [];

  const tracker = new UserActivityTracker({
    persistThrottleMs: 5 * 60 * 1000,
    now: () => clock,
    persist: async (userId, at) => {
      persisted.push({ userId, at: at.getTime() });
    },
  });

  // First touch -> persists immediately
  tracker.touch(42);
  assert.equal(persisted.length, 1);
  assert.equal(tracker.getOnlineCount(5 * 60 * 1000), 1);

  // Second touch 2 minutes later -> skipped DB write, still online
  clock += 2 * 60 * 1000;
  tracker.touch(42);
  assert.equal(persisted.length, 1);
  assert.equal(tracker.getOnlineCount(5 * 60 * 1000), 1);

  // Touch 4 minutes later (total 6 min since first persist) -> persists again
  clock += 4 * 60 * 1000;
  tracker.touch(42);
  assert.equal(persisted.length, 2);

  // Another user touches
  tracker.touch(99);
  assert.equal(tracker.getOnlineCount(5 * 60 * 1000), 2);

  // Advance 6 minutes without touches -> both offline now
  clock += 6 * 60 * 1000;
  assert.equal(tracker.getOnlineCount(5 * 60 * 1000), 0);
});

test("UserActivityTracker swallows DB persistence errors gracefully", async () => {
  const tracker = new UserActivityTracker({
    persist: async () => {
      throw new Error("DB temporary blip");
    },
  });

  // Must not throw synchronously or leave unhandled rejections
  assert.doesNotThrow(() => tracker.touch(7));
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(tracker.getOnlineCount(), 1);
});
