import { describe, expect, it } from "vitest";
import { largeNetwork } from "@/scripts/seed/large-network";
import { sameWorld, type WorldCompany, type WorldPerson } from "./similarity";

const person = (id: string, extra: Partial<WorldPerson> = {}): WorldPerson => ({ id, name: `${id} Person`, companyId: null, industry: null, pastCompanies: [], topics: [], ...extra });

describe("sameWorld", () => {
  const companies: WorldCompany[] = [
    { id: "helix", name: "Helix Bio", industry: "Biotech & pharma" },
    { id: "ledger", name: "Ledger Pay", industry: "Fintech" },
    { id: "acme", name: "Acme Robotics", industry: "Robotics" },
  ];

  it("matches the same industry at any role, and leaves out current colleagues", () => {
    const world = sameWorld(
      [
        person("Asha", { companyId: "acme", industry: "Robotics" }),
        person("Ben", { companyId: "acme", industry: "Robotics" }),
        person("Cleo", { industry: "Robotics" }),
        person("Dev", { industry: "Fintech" }),
      ],
      companies,
    );
    expect(world.matchesFor("Asha")).toEqual([{ id: "Cleo", score: expect.any(Number), reasons: ["Both in Robotics"] }]);
  });

  it("reads free-text industries the same way as the list", () => {
    const world = sameWorld([person("Asha", { industry: "FinTech" }), person("Ben", { industry: "Payments" })], []);
    expect(world.matchesFor("Asha")[0].reasons).toEqual(["Both in Fintech"]);
  });

  it("says who used to work in the other's industry", () => {
    const world = sameWorld(
      [person("Asha", { industry: "Fintech" }), person("Ben", { companyId: "acme", industry: "Robotics", pastCompanies: ["Ledger Pay Ltd"] })],
      companies,
    );
    expect(world.matchesFor("Asha")[0].reasons).toEqual(["Ben used to work in Fintech"]);
    expect(world.matchesFor("Ben")[0].reasons).toEqual(["Ben used to work in Fintech"]);
  });

  it("falls back to related fields, ranked below the same industry", () => {
    const world = sameWorld([person("Asha", { industry: "Fintech" }), person("Ben", { industry: "Banking" }), person("Cleo", { industry: "Fintech" })], []);
    const matches = world.matchesFor("Asha");
    expect(matches.map((m) => m.id)).toEqual(["Cleo", "Ben"]);
    expect(matches[1].reasons).toEqual(["Related fields: Fintech and Banking"]);
  });

  it("counts shared topics across industries, rarest first, and ranks them above a common industry", () => {
    const people = [
      person("Asha", { industry: "Investment", topics: ["open banking", "fraud detection", "payments"] }),
      person("Ben", { industry: "Fintech", topics: ["payments", "open banking", "fraud detection"] }),
      person("Cleo", { industry: "Investment" }),
      ...["D", "E", "F", "G"].map((id) => person(id, { industry: "Investment", topics: ["payments"] })),
    ];
    const matches = sameWorld(people, []).matchesFor("Asha", { limit: 10 });
    // Investment and Fintech are both finance, which counts for a little too.
    expect(matches[0]).toMatchObject({ id: "Ben", reasons: ["Both work on open banking, fraud detection and 1 more", "Related fields: Investment and Fintech"] });
    expect(matches.at(-1)!.id).toBe("Cleo");
  });

  it("has no fixed cutoff, breaks ties by who was in touch most recently, and can skip people", () => {
    const people = [
      person("Asha", { industry: "Software" }),
      person("Ben", { industry: "Software", lastContact: "2026-01-01" }),
      person("Cleo", { industry: "Software", lastContact: "2026-06-01" }),
      person("Dev", { industry: "Software", lastContact: "2025-06-01" }),
    ];
    const world = sameWorld(people, []);
    expect(world.matchesFor("Asha").map((m) => m.id)).toEqual(["Cleo", "Ben", "Dev"]);
    expect(world.matchesFor("Asha", { limit: 1, exclude: ["Cleo"] }).map((m) => m.id)).toEqual(["Ben"]);
  });

  it("finds nothing for someone with nothing to go on", () => {
    expect(sameWorld([person("Asha"), person("Ben")], []).matchesFor("Asha")).toEqual([]);
  });
});

/** The large test network, as the matcher sees it: companies by their main name, topics only if confirmed. */
function largeWorld(withTopics: boolean) {
  const { fixture, truth } = largeNetwork();
  const mainOf = new Map([...truth.companyVariants].flatMap(([main, variants]) => variants.map((v) => [v, main] as const)));
  const main = (name: string) => mainOf.get(name) ?? name;
  const companies = new Map<string, WorldCompany>();
  for (const c of fixture.contacts) if (c.company && !companies.has(main(c.company))) companies.set(main(c.company), { id: main(c.company), name: main(c.company), industry: c.industry });
  const people = fixture.contacts.map((c) =>
    person(c.name, {
      name: c.name,
      companyId: c.company ? main(c.company) : null,
      industry: c.industry,
      pastCompanies: (c.pastPositions ?? []).map((j) => j.company),
      topics: withTopics ? (truth.topicsOf.get(c.name) ?? []) : [],
    }),
  );
  return { world: sameWorld(people, [...companies.values()]), people: fixture.contacts, truth };
}

describe("sameWorld on the large test network", () => {
  for (const withTopics of [false, true]) {
    it(`keeps people in their own world ${withTopics ? "with" : "before"} confirmed topics`, () => {
      const { world, people, truth } = largeWorld(withTopics);
      let right = 0;
      let total = 0;
      let full = 0;
      const inWorlds = people.filter((p) => p.company && truth.worldOf.get(p.name) !== "bridge");
      for (const p of inWorlds) {
        const matches = world.matchesFor(p.name);
        if (matches.length === 5) full++;
        for (const m of matches) {
          total++;
          if (truth.worldOf.get(m.id) === truth.worldOf.get(p.name)) right++;
        }
      }
      expect(full / inWorlds.length).toBeGreaterThan(0.99);
      expect(right / total).toBeGreaterThan(0.98);
    });
  }

  it("ranks people who share a topic first once topics are confirmed", () => {
    const { world, people, truth } = largeWorld(true);
    let sharing = 0;
    let total = 0;
    for (const p of people) {
      const mine = truth.topicsOf.get(p.name) ?? [];
      if (!mine.length) continue;
      const top = world.matchesFor(p.name, { limit: 3 });
      total += top.length;
      sharing += top.filter((m) => (truth.topicsOf.get(m.id) ?? []).some((t) => mine.includes(t))).length;
    }
    expect(sharing / total).toBeGreaterThan(0.9);
  });

  it("matches investors and advisers with others backing the same topics, then the people working on them", () => {
    const { world, people, truth } = largeWorld(true);
    const bridges = people.filter((p) => truth.worldOf.get(p.name) === "bridge");
    for (const p of bridges) {
      const mine = truth.topicsOf.get(p.name) ?? [];
      const top = world.matchesFor(p.name, { limit: 10 });
      expect(top.length).toBe(10);
      // Most share a topic with them; the rest are in the same line of work.
      expect(top.filter((m) => (truth.topicsOf.get(m.id) ?? []).some((t) => mine.includes(t))).length).toBeGreaterThanOrEqual(5);
    }
    const reachesAWorld = bridges.filter((p) => world.matchesFor(p.name, { limit: 10 }).some((m) => truth.worldOf.get(m.id) !== "bridge")).length;
    expect(reachesAWorld / bridges.length).toBeGreaterThan(0.9);
  });
});
