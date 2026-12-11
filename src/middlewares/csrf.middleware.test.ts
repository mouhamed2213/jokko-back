import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NextFunction, Request, Response } from "express";
import {
  createCsrfProtection,
  isTrustedCsrfOrigin,
} from "./csrf.middleware.js";

function createMockReq(options: {
  method: string;
  headers?: Record<string, string>;
}): Request {
  const normalized: Record<string, string> = {};
  for (const [k, v] of Object.entries(options.headers ?? {})) {
    normalized[k.toLowerCase()] = v;
  }
  return {
    method: options.method,
    originalUrl: "/api/v1/sales",
    headers: normalized,
    get(name: string) {
      return normalized[name.toLowerCase()];
    },
  } as unknown as Request;
}

function createMockRes() {
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

describe("csrfProtection middleware", () => {
  const prodGuard = createCsrfProtection("production");

  it("allows safe methods (GET, HEAD, OPTIONS) even with auth cookies", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      let called = false;
      const req = createMockReq({
        method,
        headers: { cookie: "jokko_token=abc" },
      });
      const { res } = createMockRes();
      prodGuard(req, res, (() => {
        called = true;
      }) as NextFunction);
      assert.equal(called, true);
    }
  });

  it("allows mutating requests without auth cookies (e.g. Bearer API or public login)", () => {
    let called = false;
    const req = createMockReq({
      method: "POST",
      headers: { authorization: "Bearer token123" },
    });
    const { res } = createMockRes();
    prodGuard(req, res, (() => {
      called = true;
    }) as NextFunction);
    assert.equal(called, true);
  });

  it("blocks cookie-authenticated POST when X-Requested-With header is missing", () => {
    let called = false;
    const req = createMockReq({
      method: "POST",
      headers: {
        cookie: "jokko_token=abc",
        origin: "https://jokko-business.com",
      },
    });
    const mock = createMockRes();
    prodGuard(req, mock.res, (() => {
      called = true;
    }) as NextFunction);

    assert.equal(called, false);
    assert.equal(mock.getStatus(), 403);
    assert.equal((mock.getBody() as { code: string }).code, "CSRF_FORBIDDEN");
  });

  it("blocks cookie-authenticated DELETE from an untrusted origin or subdomain", () => {
    for (const badOrigin of [
      "https://evil.com",
      "https://blog.jokko-business.com",
      "http://jokko-business.com",
    ]) {
      let called = false;
      const req = createMockReq({
        method: "DELETE",
        headers: {
          cookie: "jokko_sa_token=secret",
          origin: badOrigin,
          "x-requested-with": "XMLHttpRequest",
        },
      });
      const mock = createMockRes();
      prodGuard(req, mock.res, (() => {
        called = true;
      }) as NextFunction);

      assert.equal(called, false);
      assert.equal(mock.getStatus(), 403);
    }
  });

  it("allows cookie-authenticated POST with trusted Origin and X-Requested-With", () => {
    let called = false;
    const req = createMockReq({
      method: "POST",
      headers: {
        cookie: "jokko_token=abc",
        origin: "https://jokko-business.com",
        "x-requested-with": "XMLHttpRequest",
      },
    });
    const mock = createMockRes();
    prodGuard(req, mock.res, (() => {
      called = true;
    }) as NextFunction);

    assert.equal(called, true);
    assert.equal(mock.getStatus(), 200);
  });

  it("allows Referer fallback when Origin header is absent", () => {
    let called = false;
    const req = createMockReq({
      method: "PATCH",
      headers: {
        cookie: "jokko_token=abc",
        referer: "https://www.jokko-business.com/settings",
        "x-requested-with": "XMLHttpRequest",
      },
    });
    const mock = createMockRes();
    prodGuard(req, mock.res, (() => {
      called = true;
    }) as NextFunction);

    assert.equal(called, true);
  });

  it("validates dev vs prod origins accurately", () => {
    assert.equal(isTrustedCsrfOrigin("http://localhost:5173", "development"), true);
    assert.equal(isTrustedCsrfOrigin("http://localhost:5173", "production"), false);
    assert.equal(isTrustedCsrfOrigin("https://jokko-business.com", "production"), true);
  });
});
