import { describe, expect, test } from "bun:test";
import { homeCamera, panBy, viewBoxOf, zoomAt } from "../src/ui/focus/model.ts";
import {
  applyAffine,
  centreOn,
  clampPoint,
  grabOffset,
  compose,
  fadesAt,
  followSegment,
  lineEnds,
  invert,
  lineText,
  mixAffine,
  mixPoint,
  moments,
  nearAffine,
  nearPoint,
  nearSegment,
  ORIGIN,
  parseDuration,
  parseLine,
  parseTranslate,
  pathText,
  sameDrawing,
  sceneOf,
  sceneChange,
  sceneText,
  startScene,
  translateText,
  tweenPoint,
  tweenSegment,
  viewAffine,
  visibleBox,
} from "../src/ui/focus/motion.ts";

const bounds = { minX: -300, minY: -200, maxX: 340, maxY: 260 };
const size = { width: 1000, height: 640 };
const insets = { top: 0, bottom: 0, left: 0, right: 244 };
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe("sceneChange", () => {
  const at = { focus: "server", filter: "a" };
  test("a new focus is a move, whatever the filters", () => {
    expect(sceneChange(at, { focus: "laptop", filter: "a" })).toBe("moved");
    expect(sceneChange(at, { focus: "laptop", filter: "b" })).toBe("moved");
  });
  test("new filters around the same focus replay in place", () => {
    expect(sceneChange(at, { focus: "server", filter: "b" })).toBe(
      "refiltered",
    );
  });
  test("the same focus and filters change nothing", () => {
    expect(sceneChange(at, { ...at })).toBeNull();
  });
});

describe("affine", () => {
  const m = { k: 2, x: 10, y: -4 };
  test("compose applies the inner transform first", () => {
    const n = { k: 0.5, x: 3, y: 7 };
    close(
      applyAffine(compose(m, n), { x: 5, y: 6 }),
      applyAffine(m, applyAffine(n, { x: 5, y: 6 })),
    );
  });
  test("invert undoes a transform", () => {
    close(applyAffine(invert(m), applyAffine(m, { x: 5, y: 6 })), {
      x: 5,
      y: 6,
    });
  });
  test("mixAffine runs from one end to the other", () => {
    const n = { k: 4, x: 0, y: 0 };
    expect(mixAffine(m, n, 0)).toEqual(m);
    expect(mixAffine(m, n, 1)).toEqual(n);
    expect(mixAffine(m, n, 0.5)).toEqual({ k: 3, x: 5, y: -2 });
  });
});

describe("sceneOf", () => {
  const fit = viewBoxOf(bounds, size, homeCamera("a"), insets);
  test("the fitted view needs no transform", () => {
    expect(sceneOf(fit, size, insets, homeCamera("a"))).toEqual({
      k: 1,
      x: 0,
      y: 0,
    });
  });
  test("a camera through the fit matches its own viewBox", () => {
    const camera = panBy(zoomAt(homeCamera("a"), 120, -80, 1.7), -35, 60);
    const scene = sceneOf(fit, size, insets, camera);
    const box = viewBoxOf(bounds, size, camera, insets);
    const seen = visibleBox(fit, scene);
    expect(seen.x).toBeCloseTo(box.x, 6);
    expect(seen.y).toBeCloseTo(box.y, 6);
    expect(seen.width).toBeCloseTo(box.width, 6);
    expect(seen.height).toBeCloseTo(box.height, 6);
    // The same graph point lands on the same pixel either way.
    const p = { x: 42, y: -17 };
    close(
      applyAffine(compose(viewAffine(fit, size), scene), p),
      applyAffine(viewAffine(box, size), p),
    );
  });
});

describe("startScene", () => {
  test("the first frame after a move draws every old place where it was", () => {
    const from = viewBoxOf(bounds, size, homeCamera("a"), insets);
    const to = viewBoxOf(
      { minX: -500, minY: -420, maxX: 480, maxY: 400 },
      size,
      homeCamera("b"),
      insets,
    );
    const current = sceneOf(
      from,
      size,
      insets,
      zoomAt(homeCamera("a"), 30, 10, 1.4),
    );
    const anchor = { x: 172.8, y: -78.9 };
    const start = startScene({
      from,
      fromSize: size,
      to,
      toSize: size,
      current,
      anchor,
    });
    const old = { x: -53.5, y: 182.3 };
    close(
      applyAffine(compose(viewAffine(to, size), start), {
        x: old.x - anchor.x,
        y: old.y - anchor.y,
      }),
      applyAffine(compose(viewAffine(from, size), current), old),
    );
  });
});

describe("tweenPoint", () => {
  const scene = { from: { k: 3, x: -40, y: 25 }, to: { k: 1, x: 0, y: 0 } };
  const from = { x: 10, y: -20 };
  const to = { x: 190, y: 60 };
  test("starts and ends where the point does", () => {
    close(tweenPoint(scene, from, to, 0), from);
    close(tweenPoint(scene, from, to, 1), to);
  });
  test("runs straight on screen while the scene zooms", () => {
    const start = applyAffine(scene.from, from);
    const end = applyAffine(scene.to, to);
    for (const t of [0.25, 0.5, 0.8])
      close(
        applyAffine(
          mixAffine(scene.from, scene.to, t),
          tweenPoint(scene, from, to, t),
        ),
        mixPoint(start, end, t),
      );
  });
  test("tweenSegment moves both ends", () => {
    const s = tweenSegment(
      scene,
      { x1: 10, y1: -20, x2: 0, y2: 0 },
      { x1: 190, y1: 60, x2: 5, y2: 5 },
      0.5,
    );
    close({ x: s.x1, y: s.y1 }, tweenPoint(scene, from, to, 0.5));
    close(
      { x: s.x2, y: s.y2 },
      tweenPoint(scene, { x: 0, y: 0 }, { x: 5, y: 5 }, 0.5),
    );
  });
  test("moments span 0 to 1", () => {
    expect(moments(4)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });
});

describe("visibleBox", () => {
  const fit = { x: -100, y: -50, width: 400, height: 200 };
  test("the identity scene shows the fit", () => {
    expect(visibleBox(fit, { k: 1, x: 0, y: 0 })).toEqual(fit);
  });
  test("a scene twice as large shows half as much, about its origin", () => {
    expect(visibleBox(fit, { k: 2, x: 0, y: 0 })).toEqual({
      x: -50,
      y: -25,
      width: 200,
      height: 100,
    });
  });
});

describe("near", () => {
  test("places a hair apart are the same place", () => {
    expect(nearPoint({ x: 1, y: 2 }, { x: 1.04, y: 2 })).toBe(true);
    expect(nearPoint({ x: 1, y: 2 }, { x: 1.06, y: 2 })).toBe(false);
  });
  test("a line is near when both ends are", () => {
    const line = { x1: 0, y1: 0, x2: 10, y2: 10 };
    expect(nearSegment(line, { ...line, x2: 10.01 })).toBe(true);
    expect(nearSegment(line, { ...line, y1: 1 })).toBe(false);
  });
  test("a scene is near when its scale and shift are", () => {
    const scene = { k: 1, x: 5, y: 5 };
    expect(nearAffine(scene, { k: 1.00001, x: 5.01, y: 5 })).toBe(true);
    expect(nearAffine(scene, { k: 1.01, x: 5, y: 5 })).toBe(false);
  });
});

describe("parsing", () => {
  test("parseTranslate reads a transform attribute", () => {
    expect(parseTranslate("translate(172.8 -78.9)")).toEqual({
      x: 172.8,
      y: -78.9,
    });
    expect(parseTranslate("translate(1, 2) rotate(30)")).toEqual({
      x: 1,
      y: 2,
    });
    expect(parseTranslate("rotate(30)")).toBeNull();
    expect(parseTranslate(null)).toBeNull();
  });
  test("parseLine reads a straight path", () => {
    expect(parseLine("M0.0 -22.0L-3.5 168.0")).toEqual({
      x1: 0,
      y1: -22,
      x2: -3.5,
      y2: 168,
    });
    expect(parseLine("M 0.5 -2e-5 L 3 168.25")).toEqual({
      x1: 0.5,
      y1: -2e-5,
      x2: 3,
      y2: 168.25,
    });
    expect(parseLine("M0 0C1 1 2 2 3 3")).toBeNull();
    expect(parseLine(null)).toBeNull();
  });
  test("parseDuration reads milliseconds and seconds", () => {
    expect(parseDuration("320ms", 1)).toBe(320);
    expect(parseDuration(" 0.3s ", 1)).toBe(300);
    expect(parseDuration("", 400)).toBe(400);
    expect(parseDuration("fast", 400)).toBe(400);
  });
});

describe("text", () => {
  test("CSS values carry units", () => {
    expect(translateText({ x: 1, y: -2.345 })).toBe(
      "translate(1.00px, -2.35px)",
    );
    expect(sceneText({ k: 1.5, x: 10, y: 0 })).toBe(
      "translate(10.000px, 0.000px) scale(1.50000)",
    );
    expect(lineText({ x1: 0, y1: 1, x2: 2, y2: 3 })).toBe(
      "M0.00 1.00L2.00 3.00",
    );
    expect(pathText({ x1: 0, y1: 1, x2: 2, y2: 3 })).toBe(
      'path("M0.00 1.00L2.00 3.00")',
    );
  });
});

describe("dragging the minimap", () => {
  const fit = viewBoxOf(bounds, size, homeCamera("a"), insets);
  const camera = panBy(zoomAt(homeCamera("a"), 30, 10, 1.6), -35, 60);
  const boxOf = (cam: typeof camera) =>
    visibleBox(fit, sceneOf(fit, size, insets, cam));
  const centre = (box: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => ({
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
  });

  test("centreOn puts the visible box's centre on the target and keeps the zoom", () => {
    const target = { x: 120, y: -75 };
    const next = centreOn(camera, fit, size, insets, target);
    expect(next.k).toBe(camera.k);
    expect(centre(boxOf(next)).x).toBeCloseTo(target.x, 6);
    expect(centre(boxOf(next)).y).toBeCloseTo(target.y, 6);
    expect(boxOf(next).width).toBeCloseTo(boxOf(camera).width, 6);
  });

  test("centreOn on the current centre changes nothing", () => {
    const next = centreOn(camera, fit, size, insets, centre(boxOf(camera)));
    expect(next.tx).toBeCloseTo(camera.tx, 6);
    expect(next.ty).toBeCloseTo(camera.ty, 6);
  });

  test("a press inside the rectangle keeps the grab offset; outside it jumps the centre", () => {
    const box = boxOf(camera);
    const c = centre(box);
    expect(grabOffset(box, { x: c.x + 10, y: c.y - 5 })).toEqual({
      x: 10,
      y: -5,
    });
    expect(grabOffset(box, { x: box.x - 50, y: c.y })).toEqual({ x: 0, y: 0 });
  });

  test("dragging inside the rectangle moves it by the pointer's delta", () => {
    const box = boxOf(camera);
    const c = centre(box);
    const press = { x: c.x + 10, y: c.y - 5 };
    const grab = grabOffset(box, press);
    const moved = { x: press.x + 40, y: press.y + 25 };
    const next = centreOn(camera, fit, size, insets, {
      x: moved.x - grab.x,
      y: moved.y - grab.y,
    });
    expect(centre(boxOf(next)).x).toBeCloseTo(c.x + 40, 6);
    expect(centre(boxOf(next)).y).toBeCloseTo(c.y + 25, 6);
  });

  test("clampPoint keeps the pointer inside the minimap", () => {
    const area = { x: -100, y: -50, width: 200, height: 100 };
    expect(clampPoint(area, { x: 500, y: -500 })).toEqual({ x: 100, y: -50 });
    expect(clampPoint(area, { x: 3, y: 4 })).toEqual({ x: 3, y: 4 });
  });
});

describe("lines riding on their nodes", () => {
  const at = new Map([
    ["a", { x: 0, y: 0 }],
    ["b", { x: 100, y: 0 }],
  ]);
  test("lineEnds pairs each end with the node it sits on", () => {
    const line = { x1: 90, y1: 0, x2: 10, y2: 0 };
    expect(lineEnds("a\nb", line, (id) => at.get(id))).toEqual(["b", "a"]);
    expect(
      lineEnds("a\nb", { x1: 10, y1: 0, x2: 90, y2: 0 }, (id) => at.get(id)),
    ).toEqual(["a", "b"]);
  });
  test("lineEnds still pairs when only one node has a place", () => {
    const line = { x1: 90, y1: 0, x2: 10, y2: 0 };
    expect(lineEnds("a\nc", line, (id) => at.get(id))).toEqual(["c", "a"]);
  });
  test("lineEnds names no ends for a marker's line", () => {
    expect(
      lineEnds("more:a", { x1: 0, y1: 0, x2: 1, y2: 1 }, (id) => at.get(id)),
    ).toBeNull();
  });
  test("followSegment moves each end by its own node's shift", () => {
    expect(
      followSegment(
        { x1: 10, y1: 0, x2: 90, y2: 0 },
        { x: 5, y: -5 },
        { x: 0, y: 20 },
      ),
    ).toEqual({ x1: 15, y1: -5, x2: 90, y2: 20 });
  });
  test("a line followed from its nodes' starts ends attached at every moment", () => {
    // Node a runs from (0, 50) to (0, 0) and b stays at (100, 0), while the scene zooms.
    const scene = { from: { k: 2, x: 10, y: 0 }, to: { k: 1, x: 0, y: 0 } };
    const end = { x1: 10, y1: 0, x2: 90, y2: 0 };
    const start = followSegment(end, { x: 0, y: 50 }, ORIGIN);
    for (const t of moments(4)) {
      const node = tweenPoint(scene, { x: 0, y: 50 }, { x: 0, y: 0 }, t);
      const line = tweenSegment(scene, start, end, t);
      expect(line.x1 - node.x).toBeCloseTo(10);
      expect(line.y1 - node.y).toBeCloseTo(0);
      expect(line.x2).toBeCloseTo(90);
    }
  });
});

describe("sameDrawing", () => {
  const drawing = {
    focus: "a",
    filter: "[]",
    fit: { x: 0, y: 0, width: 100, height: 80 },
    size: { width: 400, height: 320 },
    right: 0,
    camera: { focus: "a", k: 1, tx: 0, ty: 0 },
  };
  test("a hover's render draws the same scene", () => {
    expect(sameDrawing(drawing, { ...drawing })).toBe(true);
  });
  test("a new focus, filters, fit, size, inset or camera draws another", () => {
    for (const next of [
      { ...drawing, focus: "b" },
      { ...drawing, filter: "[1]" },
      { ...drawing, fit: { ...drawing.fit, height: 81 } },
      { ...drawing, size: { width: 400, height: 314 } },
      { ...drawing, right: 220 },
      { ...drawing, camera: { ...drawing.camera, k: 1.5 } },
    ])
      expect(sameDrawing(drawing, next)).toBe(false);
  });
});

describe("fadesAt", () => {
  test("a fade from 0 stands at the move's progress", () => {
    expect(fadesAt(new Map([["guides", 0]]), 0.4).get("guides")).toBeCloseTo(
      0.4,
      6,
    );
  });
  test("an interrupted fade carries on from where it stood, never back to 0", () => {
    const first = fadesAt(new Map([["caption:a", 0]]), 0.5);
    expect(first.get("caption:a")).toBeCloseTo(0.5, 6);
    const second = fadesAt(first, 0);
    expect(second.get("caption:a")).toBeCloseTo(0.5, 6);
    expect(fadesAt(first, 0.5).get("caption:a")).toBeCloseTo(0.75, 6);
    expect(fadesAt(first, 1).get("caption:a")).toBeCloseTo(1, 6);
  });
  test("nothing fading stays nothing", () => {
    expect(fadesAt(new Map(), 0.3).size).toBe(0);
  });
});
