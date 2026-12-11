import { describe, expect, test } from "bun:test";
import {
  broadestNote,
  cameraFor,
  fieldRows,
  statusOf,
  homeCamera,
  panBy,
  sidebarGroups,
  trailFor,
  backTarget,
  endedPan,
  viewBoxOf,
  windowTrail,
  walkTo,
  zoomAt,
} from "../src/ui/focus/model.ts";

const bounds = { minX: -100, minY: -100, maxX: 100, maxY: 100 };
const size = { width: 400, height: 400 };

describe("viewBoxOf", () => {
  test("fits the bounds, centred, with the element's aspect", () => {
    const box = viewBoxOf(bounds, size, homeCamera("a"));
    expect(box.width / box.height).toBeCloseTo(1);
    expect(box.x + box.width / 2).toBeCloseTo(0);
  });

  test("zooming at the pointer keeps the world point under it", () => {
    const home = homeCamera("a");
    const world = (cam: typeof home, px: number, py: number) => {
      const box = viewBoxOf(bounds, size, cam);
      return {
        x: box.x + ((px + size.width / 2) / size.width) * box.width,
        y: box.y + ((py + size.height / 2) / size.height) * box.height,
      };
    };
    const before = world(home, 50, -30);
    const after = world(zoomAt(home, 50, -30, 2), 50, -30);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  test("panning moves the view against the drag", () => {
    const home = viewBoxOf(bounds, size, homeCamera("a"));
    const panned = viewBoxOf(bounds, size, panBy(homeCamera("a"), 40, 0));
    expect(panned.x).toBeLessThan(home.x);
  });

  test("zoom stays within limits", () => {
    expect(zoomAt(homeCamera("a"), 0, 0, 1000).k).toBe(6);
    expect(zoomAt(homeCamera("a"), 0, 0, 0.0001).k).toBe(0.3);
  });
});

describe("cameraFor", () => {
  test("a camera from another focus is the fitted view", () => {
    expect(cameraFor({ ...homeCamera("a"), k: 3 }, "b")).toEqual(
      homeCamera("b"),
    );
    expect(cameraFor({ ...homeCamera("a"), k: 3 }, "a").k).toBe(3);
  });
});

describe("trail", () => {
  test("is the device, then the focus, without a walk", () => {
    expect(trailFor([], "d", "d")).toEqual(["d"]);
    expect(trailFor([], "d", "x")).toEqual(["d", "x"]);
  });

  test("follows the walk and cuts it when stepping back", () => {
    const walk = walkTo(walkTo(["d"], "d", "d", "x"), "d", "x", "y");
    expect(walk).toEqual(["d", "x", "y"]);
    expect(trailFor(walk, "d", "x")).toEqual(["d", "x"]);
    expect(walkTo(walk, "d", "y", "d")).toEqual(["d"]);
  });
});

describe("sidebarGroups", () => {
  test("groups by family, sorted by name, skipping the Internet", () => {
    const node = (name: string, family: "admin" | "tagged" | "internet") => ({
      id: name,
      name,
      kind: "device" as const,
      family: family === "internet" ? ("other" as const) : family,
      type: "",
      status: "online" as const,
      tags: [],
      fields: [],
    });
    const groups = sidebarGroups([
      node("b", "tagged"),
      node("a", "admin"),
      node("c", "tagged"),
    ]);
    expect(groups.map((g) => [g.family, g.nodes.map((n) => n.name)])).toEqual([
      ["admin", ["a"]],
      ["tagged", ["b", "c"]],
    ]);
  });
});

describe("details card helpers", () => {
  const device = {
    id: "d",
    name: "d",
    kind: "device" as const,
    family: "admin" as const,
    type: "linux",
    status: "offline" as const,
    tags: [],
    fields: [],
    lastSeen: "2026-01-01T00:00:00Z",
  };

  test("a rule's broadest note shows only when it differs from its count", () => {
    expect(broadestNote(2, 5)).toBe("broadest for 2");
    expect(broadestNote(5, 5)).toBeUndefined();
    expect(broadestNote(0, 5)).toBeUndefined();
  });

  test("a device's presence is Online or how long ago it was seen", () => {
    expect(statusOf(device, "2026-01-01T03:00:00Z")).toEqual({
      status: "offline",
      label: "3 hr ago",
    });
    expect(
      statusOf({ ...device, status: "online" }, "2026-01-01T03:00:00Z"),
    ).toEqual({ status: "online", label: "Online" });
    expect(
      statusOf({ ...device, kind: "service", status: "service" }, ""),
    ).toBeNull();
  });

  test("attribute rows list addresses one per line and tags as tags", () => {
    const rows = fieldRows([
      { name: "OS", value: "linux" },
      { name: "Tailnet IPs", value: "100.64.0.1, fd7a::1" },
      { name: "Tags", value: "tag:a, tag:b" },
    ]);
    expect(
      rows.map(({ name, values, tone, stack }) => [name, values, tone, stack]),
    ).toEqual([
      ["OS", ["linux"], "text", false],
      ["Tailnet IPs", ["100.64.0.1", "fd7a::1"], "text", true],
      ["Tags", ["tag:a", "tag:b"], "tag", false],
    ]);
  });
});

describe("viewBoxOf insets", () => {
  const insets = { top: 100, right: 0, bottom: 100, left: 0 };

  test("frames the bounds in the area the overlays leave free", () => {
    const box = viewBoxOf(bounds, size, homeCamera("a"), insets);
    // 200 of 400 pixels are free, so the 200-unit bounds fill them exactly.
    expect(box.width).toBeCloseTo(400);
    const scale = size.width / box.width;
    const top = (bounds.minY - box.y) * scale;
    const bottom = (bounds.maxY - box.y) * scale;
    expect(top).toBeCloseTo(insets.top);
    expect(bottom).toBeCloseTo(size.height - insets.bottom);
  });

  test("an uneven inset moves the bounds' centre off the element's", () => {
    const box = viewBoxOf(bounds, size, homeCamera("a"), {
      ...insets,
      top: 200,
      bottom: 0,
    });
    expect(box.y + box.height / 2).toBeLessThan(0);
  });
});

describe("windowTrail and backTarget", () => {
  test("keeps the last five steps and says when it cut", () => {
    expect(windowTrail(["a", "b", "c"])).toEqual({
      steps: ["a", "b", "c"],
      cut: false,
    });
    expect(windowTrail(["a", "b", "c", "d", "e", "f", "g"])).toEqual({
      steps: ["c", "d", "e", "f", "g"],
      cut: true,
    });
  });

  test("stepping back leads to the previous step, or the directory from the device", () => {
    expect(backTarget(["d", "x", "y"], "d", "y")).toBe("x");
    expect(backTarget(["d", "x"], "d", "x")).toBe("d");
    expect(backTarget(["d"], "d", "d")).toBeNull();
  });
});

describe("endedPan", () => {
  test("a press that barely moved is a click; one that travelled is a pan", () => {
    expect(endedPan(0)).toBe(false);
    expect(endedPan(3)).toBe(false);
    expect(endedPan(40)).toBe(true);
  });
});
