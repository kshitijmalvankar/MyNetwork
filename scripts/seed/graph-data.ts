// Turns a fictional network into what the graph page loads, without a
// database, so groups, connectors and similar people can be checked in unit
// tests. Companies go through the same matching as saved cards.
import { findCompanyMatch } from "@/lib/companies";
import type { GraphData } from "@/lib/graph";
import { canonicalIndustry } from "@/lib/industries";
import type { Fixture } from "./network";

/** `topics` is what the user has confirmed so far, by person's name; leave it out for a network with none yet. */
export function graphDataOf(fixture: Fixture, { topics }: { topics?: Map<string, string[]> } = {}): GraphData {
  const companies: { id: string; name: string; domain: string | null; industry: string | null }[] = [];
  const events = new Set(fixture.events.map((e) => e.key));
  const names = new Set(fixture.contacts.map((c) => c.name));
  const metAt = new Map<string, [string, string]>();
  const links = new Map<string, GraphData["links"][number]>();

  const people = fixture.contacts.map((c): GraphData["people"][number] => {
    const domain = c.email.split("@")[1] || null;
    const industry = canonicalIndustry(c.industry) ?? c.industry;
    let companyId: string | null = null;
    if (c.company) {
      let company = findCompanyMatch(companies, { name: c.company, domain });
      if (!company) companies.push((company = { id: `company:${c.company}`, name: c.company, domain, industry }));
      company.domain ??= domain;
      companyId = company.id;
    }
    for (const [what] of c.met) if (events.has(what)) metAt.set(`${c.name}:${what}`, [c.name, what]);
    for (const l of c.links ?? []) {
      if (!names.has(l.to)) continue;
      const [contactId, otherId] = l.kind === "knows" ? [c.name, l.to].sort() : [c.name, l.to];
      const id = `${contactId}:${otherId}:${l.kind}`;
      links.set(id, { id, contactId, otherId, kind: l.kind, source: "user" });
    }
    return {
      id: c.name,
      name: c.name,
      title: c.title,
      companyId,
      roleFamily: c.role,
      seniority: c.seniority,
      industry,
      city: c.city,
      country: c.country,
      lastContact: `${c.met.map(([, on]) => on).sort().at(-1)}T10:00:00Z`,
      pastCompanies: (c.pastPositions ?? []).map((j) => j.company),
      topics: topics?.get(c.name) ?? [],
    };
  });

  return {
    people,
    companies: companies.map(({ id, name, industry }) => ({ id, name, industry })),
    events: fixture.events.map((e) => ({ id: e.key, name: e.name, date: e.startsOn, location: e.location })),
    metAt: [...metAt.values()],
    links: [...links.values()],
    truncated: false,
  };
}
