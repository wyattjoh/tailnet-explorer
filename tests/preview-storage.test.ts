import { describe, expect, test } from "bun:test";
import {
  adoptedPreview,
  sessionFrom,
  storeSession,
} from "../src/ui/previews/PreviewStorage.ts";

describe("the session's preview in sessionStorage", () => {
  test("a saved session decodes back", () => {
    const session = { number: 9001, mode: "live" } as const;
    expect(sessionFrom(storeSession(session))).toEqual(session);
  });

  test("nothing usable decodes to null", () => {
    for (const stored of [
      "",
      "{",
      "null",
      '{"number":9001}',
      '{"number":9001,"mode":"before"}',
      '{"number":0,"mode":"changes"}',
      '{"number":1.5,"mode":"changes"}',
      '{"number":"9001","mode":"changes"}',
    ])
      expect(sessionFrom(stored)).toBeNull();
  });
});

describe("an entry URL's ?preview=N", () => {
  test("opens the PR on Changes and leaves the address", () => {
    expect(adoptedPreview("/?preview=9001", true)).toEqual({
      url: "/",
      session: { number: 9001, mode: "changes" },
    });
  });

  test("when previews are off a preview link opens the live view without its PR filter", () => {
    expect(
      adoptedPreview("/?preview=7&view=pr-rule&rule=G1&focus=a#top", false),
    ).toEqual({
      url: "/?focus=a#top",
      session: undefined,
    });
  });

  test("keeps every other key and the hash", () => {
    expect(adoptedPreview("/?focus=a&preview=7&tags=x#top", true)).toEqual({
      url: "/?focus=a&tags=x#top",
      session: { number: 7, mode: "changes" },
    });
  });

  test("a key that is not a PR number is dropped and opens none", () => {
    expect(adoptedPreview("/?preview=abc&tab=services", true)).toEqual({
      url: "/?tab=services",
      session: undefined,
    });
  });

  test("a URL without the key is left alone", () => {
    expect(adoptedPreview("/?focus=a", true)).toBeUndefined();
  });
});
