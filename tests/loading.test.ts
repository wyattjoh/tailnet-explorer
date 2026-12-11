import { describe, expect, test } from "bun:test";
import {
  multiSelectSummary,
  selectSummary,
} from "../src/ui/components/index.ts";
import { sortDirection, titleIcon } from "../src/ui/directory/chrome.ts";
import { filtersFromSearch } from "../src/ui/directory/model.ts";
import { delayFrom } from "../src/ui/loading/index.ts";

describe("delayFrom", () => {
  test("reads ?delay as milliseconds", () => {
    expect(delayFrom("?delay=4000")).toBe(4000);
  });

  test("ignores a missing, negative or non-numeric delay", () => {
    expect(delayFrom("")).toBe(0);
    expect(delayFrom("?delay=-5")).toBe(0);
    expect(delayFrom("?delay=soon")).toBe(0);
  });
});

describe("filter summaries the skeleton shares with the fields", () => {
  const options = [
    { value: "online", label: "Online" },
    { value: "offline", label: "Offline" },
  ];

  test("a single choice shows its label, or Any", () => {
    expect(selectSummary(options, "online")).toBe("Online");
    expect(selectSummary(options, "")).toBe("Any");
    expect(selectSummary([], "")).toBe("Any");
  });

  test("a multiple choice shows Any, the one choice, or a count", () => {
    expect(multiSelectSummary(options, [])).toBe("Any");
    expect(multiSelectSummary(options, ["offline"])).toBe("Offline");
    expect(multiSelectSummary([], ["tag:web"])).toBe("tag:web");
    expect(multiSelectSummary(options, ["online", "offline"])).toBe(
      "2 selected",
    );
  });
});

describe("the directory's static chrome", () => {
  test("the title icon follows the view, the person, then the tab", () => {
    expect(titleIcon(filtersFromSearch({ view: "offline" }), "offline")).toBe(
      "clock",
    );
    expect(titleIcon(filtersFromSearch({ owner: "a@b" }), "a@b")).toBe("user");
    expect(titleIcon(filtersFromSearch({ tab: "services" }), "services")).toBe(
      "service",
    );
  });

  test("name sorts A to Z first; the rest largest first", () => {
    const filters = filtersFromSearch({});
    expect(sortDirection(filters, "name")).toBe("up");
    expect(sortDirection({ ...filters, order: "desc" }, "name")).toBe("down");
    expect(sortDirection({ ...filters, order: "desc" }, "hosts")).toBe("up");
    expect(sortDirection({ ...filters, order: "asc" }, "hosts")).toBe("down");
  });
});
