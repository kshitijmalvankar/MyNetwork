// Splits a network into groups: people who share an industry, employer,
// events, topics or ties more than chance would explain. Each group is named
// in plain words after what its people have in common. Pure and client-safe.
import { communities, type WeightedEdge } from "@/lib/community";
import { employerResolver } from "@/lib/connections";
import type { GraphData } from "@/lib/graph";
import { sectorOf } from "@/lib/industries";

export type Counted = { id: string; label: string; count: number };
export type Group = {
  /** Readable and unique, for links: "fintech-in-london". */
  id: string;
  name: string;
  /** Most recently in touch first. */
  people: string[];
  industries: Counted[];
  companies: Counted[];
  events: Counted[];
  topics: Counted[];
  /** Cities. */
  places: Counted[];
  /** Founders, C-level, VPs and directors. */
  leaders: number;
  /** People the user was in touch with in the last three months. */
  inTouch: number;
};

/** How strongly each thing in common pulls people together. A shared city is only a nudge. */
const PULL = { company: 1, event: 1, industry: 1, tie: 0.8, topic: 0.6, pastCompany: 0.5, city: 0.3, sector: 0.2 };
/** Tuned on the generated 500-person network, whose groups are known (see groups.test.ts). */
const RESOLUTION = 1.2;
/** Fewer than this is a couple of people, not a group. */
export const MIN_GROUP = 3;
const LEADERS = new Set(["C-level/Founder", "VP", "Director"]);
export const IN_TOUCH_DAYS = 90;

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code: string) => {
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
};

function tally(items: Iterable<{ id: string; label: string }>): Counted[] {
  const counts = new Map<string, Counted>();
  for (const { id, label } of items) {
    const row = counts.get(id);
    if (row) row.count++;
    else counts.set(id, { id, label, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
const labelled = (values: (string | null)[]) => values.flatMap((v) => (v ? [{ id: v, label: v }] : []));

/** "Robotics", "Fintech and Banking", "Finance", "Met at HealthTech Expo"…: what most of a group has in common. */
function subject(size: number, industries: Counted[], events: Counted[]): string {
  const share = (c: Counted | undefined) => (c ? c.count / size : 0);
  const [top, second] = industries;
  if (share(top) >= 0.6) return top.label;
  if (share(second) >= 0.25 && share(top) + share(second) >= 0.7) return `${top.label} and ${second.label}`;
  const sector = tally(industries.flatMap((i) => Array.from({ length: i.count }, () => sectorOf(i.label))).flatMap((s) => labelled([s])))[0];
  if (share(sector) >= 0.7) return sector.label;
  if (share(events[0]) >= 0.6) return `Met at ${events[0].label}`;
  return top ? `${top.label} and others` : "Mixed group";
}

/** `today` is YYYY-MM-DD, for who's been in touch recently. Strongest group first. */
export function findGroups(data: GraphData, today: string): { groups: Group[]; groupOf: Map<string, Group> } {
  const nodes = new Set(data.people.map((p) => p.id));
  const edges: WeightedEdge[] = [];
  const pull = (person: string, thing: string, weight: number) => {
    nodes.add(thing);
    edges.push([person, thing, weight]);
  };
  const resolve = employerResolver(data.companies);
  for (const p of data.people) {
    if (p.companyId) pull(p.id, `company:${p.companyId}`, PULL.company);
    for (const name of new Set(p.pastCompanies)) {
      const employer = resolve(name);
      if (employer && employer.id !== p.companyId) pull(p.id, `company:${employer.id}`, PULL.pastCompany);
    }
    if (p.industry) pull(p.id, `industry:${p.industry}`, PULL.industry);
    const sector = sectorOf(p.industry);
    if (sector) pull(p.id, `sector:${sector}`, PULL.sector);
    for (const t of p.topics) pull(p.id, `topic:${t}`, PULL.topic);
    if (p.city) pull(p.id, `city:${p.city}|${p.country ?? ""}`, PULL.city);
  }
  for (const [person, event] of data.metAt) pull(person, `event:${event}`, PULL.event);
  for (const l of data.links) edges.push([l.contactId, l.otherId, PULL.tie]);

  const found = communities([...nodes], edges, RESOLUTION);
  const members = new Map<number, GraphData["people"]>();
  for (const p of data.people) {
    const c = found.get(p.id)!;
    members.set(c, [...(members.get(c) ?? []), p]);
  }

  const companyNames = new Map(data.companies.map((c) => [c.id, c.name]));
  const eventNames = new Map(data.events.map((e) => [e.id, e.name]));
  const eventsOf = new Map<string, string[]>();
  for (const [person, event] of data.metAt) eventsOf.set(person, [...(eventsOf.get(person) ?? []), event]);
  const recent = Date.parse(`${today}T00:00:00Z`) - IN_TOUCH_DAYS * 86_400_000;

  const drafts = [...members.values()]
    .filter((people) => people.length >= MIN_GROUP)
    .map((people) => {
      const industries = tally(labelled(people.map((p) => p.industry)));
      const events = tally(people.flatMap((p) => (eventsOf.get(p.id) ?? []).flatMap((e) => (eventNames.has(e) ? [{ id: e, label: eventNames.get(e)! }] : []))));
      const places = tally(labelled(people.map((p) => p.city)));
      const countries = tally(labelled(people.map((p) => p.country)));
      const topics = tally(people.flatMap((p) => labelled(p.topics)));
      const what = subject(people.length, industries, events);
      const where =
        what.startsWith("Met at") ? null : places[0]?.count / people.length >= 0.55 ? places[0].label : countries[0]?.count / people.length >= 0.6 ? countryName(countries[0].id) : null;
      return {
        name: where ? `${what} in ${where}` : what,
        // Tried in turn if two groups end up with the same name.
        extras: [topics[0]?.label, events[0]?.label, places[0]?.label].filter((x): x is string => Boolean(x)),
        people: [...people].sort((a, b) => b.lastContact.localeCompare(a.lastContact) || a.name.localeCompare(b.name)).map((p) => p.id),
        industries,
        companies: tally(people.flatMap((p) => (p.companyId && companyNames.has(p.companyId) ? [{ id: p.companyId, label: companyNames.get(p.companyId)! }] : []))),
        events,
        topics,
        places,
        leaders: people.filter((p) => p.seniority && LEADERS.has(p.seniority)).length,
        inTouch: people.filter((p) => Date.parse(p.lastContact) >= recent).length,
      };
    })
    // Someone she's been in touch with lately counts twice towards how strong a group is.
    .sort((a, b) => b.people.length + b.inTouch - (a.people.length + a.inTouch) || a.name.localeCompare(b.name));

  const names = new Map<string, number>();
  for (const d of drafts) names.set(d.name, (names.get(d.name) ?? 0) + 1);
  const used = new Set<string>();
  const groups = drafts.map(({ extras, ...d }): Group => {
    let name = d.name;
    if (names.get(d.name)! > 1) name = extras.map((x) => `${d.name}: ${x}`).find((n) => !used.has(n)) ?? d.name;
    for (let n = 2; used.has(name); n++) name = `${d.name} (${n})`;
    used.add(name);
    return { ...d, name, id: name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "group" };
  });
  return { groups, groupOf: new Map(groups.flatMap((g) => g.people.map((p) => [p, g] as const))) };
}
