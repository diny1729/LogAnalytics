import { describe, expect, it } from "vitest";
import {
  clearUserCache,
  extractUserIdentifier,
  generateQueryCacheKey,
  getCachedQueryResult,
  getRedisStatus,
  setCachedQueryResult
} from "./redis.js";

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

describe("redis cache helpers", () => {
  it("extractUserIdentifier returns service_principal when no token is provided", () => {
    expect(extractUserIdentifier()).toBe("service_principal");
    expect(extractUserIdentifier("")).toBe("service_principal");
  });

  it("extractUserIdentifier extracts and sanitizes JWT user claims", () => {
    const token = makeJwt({ oid: "user-123/abc@contoso.com" });
    expect(extractUserIdentifier(token)).toBe("user_user-123_abc_contoso_com");

    const upnToken = makeJwt({ upn: "alice@example.com" });
    expect(extractUserIdentifier(upnToken)).toBe("user_alice_example_com");
  });

  it("extractUserIdentifier falls back to token hash for non-JWT tokens", () => {
    const id1 = extractUserIdentifier("not-a-jwt-token");
    const id2 = extractUserIdentifier("not-a-jwt-token");
    const id3 = extractUserIdentifier("different-token");

    expect(id1).toMatch(/^token_[0-9a-f]{16}$/);
    expect(id1).toBe(id2);
    expect(id1).not.toBe(id3);
  });

  it("generateQueryCacheKey normalizes whitespace and CRLF", () => {
    const key1 = generateQueryCacheKey({
      workspaceId: "ws-1",
      query: "  AppRequests\r\n| take 10  ",
      timespan: "PT24H",
      maxRows: 1000
    });
    const key2 = generateQueryCacheKey({
      workspaceId: "ws-1",
      query: "AppRequests\n| take 10",
      timespan: "PT24H",
      maxRows: 1000
    });
    const keyDifferent = generateQueryCacheKey({
      workspaceId: "ws-2",
      query: "AppRequests\n| take 10",
      timespan: "PT24H",
      maxRows: 1000
    });

    expect(key1).toMatch(/^loganalytics:query:service_principal:[0-9a-f]{64}$/);
    expect(key1).toBe(key2);
    expect(key1).not.toBe(keyDifferent);
  });

  it("behaves as safe no-op when Redis is disconnected", async () => {
    const status = getRedisStatus();
    expect(status.connected).toBe(false);

    await expect(getCachedQueryResult("some-key")).resolves.toBeNull();
    await expect(setCachedQueryResult("some-key", { tables: [] })).resolves.toBeUndefined();
    await expect(clearUserCache()).resolves.toEqual({ clearedCount: 0, user: "none" });
  });
});
