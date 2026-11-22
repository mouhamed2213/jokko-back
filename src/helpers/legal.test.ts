import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertDeletionConfirmation,
  assertTermsAccepted,
  CURRENT_TERMS_VERSION,
  DELETE_ACCOUNT_CONFIRMATION_WORD,
} from "./legal.js";
import { BadRequestError } from "../utils/errors.js";

describe("legal compliance helpers", () => {
  it("exposes a valid ISO date terms version", () => {
    assert.match(CURRENT_TERMS_VERSION, /^\d{4}-\d{2}-\d{2}$/);
  });

  it("accepts strictly boolean true for terms acceptance", () => {
    assert.doesNotThrow(() => assertTermsAccepted(true));
  });

  it("rejects missing, false or stringified terms acceptance", () => {
    for (const invalid of [false, undefined, null, "true", 1]) {
      assert.throws(() => assertTermsAccepted(invalid), BadRequestError);
    }
  });

  it("accepts confirmation word case-insensitively with whitespace", () => {
    assert.doesNotThrow(() =>
      assertDeletionConfirmation(DELETE_ACCOUNT_CONFIRMATION_WORD),
    );
    assert.doesNotThrow(() => assertDeletionConfirmation("  supprimer  "));
  });

  it("rejects invalid deletion confirmation inputs", () => {
    for (const invalid of ["", "delete", "OUI", null, undefined, 123]) {
      assert.throws(
        () => assertDeletionConfirmation(invalid),
        BadRequestError,
      );
    }
  });
});
