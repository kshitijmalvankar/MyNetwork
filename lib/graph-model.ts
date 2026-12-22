// Turns the network into graph nodes and links. Pure and client-safe, so the
// view can rebuild instantly when toggles or filters change.
import { employerResolver, type WorkedTogether } from "@/lib/connections";
import type { GraphData } from "@/lib/graph";
import { sameWorld } from "@/lib/similarity";

export type Person = GraphData["people"][number];
export type NodeKind = "person" | "company" | "event" | "place" | "topic";
/** works/worked: a job now or in the past; met: at an event; lives: in a city; about: a topic; knows/introduced: stated by the user. */
export type LinkKind = "works" | "worked" | "met" | "lives" | "about" | "knows" | "introduced" | "similar";
/** Links to a company, event, place or topic, as opposed to between two people. */
export const HUB_LINKS = new Set<LinkKind>(["works", "worked", "met", "lives", "about"]);

/** `fx` and `fy` pin a node in place. */
export type GraphNode = { id: string; kind: NodeKind; label: string; size: number; x?: number; y?: number; fx?: number; fy?: number };
export type GraphLink = { source: string; target: string; kind: LinkKind; score?: number };

export type GraphOptions = { companies: boolean; events: boolean; places: boolean; topics: boolean; ties: boolean; similar: boolean };

export const placeId = (p: Pick<Person, "city" | "country">) => `place:${p.city}|${p.country ?? ""}`;
export type GraphFilters = { roleFamily?: string; seniority?: string; industry?: string; country?: string; query?: string };

/** Similar links drawn on the map: each person's closest few. */
export const SIMILAR_PER_PERSON = 2;

const worlds = new WeakMap<GraphData, ReturnType<typeof sameWorld>>();
/** Who's in the same world as whom, worked out once per load of the network. */
export function worldOf(data: GraphData) {
  let world = worlds.get(data);
  if (!world) worlds.set(data, (world = sameWorld(data.people, data.companies)));
  return world;
}

export function buildGraph(data: GraphData, options: GraphOptions): { nodes: GraphNode[]; links: GraphLink[] } {
  const nodes: GraphNode[] = data.people.map((p) => ({ id: p.id, kind: "person", label: p.name, size: 1 }));
  const links: GraphLink[] = [];

  if (options.companies) {
    // Past jobs link to the same company node as current ones, so former colleagues meet there.
    const resolve = employerResolver(data.companies);
    const counts = new Map<string, number>();
    const pastOnly = new Map<string, string>();
    for (const p of data.people) {
      if (p.companyId) {
        counts.set(p.companyId, (counts.get(p.companyId) ?? 0) + 1);
        links.push({ source: p.id, target: p.companyId, kind: "works" });
      }
      const seen = new Set<string>();
      for (const name of p.pastCompanies) {
        const employer = resolve(name);
        if (!employer || employer.id === p.companyId || seen.has(employer.id)) continue;
        seen.add(employer.id);
        counts.set(employer.id, (counts.get(employer.id) ?? 0) + 1);
        if (employer.id.startsWith("past:")) pastOnly.set(employer.id, employer.name);
        links.push({ source: p.id, target: employer.id, kind: "worked" });
      }
    }
    for (const c of data.companies) {
      const n = counts.get(c.id);
      if (n) nodes.push({ id: c.id, kind: "company", label: c.name, size: n });
    }
    for (const [id, name] of pastOnly) nodes.push({ id, kind: "company", label: name, size: counts.get(id) ?? 1 });
  }

  if (options.events) {
    const counts = new Map<string, number>();
    for (const [, e] of data.metAt) counts.set(e, (counts.get(e) ?? 0) + 1);
    for (const e of data.events) {
      const n = counts.get(e.id);
      if (n) nodes.push({ id: e.id, kind: "event", label: e.name, size: n });
    }
    for (const [p, e] of data.metAt) if (counts.has(e)) links.push({ source: p, target: e, kind: "met" });
  }

  if (options.places) {
    // A place only helps when it brings at least two people together.
    const counts = new Map<string, number>();
    for (const p of data.people) if (p.city) counts.set(placeId(p), (counts.get(placeId(p)) ?? 0) + 1);
    for (const [id, n] of counts) if (n >= 2) nodes.push({ id, kind: "place", label: id.slice(6).split("|")[0], size: n });
    for (const p of data.people) if (p.city && (counts.get(placeId(p)) ?? 0) >= 2) links.push({ source: p.id, target: placeId(p), kind: "lives" });
  }

  if (options.topics) {
    // Like places, a topic only shows when two or more people share it.
    const counts = new Map<string, number>();
    for (const p of data.people) for (const t of p.topics) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const [t, n] of counts) if (n >= 2) nodes.push({ id: `topic:${t}`, kind: "topic", label: t, size: n });
    for (const p of data.people) for (const t of p.topics) if ((counts.get(t) ?? 0) >= 2) links.push({ source: p.id, target: `topic:${t}`, kind: "about" });
  }

  if (options.ties) {
    for (const l of data.links) links.push({ source: l.contactId, target: l.otherId, kind: l.kind === "knows" ? "knows" : "introduced" });
  }

  if (options.similar) {
    const world = worldOf(data);
    const seen = new Set<string>();
    for (const p of data.people) {
      for (const m of world.matchesFor(p.id, { limit: SIMILAR_PER_PERSON })) {
        const key = p.id < m.id ? `${p.id}:${m.id}` : `${m.id}:${p.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({ source: p.id, target: m.id, kind: "similar", score: m.score });
      }
    }
  }

  return { nodes, links };
}

/** Hubs that say little unless two or more people share them. */
const NEEDS_TWO = new Set<NodeKind>(["place", "topic"]);

/** The part of a graph around some of its people: them, what they link to, and the links between. */
export function subgraph(graph: { nodes: GraphNode[]; links: GraphLink[] }, people: Set<string>): { nodes: GraphNode[]; links: GraphLink[] } {
  const inside = graph.links.filter((l) => people.has(l.source) && (HUB_LINKS.has(l.kind) || people.has(l.target)));
  const sizes = new Map<string, number>();
  for (const l of inside) if (HUB_LINKS.has(l.kind)) sizes.set(l.target, (sizes.get(l.target) ?? 0) + 1);
  const nodes = graph.nodes.flatMap((n) => {
    if (n.kind === "person") return people.has(n.id) ? [n] : [];
    const size = sizes.get(n.id) ?? 0;
    return size >= (NEEDS_TWO.has(n.kind) ? 2 : 1) ? [{ ...n, size }] : [];
  });
  const kept = new Set(nodes.map((n) => n.id));
  return { nodes, links: inside.filter((l) => kept.has(l.target)) };
}

/** Links from one person straight to others: who they know, worked with, and are most like. */
export function linksBetween(data: GraphData, worked: WorkedTogether[], id: string): GraphLink[] {
  const known = data.links.filter((l) => l.contactId === id || l.otherId === id).map((l): GraphLink => ({ source: l.contactId, target: l.otherId, kind: l.kind === "knows" ? "knows" : "introduced" }));
  const together = worked.filter((w) => w.a === id || w.b === id).map((w): GraphLink => ({ source: w.a, target: w.b, kind: "worked" }));
  const shown = [...known, ...together].flatMap((l) => [l.source, l.target]);
  const similar = similarTo(data, id, { exclude: shown.filter((x) => x !== id) }).map((s): GraphLink => ({ source: id, target: s.person.id, kind: "similar", score: s.score }));
  return [...known, ...together, ...similar];
}

const hasFilter = (f: GraphFilters) => Boolean(f.roleFamily || f.seniority || f.industry || f.country || f.query?.trim());

/** People matching every active filter, or null when no filter is set (nothing is dimmed). */
export function matchingPeople(people: Person[], f: GraphFilters, companyName: (id: string) => string | undefined): Set<string> | null {
  if (!hasFilter(f)) return null;
  const q = f.query?.trim().toLowerCase();
  return new Set(
    people
      .filter(
        (p) =>
          (!f.roleFamily || p.roleFamily === f.roleFamily) &&
          (!f.seniority || p.seniority === f.seniority) &&
          (!f.industry || p.industry === f.industry) &&
          (!f.country || p.country === f.country) &&
          (!q || [p.name, p.title, p.companyId ? companyName(p.companyId) : null, p.city].some((v) => v?.toLowerCase().includes(q))),
      )
      .map((p) => p.id),
  );
}

/** Each node's direct neighbours, for highlighting a selection. */
export function neighbours(links: GraphLink[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (a: string, b: string) => (map.get(a) ?? map.set(a, new Set()).get(a)!).add(b);
  for (const l of links) {
    const s = typeof l.source === "string" ? l.source : (l.source as { id: string }).id;
    const t = typeof l.target === "string" ? l.target : (l.target as { id: string }).id;
    add(s, t);
    add(t, s);
  }
  return map;
}

/** Closest matches for one person, best first, with what they have in common. People in `exclude` are already shown elsewhere. */
export function similarTo(data: GraphData, personId: string, { limit = 5, exclude }: { limit?: number; exclude?: Iterable<string> } = {}) {
  const byId = new Map(data.people.map((p) => [p.id, p]));
  return worldOf(data)
    .matchesFor(personId, { limit, exclude })
    .flatMap((m) => {
      const person = byId.get(m.id);
      return person ? [{ person, score: m.score, reasons: m.reasons }] : [];
    });
}
