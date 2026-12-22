import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { graphDataOf } from "@/scripts/seed/graph-data";
import { largeNetwork } from "@/scripts/seed/large-network";
import type { Fixture } from "@/scripts/seed/network";
import { findConnectors } from "./connectors";
import { findGroups } from "./groups";

const TODAY = "2026-10-21";
const small = JSON.parse(readFileSync("fixtures/network.json", "utf8")) as Fixture;
const { fixture, truth } = largeNetwork();

// The generated network knows who belongs to which world, and who links them.
for (const [when, topics] of [["before any topics are confirmed", undefined], ["with topics confirmed", truth.topicsOf]] as const) {
  describe(`the large network, ${when}`, () => {
    const data = graphDataOf(fixture, { topics });
    const connectors = findConnectors(data, findGroups(data, TODAY).groupOf);

    it("finds all the connectors, and few others", () => {
      const found = new Set(connectors.map((c) => c.id));
      for (const name of truth.connectors) expect(found.has(name), name).toBe(true);
      expect(truth.connectors.size / found.size).toBeGreaterThan(0.7);
      // Those who link the most groups are all real connectors.
      for (const c of connectors.slice(0, 25)) expect(truth.connectors.has(c.id), c.id).toBe(true);
      for (const c of connectors) {
        expect(c.groups.length).toBeGreaterThan(1);
        expect(c.reasons.length).toBeGreaterThan(0);
      }
    });
  });
}

describe("reasons", () => {
  const data = graphDataOf(small);
  const connectorsOf = (d: typeof data) => findConnectors(d, findGroups(d, TODAY).groupOf);

  it("say how each connector links their groups", () => {
    expect(connectorsOf(data).find((c) => c.id === "Hannah Schmidt")?.reasons).toEqual(["met at HealthTech Expo Berlin"]);
  });

  it("credit whoever made an introduction, not the person introduced", () => {
    const connectors = connectorsOf({ ...data, links: [{ id: "l", contactId: "Ravi Iyer", otherId: "Priya Shah", kind: "introduced_by", source: "user" }] });
    expect(connectors.find((c) => c.id === "Priya Shah")?.reasons).toEqual(["introduced you to Ravi Iyer"]);
    expect(connectors.find((c) => c.id === "Ravi Iyer")).toBeUndefined();
  });
});
