// "Similar" means the same world: people in the same or a related industry,
// who work on the same topics, or who used to work in the industry the other
// is in now. Role and seniority don't count, and every match says why. Rarer
// things in common count for more, so two people who share a niche topic rank
// above two who are only both in Software. There's no fixed cutoff: each
// person gets their best matches, however many the network has. Pure and
// client-safe, so the graph works it out in the browser and profiles on the
// server.
import { employerResolver } from "@/lib/connections";
import { canonicalIndustry, sectorOf } from "@/lib/industries";

export type WorldPerson = {
  id: string;
  name: string;
  companyId: string | null;
  industry: string | null;
  /** Companies from past jobs, as written. */
  pastCompanies: string[];
  topics: string[];
  /** Breaks ties in favour of people the user was in touch with more recently. */
  lastContact?: string | null;
};
export type WorldCompany = { id: string; name: string; industry: string | null };
export type SameWorldMatch = { id: string; score: number; reasons: string[] };

/** How much each kind of thing in common counts, before weighting by how rare it is. */
const WEIGHT = { industry: 1, topic: 1.2, pastIndustry: 0.6, relatedField: 0.4 };

type Profile = { person: WorldPerson; industry: string | null; sector: string | null; pastIndustries: string[]; topics: string[] };

const first = (name: string) => name.split(/\s+/)[0];
const industryOf = (value: string | null | undefined) => (value?.trim() ? (canonicalIndustry(value) ?? value.trim()) : null);
const list = (items: string[]) => (items.length <= 2 ? items.join(" and ") : `${items.slice(0, 2).join(", ")} and ${items.length - 2} more`);

/** Indexes a network once; then finds anyone's closest matches quickly. */
export function sameWorld(people: WorldPerson[], companies: WorldCompany[]) {
  const resolve = employerResolver(companies);
  const companyIndustry = new Map(companies.map((c) => [c.id, industryOf(c.industry)]));

  const profiles = new Map<string, Profile>();
  for (const p of people) {
    const industry = industryOf(p.industry);
    const past = new Set<string>();
    for (const name of p.pastCompanies) {
      const employer = resolve(name);
      const pastIndustry = employer && employer.id !== p.companyId ? companyIndustry.get(employer.id) : null;
      if (pastIndustry && pastIndustry !== industry) past.add(pastIndustry);
    }
    profiles.set(p.id, { person: p, industry, sector: sectorOf(industry), pastIndustries: [...past], topics: [...new Set(p.topics)] });
  }

  // Who has each thing, to find candidates without comparing everyone with everyone.
  const postings = new Map<string, string[]>();
  const keysOf = (p: Profile) => [
    ...(p.industry ? [`x:${p.industry}`] : []),
    ...p.pastIndustries.map((i) => `x:${i}`),
    ...(p.sector ? [`s:${p.sector}`] : []),
    ...p.topics.map((t) => `t:${t}`),
  ];
  for (const p of profiles.values()) for (const key of keysOf(p)) (postings.get(key) ?? postings.set(key, []).get(key)!).push(p.person.id);

  const currentIn = new Map<string, number>();
  for (const p of profiles.values()) if (p.industry) currentIn.set(p.industry, (currentIn.get(p.industry) ?? 0) + 1);
  const n = Math.max(profiles.size, 1);
  // Never zero, so a match still counts when everyone shares it.
  const rarity = (count: number) => Math.log(1 + n / Math.max(count, 1));
  const count = (key: string) => postings.get(key)?.length ?? 1;

  function compare(a: Profile, b: Profile): SameWorldMatch | null {
    let score = 0;
    const reasons: { weight: number; text: string }[] = [];
    const add = (weight: number, text: string) => {
      score += weight;
      reasons.push({ weight, text });
    };

    if (a.industry && a.industry === b.industry) {
      add(WEIGHT.industry * rarity(currentIn.get(a.industry) ?? 1), `Both in ${a.industry}`);
    } else {
      // Experience in the same industry, now or in a past job.
      const aAll = [a.industry, ...a.pastIndustries].filter(Boolean) as string[];
      const bAll = new Set([b.industry, ...b.pastIndustries].filter(Boolean) as string[]);
      const shared = aAll.filter((i) => bAll.has(i)).sort((x, y) => count(`x:${x}`) - count(`x:${y}`))[0];
      if (shared) {
        const text =
          shared === a.industry ? `${first(b.person.name)} used to work in ${shared}` : shared === b.industry ? `${first(a.person.name)} used to work in ${shared}` : `Both used to work in ${shared}`;
        add(WEIGHT.pastIndustry * rarity(count(`x:${shared}`)), text);
      } else if (a.sector && a.sector === b.sector) {
        add(WEIGHT.relatedField * rarity(count(`s:${a.sector}`)), `Related fields: ${a.industry} and ${b.industry}`);
      }
    }

    const topics = a.topics.filter((t) => b.topics.includes(t)).sort((x, y) => count(`t:${x}`) - count(`t:${y}`));
    if (topics.length) add(topics.reduce((sum, t) => sum + WEIGHT.topic * rarity(count(`t:${t}`)), 0), `Both work on ${list(topics)}`);

    if (!reasons.length) return null;
    return { id: b.person.id, score: Math.round(score * 1000) / 1000, reasons: reasons.sort((x, y) => y.weight - x.weight).map((r) => r.text) };
  }

  return {
    /** Best matches for one person, best first. Colleagues at their current company are left out (they're linked already). */
    matchesFor(id: string, { limit = 5, exclude }: { limit?: number; exclude?: Iterable<string> } = {}): SameWorldMatch[] {
      const me = profiles.get(id);
      if (!me) return [];
      const skip = new Set(exclude);
      const candidates = new Set<string>();
      for (const key of keysOf(me)) for (const other of postings.get(key) ?? []) candidates.add(other);

      const matches: (SameWorldMatch & { profile: Profile })[] = [];
      for (const otherId of candidates) {
        const other = profiles.get(otherId)!;
        if (otherId === id || skip.has(otherId) || (me.person.companyId && other.person.companyId === me.person.companyId)) continue;
        const match = compare(me, other);
        if (match) matches.push({ ...match, profile: other });
      }
      return matches
        .sort(
          (x, y) =>
            y.score - x.score ||
            (y.profile.person.lastContact ?? "").localeCompare(x.profile.person.lastContact ?? "") ||
            x.profile.person.name.localeCompare(y.profile.person.name),
        )
        .slice(0, limit)
        .map(({ id, score, reasons }) => ({ id, score, reasons }));
    },
  };
}
