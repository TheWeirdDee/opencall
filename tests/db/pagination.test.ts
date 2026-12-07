// Keyset pagination returns every row exactly once, even when rows share a sort key.
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@opencall/db";
import { Actor, requestFields, slug, startHarness, type Harness } from "../support/api";

let harness: Harness;
beforeAll(async () => {
  harness = await startHarness(inject("databaseUrl"));
});
afterAll(() => harness.close());

describe("pagination", () => {
  it("neither skips nor repeats requests created at the same instant", async () => {
    const owner = await new Actor(harness).signIn();
    const ws = (await owner.call("POST", "/workspaces", { name: "Pages", slug: slug() })).data;
    const created: string[] = [];
    for (let n = 0; n < 5; n++) {
      const result = await owner.call("POST", `/workspaces/${ws.id}/requests`, requestFields(`Will the example project ship release ${n} before the deadline?`));
      expect(result.status).toBe(200);
      created.push(result.data.id);
    }
    // The worst case for a timestamp cursor: every row has the same creation time.
    await harness.core.db.update(schema.requests).set({ createdAt: new Date("2026-12-01T00:00:00.123456Z") }).where(eq(schema.requests.workspaceId, ws.id));

    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const result = await owner.call("GET", `/workspaces/${ws.id}/requests?limit=2${cursor ? `&cursor=${cursor}` : ""}`);
      expect(result.status).toBe(200);
      seen.push(...result.data.map((r: { id: string }) => r.id));
      cursor = result.meta.nextCursor;
      if (!cursor) break;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual([...created].sort());
  });

  it("rejects a cursor that is not a row id", async () => {
    const result = await new Actor(harness).call("GET", "/evidence?cursor=12345");
    expect(result.status).toBe(400);
  });
});
