import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildAuthCookieOptions,
  getCookieValue,
  SHOP_AUTH_COOKIE,
  SUPER_ADMIN_AUTH_COOKIE,
} from "./auth-cookies.js";

describe("auth-cookies helper", () => {
  it("parses named cookies from Cookie header safely", () => {
    const header = `other=1; ${SHOP_AUTH_COOKIE}=eyJhbGciOiJIUzI1NiJ9.payload.sig; ${SUPER_ADMIN_AUTH_COOKIE}=sa.jwt.value`;
    assert.equal(
      getCookieValue(header, SHOP_AUTH_COOKIE),
      "eyJhbGciOiJIUzI1NiJ9.payload.sig",
    );
    assert.equal(
      getCookieValue(header, SUPER_ADMIN_AUTH_COOKIE),
      "sa.jwt.value",
    );
    assert.equal(getCookieValue(header, "missing"), undefined);
    assert.equal(getCookieValue(undefined, SHOP_AUTH_COOKIE), undefined);
  });

  it("handles URI-encoded values and '=' characters inside cookie values", () => {
    const header = `${SHOP_AUTH_COOKIE}=abc%20def==; path=/`;
    assert.equal(getCookieValue(header, SHOP_AUTH_COOKIE), "abc def==");
  });

  it("builds HttpOnly SameSite=Lax cookie options", () => {
    const opts = buildAuthCookieOptions(60_000);
    assert.equal(opts.httpOnly, true);
    assert.equal(opts.sameSite, "lax");
    assert.equal(opts.path, "/");
    assert.equal(opts.maxAge, 60_000);
  });
});
