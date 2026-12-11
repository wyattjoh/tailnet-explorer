import { describe, expect, test } from "bun:test";
import {
  SnapshotError,
  type Snapshot,
  type SnapshotSource,
} from "../src/snapshot.ts";
import { device, snapshot } from "./fixtures/tailnet.ts";
import { getGraph } from "./fixtures/graph-route.ts";

const source = (value: Snapshot | Error): SnapshotSource => ({
  read: async () => {
    if (value instanceof Error) throw value;
    return value;
  },
});

const TAILNET = snapshot({ grants: [{ src: ["*"], dst: ["*"], ip: ["*"] }] }, [
  device("a"),
  device("b"),
]);

describe("GET /api/graph", () => {
  test("serves the graph", async () => {
    const response = await getGraph(source(TAILNET));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { nodes: unknown[] };
    expect(body.nodes).toHaveLength(3);
  });

  test("a SnapshotError answers with its own status and message", async () => {
    const response = await getGraph(
      source(new SnapshotError("not configured", 503)),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "not configured" });
  });

  test("answers a failed read with a JSON 502, never a bare 500", async () => {
    const response = await getGraph(source(new Error("boom")));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "Could not read the snapshot: boom",
    });
  });
});
