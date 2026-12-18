import { describe, expect, it } from "vitest";
import { readStorageConfig, storageOrigins } from "./config";

const env = { S3_BUCKET: "captiondeck", S3_ENDPOINT_URL_S3: "https://t3.storage.dev", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s" };
describe("storage config", () => {
  it("is null unless everything needed is present", () => {
    expect(readStorageConfig({})).toBeNull();
    expect(readStorageConfig({ ...env, S3_SECRET_ACCESS_KEY: "" })).toBeNull();
    expect(readStorageConfig({ ...env, S3_ENDPOINT_URL_S3: "http://t3.storage.dev" })).toBeNull();
    expect(readStorageConfig({ ...env, S3_ENDPOINT_URL_S3: "not a url" })).toBeNull();
  });
  it("defaults the region to auto", () => {
    expect(readStorageConfig(env)?.region).toBe("auto");
  });
  it("lists the endpoint and the bucket's own address for the CSP", () => {
    expect(storageOrigins(env)).toEqual(["https://t3.storage.dev", "https://captiondeck.t3.storage.dev"]);
    expect(storageOrigins({})).toEqual([]);
  });
});
