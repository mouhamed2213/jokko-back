import test from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeRecord,
  sanitizeSentryEvent,
  shouldEnableSentry,
} from "./sentry.js";

test("shouldEnableSentry enables Sentry only in production with a valid HTTP(S) DSN", () => {
  assert.equal(shouldEnableSentry("https://abc@o123.ingest.sentry.io/456", "production"), true);
  assert.equal(shouldEnableSentry("https://abc@o123.ingest.sentry.io/456", "development"), false);
  assert.equal(shouldEnableSentry("https://abc@o123.ingest.sentry.io/456", "test"), false);
  assert.equal(shouldEnableSentry("", "production"), false);
  assert.equal(shouldEnableSentry("   ", "production"), false);
  assert.equal(shouldEnableSentry("invalid-dsn", "production"), false);
});

test("sanitizeRecord redacts sensitive keys recursively while preserving safe metadata", () => {
  const cleaned = sanitizeRecord({
    authorization: "Bearer secret-jwt",
    cookie: "jokko_token=abc",
    nested: {
      password: "my-password",
      shopId: 12,
    },
    errorId: "ERR-1234ABCD",
  });

  assert.deepEqual(cleaned, {
    authorization: "[Filtered]",
    cookie: "[Filtered]",
    nested: {
      password: "[Filtered]",
      shopId: 12,
    },
    errorId: "ERR-1234ABCD",
  });
});

test("sanitizeSentryEvent strips request cookies, auth headers and password payloads", () => {
  const event = sanitizeSentryEvent({
    request: {
      headers: {
        authorization: "Bearer xyz",
        "user-agent": "Mozilla/5.0",
      },
      cookies: { jokko_token: "secret" },
      data: {
        email: "user@example.com",
        newPassword: "SuperSecret123",
      },
    },
    extra: {
      errorId: "ERR-9999AAAA",
      api_key: "key-123",
    },
  });

  assert.equal(event.request?.headers?.authorization, "[Filtered]");
  assert.equal(event.request?.headers?.["user-agent"], "Mozilla/5.0");
  assert.equal("cookies" in (event.request ?? {}), false);
  assert.deepEqual(event.request?.data, {
    email: "user@example.com",
    newPassword: "[Filtered]",
  });
  assert.deepEqual(event.extra, {
    errorId: "ERR-9999AAAA",
    api_key: "[Filtered]",
  });
});
