// Finds connectors: people who link their own group to others, through events
// they went to, people they know or introduced, past employers and topics.
// Each comes with the evidence. Pure and client-safe.
import { employerResolver } from "@/lib/connections";
import type { GraphData } from "@/lib/graph";
import type { Group } from "@/lib/groups";

export type Connector = {
  id: string;
  score: number;
  /** The groups they link, their own first. */
  groups: Group[];
  /** What links them, strongest first: "met at Money20 London", "introduced you to 2 people". */
  reasons: string[];
};

/** How much each kind of evidence says someone belongs to another group too. */
const EVIDENCE = { event: 1, introduced: 1, knows: 0.7, pastCompany: 0.7, topic: 0.6 };
/** One solid link into another group, or two lighter ones. */
const MIN_REACH = 1;
/** An event, company or topic stands for a group when at least this share of its people are in it. */
const MOSTLY = 0.6;

const list = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** Everyone who links two or more groups, best first. */
export function findConnectors(data: GraphData, groupOf: Map<string, Group>): Connector[] {
  // Which group an event, company or topic stands for, if any.
  const standsFor = (people: string[]) => {
    const counts = new Map<Group, number>();
    for (const id of people) {
      const g = groupOf.get(id);
      if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    const [top] = [...counts].sort((a, b) => b[1] - a[1]);
    return top && people.length >= 3 && top[1] / people.length >= MOSTLY ? top[0] : null;
  };
  const collect = (pairs: Iterable<[thing: string, person: string]>) => {
    const people = new Map<string, string[]>();
    for (const [thing, person] of pairs) people.set(thing, [...(people.get(thing) ?? []), person]);
    return new Map([...people].flatMap(([thing, ids]) => {
      const g = standsFor(ids);
      return g ? [[thing, g] as const] : [];
    }));
  };
  const eventGroup = collect(data.metAt.map(([p, e]) => [e, p]));
  const companyGroup = collect(data.people.flatMap((p): [string, string][] => (p.companyId ? [[p.companyId, p.id]] : [])));
  const topicGroup = collect(data.people.flatMap((p) => p.topics.map((t): [string, string] => [t, p.id])));
  const eventNames = new Map(data.events.map((e) => [e.id, e.name]));
  const names = new Map(data.people.map((p) => [p.id, p.name]));

  type Found = { reach: Map<Group, number>; events: string[]; introduced: string[]; knows: string[]; past: string[]; topics: string[] };
  const found = new Map<string, Found>();
  const note = (person: string, group: Group | null | undefined, kind: Exclude<keyof Found, "reach">, weight: number, label: string) => {
    if (!group || group === groupOf.get(person)) return;
    const f: Found = found.get(person) ?? { reach: new Map(), events: [], introduced: [], knows: [], past: [], topics: [] };
    f.reach.set(group, (f.reach.get(group) ?? 0) + weight);
    if (!f[kind].includes(label)) f[kind].push(label);
    found.set(person, f);
  };

  for (const [p, e] of data.metAt) note(p, eventGroup.get(e), "events", EVIDENCE.event, eventNames.get(e) ?? "an event");
  for (const l of data.links) {
    if (l.kind === "introduced_by") {
      // The credit goes to whoever made the introduction, not to the person introduced.
      note(l.otherId, groupOf.get(l.contactId), "introduced", EVIDENCE.introduced, names.get(l.contactId) ?? "");
    } else {
      note(l.contactId, groupOf.get(l.otherId), "knows", EVIDENCE.knows, names.get(l.otherId) ?? "");
      note(l.otherId, groupOf.get(l.contactId), "knows", EVIDENCE.knows, names.get(l.contactId) ?? "");
    }
  }
  const resolve = employerResolver(data.companies);
  for (const p of data.people) {
    for (const name of new Set(p.pastCompanies)) {
      const employer = resolve(name);
      if (employer && employer.id !== p.companyId) note(p.id, companyGroup.get(employer.id), "past", EVIDENCE.pastCompany, employer.name);
    }
    for (const t of p.topics) note(p.id, topicGroup.get(t), "topics", EVIDENCE.topic, t);
  }

  return [...found]
    .flatMap(([id, f]): Connector[] => {
      const reached = [...f.reach].filter(([, w]) => w >= MIN_REACH).sort((a, b) => b[1] - a[1]);
      const home = groupOf.get(id);
      const groups = [...(home ? [home] : []), ...reached.map(([g]) => g)];
      if (!reached.length || groups.length < 2) return [];
      const reasons = [
        f.introduced.length > 0 && (f.introduced.length === 1 ? `introduced you to ${f.introduced[0]}` : `introduced you to ${f.introduced.length} people`),
        f.events.length > 0 && `met at ${f.events.length > 2 ? `${f.events.slice(0, 2).join(", ")} and ${f.events.length - 2} more` : list(f.events)}`,
        f.knows.length > 0 && `knows ${f.knows.length > 2 ? `${f.knows.length} people there` : list(f.knows)}`,
        f.past.length > 0 && `used to work at ${list(f.past.slice(0, 2))}`,
        f.topics.length > 0 && `works on ${list(f.topics.slice(0, 2))}`,
      ].filter((r): r is string => Boolean(r));
      // How many groups they link matters most; the depth of each link breaks ties.
      return [{ id, score: reached.length + Math.min(0.99, reached.reduce((s, [, w]) => s + w, 0) / 20), groups, reasons }];
    })
    .sort((a, b) => b.score - a.score || (names.get(a.id) ?? "").localeCompare(names.get(b.id) ?? ""));
}
