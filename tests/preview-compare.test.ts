import { describe, expect, test } from "bun:test";
import { changesMode, graphArgs } from "../src/ui/previews/model.ts";

const changes = { number: 9001, mode: "changes" } as const;
const live = { number: 9001, mode: "live" } as const;

describe("the session's Live | Changes state", () => {
  test("changesMode is a session preview on Changes", () => {
    expect(changesMode(changes)).toBe(true);
    expect(changesMode(live)).toBe(false);
    expect(changesMode(null)).toBe(false);
  });

  test("graphArgs reads the live graph unless on Changes", () => {
    expect(graphArgs(changes)).toEqual({ preview: 9001 });
    expect(graphArgs(live)).toEqual({});
    expect(graphArgs(null)).toEqual({});
  });
});
