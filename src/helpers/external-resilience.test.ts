import test from "node:test";
import assert from "node:assert/strict";
import { CircuitBreaker, withTimeout } from "./external-resilience.js";
import { ServiceUnavailableError } from "../utils/errors.js";

test("withTimeout resolves normally when operation finishes within deadline", async () => {
  const value = await withTimeout(async () => "ok", 200, "test-service");
  assert.equal(value, "ok");
});

test("withTimeout rejects with ServiceUnavailableError (503) when deadline expires", async () => {
  await assert.rejects(
    () =>
      withTimeout(
        () => new Promise((resolve) => setTimeout(resolve, 150)),
        20,
        "Mailtrap",
      ),
    (err: unknown) => {
      assert.ok(err instanceof ServiceUnavailableError);
      assert.equal(err.statusCode, 503);
      assert.equal(err.code, "EXTERNAL_SERVICE_TIMEOUT");
      return true;
    },
  );
});

test("CircuitBreaker opens after threshold failures, fails fast during cooldown, and recovers on probe success", async () => {
  let clock = 1_000;
  const breaker = new CircuitBreaker({
    name: "mailtrap-test",
    failureThreshold: 2,
    cooldownMs: 30_000,
    now: () => clock,
  });

  // 1st failure -> still CLOSED
  await assert.rejects(() => breaker.execute(async () => { throw new Error("ECONNREFUSED"); }));
  assert.equal(breaker.getSnapshot().state, "CLOSED");

  // 2nd failure -> transitions to OPEN
  await assert.rejects(() => breaker.execute(async () => { throw new Error("ECONNREFUSED"); }));
  assert.equal(breaker.getSnapshot().state, "OPEN");

  // During cooldown -> fails fast without even invoking the operation
  let calledDuringOpen = false;
  await assert.rejects(
    () =>
      breaker.execute(async () => {
        calledDuringOpen = true;
        return "should-not-run";
      }),
    (err: unknown) => {
      assert.ok(err instanceof ServiceUnavailableError);
      assert.equal(err.statusCode, 503);
      assert.equal(err.code, "EXTERNAL_SERVICE_CIRCUIT_OPEN");
      return true;
    },
  );
  assert.equal(calledDuringOpen, false);

  // Advance past cooldown -> HALF_OPEN probe succeeds -> recovers to CLOSED
  clock += 31_000;
  assert.equal(breaker.getSnapshot().state, "HALF_OPEN");
  const result = await breaker.execute(async () => "recovered");
  assert.equal(result, "recovered");
  assert.equal(breaker.getSnapshot().state, "CLOSED");
  assert.equal(breaker.getSnapshot().consecutiveFailures, 0);
});

test("CircuitBreaker re-opens immediately if HALF_OPEN probe fails", async () => {
  let clock = 10_000;
  const breaker = new CircuitBreaker({
    name: "storage-test",
    failureThreshold: 1,
    cooldownMs: 10_000,
    now: () => clock,
  });

  await assert.rejects(() => breaker.execute(async () => { throw new Error("502 Bad Gateway"); }));
  assert.equal(breaker.getSnapshot().state, "OPEN");

  // Advance past cooldown and fail probe
  clock += 11_000;
  await assert.rejects(() => breaker.execute(async () => { throw new Error("still down"); }));
  assert.equal(breaker.getSnapshot().state, "OPEN");
  assert.equal(breaker.getSnapshot().nextAttemptAt, clock + 10_000);
});
