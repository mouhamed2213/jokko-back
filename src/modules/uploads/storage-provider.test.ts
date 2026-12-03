import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildR2ObjectKey,
  createR2StorageProvider,
  resolvePublicStorageUrl,
} from "./storage-provider.js";

describe("storage-provider helpers", () => {
  it("normalizes bucket and relative path into a clean R2 object key", () => {
    assert.equal(buildR2ObjectKey("logos", "123-abc.png"), "logos/123-abc.png");
    assert.equal(
      buildR2ObjectKey("/products/", "/456-xyz.webp"),
      "products/456-xyz.webp",
    );
  });

  it("resolves public URLs identically for R2 custom domain and Supabase", () => {
    assert.equal(
      resolvePublicStorageUrl(
        "logos",
        "123-abc.png",
        "https://assets.jokko-business.com/",
      ),
      "https://assets.jokko-business.com/logos/123-abc.png",
    );
    assert.equal(
      resolvePublicStorageUrl(
        "products",
        "456-xyz.webp",
        "https://demo.supabase.co/storage/v1/object/public",
      ),
      "https://demo.supabase.co/storage/v1/object/public/products/456-xyz.webp",
    );
    assert.equal(
      resolvePublicStorageUrl(
        "logos",
        "https://cdn.example.com/custom.png",
        "https://assets.jokko-business.com",
      ),
      "https://cdn.example.com/custom.png",
    );
    assert.equal(
      resolvePublicStorageUrl("logos", null, "https://assets.jokko-business.com"),
      null,
    );
  });

  it("throws a clear error when R2 config is incomplete", () => {
    assert.throws(
      () =>
        createR2StorageProvider({
          endpoint: "",
          accessKeyId: "key",
          secretAccessKey: "secret",
          bucket: "jokko-assets",
        }),
      /Configuration Cloudflare R2 incomplète/,
    );
  });
});
