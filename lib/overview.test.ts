import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { graphDataOf } from "@/scripts/seed/graph-data";
import type { Group } from "./groups";
import { bigPicture, plainText, writeOverview } from "./overview";

describe("bigPicture", () => {
  it("only writes what the groups show", () => {
    const data = graphDataOf(JSON.parse(readFileSync("fixtures/network.json", "utf8")));
    const { groups, overview } = bigPicture(data, "2026-10-21");
    const grouped = groups.reduce((n, g) => n + g.people.length, 0);
    const text = plainText(overview);
    expect(text).toContain(`Your 32 people fall into ${groups.length} groups. The strongest is ${groups[0].name}:`);
    expect(text).toContain(`${32 - grouped} people aren't in a group yet.`);
  });
});

describe("writeOverview", () => {
  const group = (name: string, count: number, extra: Partial<Group> = {}): Group => ({
    id: name.toLowerCase(),
    name,
    people: Array.from({ length: count }, (_, i) => `${name}${i}`),
    industries: [],
    companies: [],
    events: [],
    topics: [],
    places: [],
    leaders: 0,
    inTouch: 0,
    ...extra,
  });
  const nameOf = (id: string) => id;

  it("explains itself when there are no groups yet", () => {
    expect(plainText(writeOverview({ total: 1, groups: [], connectors: [], nameOf }))).toMatch(/^You know 1 person so far\./);
  });

  it("reads properly with one group, one leader and one company", () => {
    const text = plainText(writeOverview({ total: 4, groups: [group("Robotics", 4, { leaders: 1, inTouch: 4, companies: [{ id: "a", label: "Acme", count: 4 }] })], connectors: [], nameOf }));
    expect(text).toBe("Your 4 people fall into 1 group. It's Robotics: 4 people at Acme, 1 of them a founder or senior leader. You've been in touch with all of them in the last three months.");
  });

  it("names the best connectors and makes every name tappable", () => {
    const [a, b, c, d] = [group("A", 5), group("B", 4), group("C", 3), group("D", 3)];
    const overview = writeOverview({
      total: 15,
      groups: [a, b, c, d],
      connectors: [
        { id: "Kim", score: 3, groups: [a, b, c, d], reasons: ["x"] },
        { id: "Lee", score: 2, groups: [b, c, d], reasons: ["x"] },
      ],
      nameOf,
    });
    expect(plainText(overview)).toBe(
      "Your 15 people fall into 4 groups. The strongest is A: 5 people. Next come B, then C. Together, these three are 80% of everyone you know.\nKim is your best connector, linking A with B, C and D. Lee links 3 groups.",
    );
    expect(overview[1].filter((p) => typeof p !== "string")).toHaveLength(6);
  });
});
