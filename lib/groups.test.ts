import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { graphDataOf } from "@/scripts/seed/graph-data";
import { largeNetwork } from "@/scripts/seed/large-network";
import type { Fixture } from "@/scripts/seed/network";
import { findGroups, type Group } from "./groups";

const TODAY = "2026-10-21";
const small = JSON.parse(readFileSync("fixtures/network.json", "utf8")) as Fixture;
const { fixture, truth } = largeNetwork();

// The generated network knows who belongs to which world, and who links them.
for (const [when, topics] of [["before any topics are confirmed", undefined], ["with topics confirmed", truth.topicsOf]] as const) {
  describe(`the large network, ${when}`, () => {
    const data = graphDataOf(fixture, { topics });
    const { groups, groupOf } = findGroups(data, TODAY);

    it("finds every world as a group", () => {
      let pure = 0;
      const mainWorld = new Map<Group, string>();
      for (const g of groups) {
        const counts = new Map<string, number>();
        for (const id of g.people) counts.set(truth.worldOf.get(id)!, (counts.get(truth.worldOf.get(id)!) ?? 0) + 1);
        const [world, count] = [...counts].sort((a, b) => b[1] - a[1])[0];
        mainWorld.set(g, world);
        pure += count;
      }
      expect(pure / data.people.length).toBeGreaterThan(0.95);
      const worlds = new Set(truth.worldOf.values());
      expect(new Set(mainWorld.values())).toEqual(worlds);
      // Investors and advisers may split by line of work; nothing else should.
      expect([...mainWorld.values()].filter((w) => w !== "bridge").length).toBeLessThanOrEqual(worlds.size);
      expect(groupOf.size).toBe(data.people.length);
    });

    it("gives each group its own plain name and link", () => {
      expect(new Set(groups.map((g) => g.name)).size).toBe(groups.length);
      expect(new Set(groups.map((g) => g.id)).size).toBe(groups.length);
      expect(groups.map((g) => g.name)).toEqual(expect.arrayContaining(["Software in Bengaluru", "Robotics in India", "Healthcare in Berlin"]));
      for (const g of groups) expect(g.id).toMatch(/^[a-z0-9-]+$/);
    });
  });
}

describe("the small network", () => {
  const data = graphDataOf(small);
  const { groups, groupOf } = findGroups(data, TODAY);

  it("is the same every time", () => {
    expect(findGroups(graphDataOf(small), TODAY).groups).toEqual(groups);
  });

  it("puts most people in a group, and leaves pairs out", () => {
    expect(groups.map((g) => g.name)).toContain("Robotics in Mumbai");
    expect(groups.map((g) => g.name)).toContain("Healthcare in Berlin");
    for (const g of groups) expect(g.people.length).toBeGreaterThanOrEqual(3);
    expect(groupOf.size).toBeLessThan(data.people.length);
  });

  it("finds nothing in an empty network", () => {
    expect(findGroups({ ...data, people: [], metAt: [], links: [] }, TODAY).groups).toEqual([]);
  });
});
