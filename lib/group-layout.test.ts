import { describe, expect, it } from "vitest";
import { graphDataOf } from "@/scripts/seed/graph-data";
import { largeNetwork } from "@/scripts/seed/large-network";
import { bridgesOf, DESKTOP_VIEW, layoutGroups, LOOSE, PHONE_VIEW, spotsIn } from "./group-layout";
import { bigPicture } from "./overview";

const data = graphDataOf(largeNetwork().fixture);
const { groups, connectors } = bigPicture(data, "2026-10-21");

describe("layoutGroups", () => {
  for (const [device, view] of [["a desktop", DESKTOP_VIEW], ["a phone", PHONE_VIEW]] as const) {
    const bubbles = layoutGroups(groups, ["someone"], view, bridgesOf(connectors));
    const spots = spotsIn(bubbles, groups, ["someone"]);
    const across = Math.max(...bubbles.map((b) => b.x + b.half)) - Math.min(...bubbles.map((b) => b.x - b.half));
    const down = Math.max(...bubbles.map((b) => b.y + b.r)) - Math.min(...bubbles.map((b) => b.y - b.r));
    const scale = Math.min((view.width - 40) / across, (view.height - 108) / down);

    it(`keeps bubbles apart and everyone inside their own on ${device}`, () => {
      expect(bubbles).toHaveLength(groups.length + 1);
      for (const a of bubbles) for (const b of bubbles) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
      const at = new Map(bubbles.map((b) => [b.id, b]));
      for (const g of [...groups, { id: LOOSE, people: ["someone"] }]) {
        const b = at.get(g.id)!;
        for (const id of g.people) expect(Math.hypot(spots.get(id)!.x - b.x, spots.get(id)!.y - b.y)).toBeLessThan(b.r);
      }
    });

    it(`leaves room for every name at the size it's shown on ${device}`, () => {
      const names = bubbles.map((b) => ({ x0: b.x * scale - 40, x1: b.x * scale + 40, y1: (b.y - b.r) * scale, y0: (b.y - b.r) * scale - 31 }));
      names.forEach((a, i) => names.slice(i + 1).forEach((b) => expect(a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0).toBe(false)));
      // Small enough to fit, but not so small that a bubble is hard to tap.
      expect(Math.min(...bubbles.map((b) => 2 * b.r * scale))).toBeGreaterThan(20);
    });
  }

  it("puts the group that links the most others in the middle", () => {
    const bubbles = layoutGroups(groups, [], DESKTOP_VIEW, bridgesOf(connectors));
    const middle = bubbles.reduce((a, b) => (Math.hypot(a.x / 1.9, a.y) < Math.hypot(b.x / 1.9, b.y) ? a : b));
    expect(groups.find((g) => g.id === middle.id)?.name).toBe("Investment in Singapore");
  });

  it("names each bubble with its place and size", () => {
    const bubbles = layoutGroups(groups, ["someone"], DESKTOP_VIEW);
    expect(bubbles.find((b) => b.id === "robotics-in-india")?.label).toEqual(["Robotics", "in India · 74"]);
    expect(bubbles.find((b) => b.id === LOOSE)?.label).toEqual(["Not in a group yet", "1 person"]);
  });

  it("is the same every time, and copes with nothing to place", () => {
    expect(layoutGroups(groups, [], PHONE_VIEW)).toEqual(layoutGroups(groups, [], PHONE_VIEW));
    expect(layoutGroups([], [], PHONE_VIEW)).toEqual([]);
  });
});

describe("bridgesOf", () => {
  it("counts each pair of groups once, whichever side the connector is from", () => {
    const [a, b, c] = groups;
    const link = (id: string, ...linked: typeof groups) => ({ id, score: 1, groups: linked, reasons: [] });
    expect(bridgesOf([link("x", a, b), link("y", b, a), link("z", a, c)])).toEqual([
      expect.objectContaining({ count: 1 }),
      { a: [a.id, b.id].sort()[0], b: [a.id, b.id].sort()[1], count: 2 },
    ]);
  });

  it("covers every connector", () => {
    const total = bridgesOf(connectors).reduce((n, p) => n + p.count, 0);
    expect(total).toBe(connectors.reduce((n, c) => n + c.groups.length - 1, 0));
  });
});
