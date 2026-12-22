// The written overview at the top of the graph page. It's composed from the
// groups and connectors rather than by AI, so it's always up to date, costs
// nothing and only says what the data shows. Names come back as parts, so the
// page can make them tappable. Pure and client-safe.
import { findConnectors, type Connector } from "@/lib/connectors";
import type { GraphData } from "@/lib/graph";
import { findGroups, type Group } from "@/lib/groups";

export type OverviewPart = string | { group: string; text: string } | { person: string; text: string };
/** Each paragraph is a run of plain text and tappable names. */
export type Overview = OverviewPart[][];

const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;
const people = (count: number) => n(count, "person", "people");
const link = (g: Group): OverviewPart => ({ group: g.id, text: g.name });

/** Joins parts as "a", "a and b" or "a, b and c". */
function joined(parts: OverviewPart[]): OverviewPart[] {
  return parts.flatMap((p, i) => (i === 0 ? [p] : [i === parts.length - 1 ? " and " : ", ", p]));
}

export function writeOverview({ total, groups, connectors, nameOf }: { total: number; groups: Group[]; connectors: Connector[]; nameOf: (id: string) => string }): Overview {
  if (groups.length === 0) {
    return [[`You know ${people(total)} so far. Groups appear here once a few people share an industry, an employer or an event.`]];
  }
  const [top, ...rest] = groups;
  const first: OverviewPart[] = [
    `Your ${people(total)} ${total === 1 ? "falls" : "fall"} into ${n(groups.length, "group")}. ${groups.length === 1 ? "It's" : "The strongest is"} `,
    link(top),
    `: ${people(top.people.length)}`,
    top.companies.length > 1 ? ` at ${n(top.companies.length, "company", "companies")}` : top.companies.length === 1 ? ` at ${top.companies[0].label}` : "",
    top.leaders > 0 ? `, ${top.leaders} of them ${top.leaders === 1 ? "a founder or senior leader" : "founders or senior leaders"}` : "",
    top.inTouch > 0 ? `. You've been in touch with ${top.inTouch === top.people.length ? "all of them" : top.inTouch.toLocaleString("en")} in the last three months.` : ".",
  ];
  const overview: Overview = [first];

  const next = rest.slice(0, 2);
  if (next.length) {
    const share = Math.round(([top, ...next].reduce((s, g) => s + g.people.length, 0) / total) * 100);
    // "Then" rather than "and", since names can hold an "and" of their own.
    overview[0] = [...first, next.length === 1 ? " Next comes " : " Next come ", ...next.flatMap((g, i) => (i ? [", then ", link(g)] : [link(g)])), "."];
    // Only worth saying when there are other groups to compare with.
    if (rest.length > 2) overview[0].push(` Together, these three are ${share}% of everyone you know.`);
  }

  const [best, ...others] = connectors;
  if (best) {
    const [home, ...reached] = best.groups;
    const shown = reached.slice(0, reached.length > 3 ? 2 : 3);
    const more = reached.length - shown.length;
    const paragraph: OverviewPart[] = [
      { person: best.id, text: nameOf(best.id) },
      others.some((c) => c.groups.length === best.groups.length) ? " is one of your best connectors, linking " : " is your best connector, linking ",
      link(home),
      " with ",
      ...(more > 0 ? [...shown.flatMap((g, i) => (i ? [", ", link(g)] : [link(g)])), ` and ${more} more`] : joined(shown.map(link))),
      ".",
    ];
    const runnersUp = others.slice(0, 2).filter((c) => c.groups.length > 2 || others.length <= 2);
    if (runnersUp.length) {
      const [a, b] = runnersUp;
      paragraph.push(" ", ...joined(runnersUp.map((c) => ({ person: c.id, text: nameOf(c.id) }))));
      paragraph.push(!b ? ` links ${a.groups.length} groups.` : a.groups.length === b.groups.length ? ` link ${a.groups.length} groups each.` : ` link ${a.groups.length} and ${b.groups.length} groups.`);
    }
    overview.push(paragraph);
  }

  const outside = total - groups.reduce((s, g) => s + g.people.length, 0);
  if (outside > 0) {
    overview.push([`${people(outside)} ${outside === 1 ? "isn't" : "aren't"} in a group yet. Adding an industry or topics to their profile helps place them.`]);
  }
  return overview;
}

/** `loose`: people who aren't in a group. */
export type BigPicture = { groups: Group[]; loose: string[]; connectors: Connector[]; overview: Overview };

/** Everything the graph page opens on. `today` is YYYY-MM-DD in the user's time zone. */
export function bigPicture(data: GraphData, today: string): BigPicture {
  const { groups, groupOf } = findGroups(data, today);
  const connectors = findConnectors(data, groupOf);
  const names = new Map(data.people.map((p) => [p.id, p.name]));
  const loose = data.people.filter((p) => !groupOf.has(p.id)).map((p) => p.id);
  return { groups, loose, connectors, overview: writeOverview({ total: data.people.length, groups, connectors, nameOf: (id) => names.get(id) ?? "" }) };
}

export const plainText = (overview: Overview) => overview.map((parts) => parts.map((p) => (typeof p === "string" ? p : p.text)).join("")).join("\n");
