import { describe, expect, it } from "vitest";
import type { GraphData } from "@/lib/graph";
import { formerColleagues } from "./connections";
import { buildGraph, linksBetween, matchingPeople, neighbours, similarTo, subgraph } from "./graph-model";

const person = (id: string, extra: Partial<GraphData["people"][number]> = {}) => ({
  id,
  name: `Person ${id}`,
  title: null,
  companyId: null,
  roleFamily: null,
  seniority: null,
  industry: null,
  city: null,
  country: null,
  lastContact: "2026-10-01T00:00:00Z",
  pastCompanies: [],
  topics: [],
  ...extra,
});

const data: GraphData = {
  people: [
    person("a", { companyId: "acme", roleFamily: "Engineering", industry: "Robotics", title: "Engineer" }),
    person("b", { companyId: "acme", roleFamily: "Sales" }),
    person("c", { companyId: "globex", roleFamily: "Engineering", industry: "Robotics", city: "Berlin" }),
    person("d", { roleFamily: "Engineering", city: "Berlin", pastCompanies: ["Acme Inc.", "Initech"] }),
  ],
  companies: [
    { id: "acme", name: "Acme", industry: "Robotics" },
    { id: "globex", name: "Globex", industry: null },
    { id: "empty", name: "Nobody here", industry: null },
  ],
  events: [{ id: "expo", name: "Expo", date: "2026-09-01", location: null }],
  metAt: [
    ["a", "expo"],
    ["c", "expo"],
  ],
  links: [{ id: "l1", contactId: "b", otherId: "d", kind: "knows", source: "user" }],
  truncated: false,
};

const none = { companies: false, events: false, places: false, topics: false, ties: false, similar: false };

describe("buildGraph", () => {
  it("links people to their companies and events, skipping empty hubs", () => {
    const g = buildGraph(data, { ...none, companies: true, events: true });
    expect(g.nodes.map((n) => n.id).sort()).toEqual(["a", "acme", "b", "c", "d", "expo", "globex", "past:initech"]);
    expect(g.nodes.find((n) => n.id === "acme")?.size).toBe(3);
    expect(g.links.filter((l) => l.kind === "works")).toHaveLength(3);
    expect(g.links.filter((l) => l.kind === "met")).toHaveLength(2);
  });

  it("draws each person's closest similar links once", () => {
    const g = buildGraph(data, { ...none, similar: true });
    const similar = g.links.filter((l) => l.kind === "similar").map((l) => `${l.source}-${l.target}`);
    // c and a are both in Robotics, and d used to work at Acme, a robotics company. b's
    // industry is unknown, and colleagues at the same company are linked already.
    expect(similar).toEqual(["a-c", "a-d", "c-d"]);
    expect(g.nodes.every((n) => n.kind === "person")).toBe(true);
  });
});

describe("new kinds of connection", () => {
  it("links past jobs to the same company node as current ones, under any spelling", () => {
    const worked = buildGraph(data, { ...none, companies: true }).links.filter((l) => l.kind === "worked");
    expect(worked.map((l) => `${l.source}-${l.target}`).sort()).toEqual(["d-acme", "d-past:initech"]);
  });

  it("adds a place only where it brings two or more people together", () => {
    const g = buildGraph(data, { ...none, places: true });
    expect(g.nodes.filter((n) => n.kind === "place").map((n) => [n.id, n.label, n.size])).toEqual([["place:Berlin|", "Berlin", 2]]);
    expect(g.links.filter((l) => l.kind === "lives")).toHaveLength(2);
  });

  it("adds a topic only where two or more people share it", () => {
    const withTopics: GraphData = {
      ...data,
      people: data.people.map((p) => ({ ...p, topics: p.id === "a" || p.id === "c" ? ["warehouse automation"] : p.id === "b" ? ["open banking"] : [] })),
    };
    const g = buildGraph(withTopics, { ...none, topics: true });
    expect(g.nodes.filter((n) => n.kind === "topic").map((n) => [n.id, n.size])).toEqual([["topic:warehouse automation", 2]]);
    expect(g.links.filter((l) => l.kind === "about").map((l) => l.source).sort()).toEqual(["a", "c"]);
  });

  it("draws who knows whom only when switched on", () => {
    expect(buildGraph(data, { ...none, ties: true }).links).toEqual([{ source: "b", target: "d", kind: "knows" }]);
    expect(buildGraph(data, none).links).toEqual([]);
  });
});

describe("filters and neighbours", () => {
  const name = (id: string) => data.companies.find((c) => c.id === id)?.name;

  it("returns null when nothing is filtered, so nothing is dimmed", () => {
    expect(matchingPeople(data.people, {}, name)).toBeNull();
    expect(matchingPeople(data.people, { query: "  " }, name)).toBeNull();
  });

  it("combines filters and searches names, titles, companies and cities", () => {
    expect([...matchingPeople(data.people, { roleFamily: "Engineering", industry: "Robotics" }, name)!].sort()).toEqual(["a", "c"]);
    expect([...matchingPeople(data.people, { query: "globex" }, name)!]).toEqual(["c"]);
    expect([...matchingPeople(data.people, { query: "berlin" }, name)!].sort()).toEqual(["c", "d"]);
  });

  it("finds direct neighbours in both directions", () => {
    const n = neighbours(buildGraph(data, { ...none, companies: true }).links);
    expect([...n.get("acme")!].sort()).toEqual(["a", "b", "d"]);
    expect([...n.get("a")!]).toEqual(["acme"]);
  });

  it("explains what similar people have in common", () => {
    const matches = similarTo(data, "a");
    expect(matches.map((m) => m.person.id)).toEqual(["c", "d"]);
    expect(matches[0].reasons).toEqual(["Both in Robotics"]);
  });

  it("leaves out people shown elsewhere", () => {
    expect(similarTo(data, "a", { exclude: ["c"] }).map((m) => m.person.id)).toEqual(["d"]);
  });
});

describe("subgraph", () => {
  const full = buildGraph(data, { companies: true, events: true, places: true, topics: true, ties: true, similar: true });

  it("keeps some people, what they link to, and the links between them", () => {
    const g = subgraph(full, new Set(["a", "b"]));
    expect(g.nodes.map((n) => n.id).sort()).toEqual(["a", "acme", "b", "expo"]);
    expect(g.nodes.find((n) => n.id === "acme")?.size).toBe(2);
    // b knows d, who isn't included.
    expect(g.links.some((l) => l.kind === "knows")).toBe(false);
    const ids = new Set(g.nodes.map((n) => n.id));
    expect(g.links.every((l) => ids.has(l.source) && ids.has(l.target))).toBe(true);
  });

  it("only keeps a place two of them share", () => {
    const places = (people: string[]) => subgraph(full, new Set(people)).nodes.filter((n) => n.kind === "place");
    expect(places(["c", "d"])).toEqual([expect.objectContaining({ label: "Berlin", size: 2 })]);
    expect(places(["a", "c"])).toEqual([]);
  });
});

describe("linksBetween", () => {
  it("links someone to who they know, worked with and are like, each person once", () => {
    const links = linksBetween(data, formerColleagues(data.people, data.companies), "d");
    const others = links.map((l) => `${l.kind}:${l.source === "d" ? l.target : l.source}`);
    expect(others).toContain("knows:b");
    expect(others).toContain("worked:a");
    expect(others).toContain("similar:c");
    expect(others.filter((o) => o.startsWith("similar"))).not.toContain("similar:b");
  });
});
