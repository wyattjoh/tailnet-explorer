import { describe, expect, test } from "bun:test";
import { Cause, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { buildGraph } from "../src/graph.ts";
import { keepLastGraph } from "../src/ui/previews/model.ts";
import { GraphError } from "../src/ui/services/TailnetGraph.ts";
import { device, snapshot } from "./fixtures/tailnet.ts";

const last = AsyncResult.success<ReturnType<typeof buildGraph>, GraphError>(
  buildGraph(snapshot({ grants: [] }, [device("laptop")])),
);
const failed = (status: number, previous: Option.Option<typeof last>) =>
  AsyncResult.failure(
    Cause.fail(new GraphError({ status, message: "failed" })),
    { previousSuccess: previous },
  );

describe("keepLastGraph", () => {
  test("a refetch that cannot reach the tailnet keeps the last graph", () => {
    expect(keepLastGraph(failed(502, Option.some(last)))).toBe(last);
  });

  test("a first read that fails still shows its failure", () => {
    const first = failed(502, Option.none());
    expect(keepLastGraph(first)).toBe(first);
  });

  test.each([403, 404, 503])("a %i shows even over a last graph", (status) => {
    const refused = failed(status, Option.some(last));
    expect(keepLastGraph(refused)).toBe(refused);
  });

  test("a success passes through", () => {
    expect(keepLastGraph(last)).toBe(last);
  });
});
