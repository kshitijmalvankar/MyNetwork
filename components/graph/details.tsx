"use client";

import Link from "next/link";
import { Building2Icon, CalendarDaysIcon, ExternalLinkIcon, HashIcon, MapPinIcon, MessageCircleIcon, UserIcon, UsersIcon } from "lucide-react";
import { useState } from "react";
import { PersonAvatar } from "@/components/contacts/person-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { statedFrom, type WorkedTogether } from "@/lib/connections";
import type { Connector } from "@/lib/connectors";
import { formatDay } from "@/lib/dates";
import { timeAgo } from "@/lib/format";
import type { GraphData } from "@/lib/graph";
import { placeId, similarTo, type NodeKind } from "@/lib/graph-model";
import type { Counted, Group } from "@/lib/groups";
import { cn } from "@/lib/utils";

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
export const countryLabel = (code: string) => {
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
};
const count = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "person" : "people"}`;
const ROW = "flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-accent";

export type Network = {
  data: GraphData;
  people: Map<string, GraphData["people"][number]>;
  companies: Map<string, GraphData["companies"][number]>;
  events: Map<string, GraphData["events"][number]>;
  worked: WorkedTogether[];
  /** Company id → people who used to work there. */
  pastAt: Map<string, string[]>;
  groups: Group[];
  groupOf: Map<string, Group>;
  connectors: Map<string, Connector>;
};

export function KindIcon({ kind, className }: { kind: NodeKind; className?: string }) {
  const Icon = kind === "person" ? UserIcon : kind === "company" ? Building2Icon : kind === "place" ? MapPinIcon : kind === "topic" ? HashIcon : CalendarDaysIcon;
  return <Icon className={className} />;
}

export function PersonRow({ id, network, onSelect, detail }: { id: string; network: Network; onSelect: (id: string) => void; detail?: string }) {
  const p = network.people.get(id);
  if (!p) return null;
  const company = p.companyId ? network.companies.get(p.companyId)?.name : undefined;
  return (
    <li>
      <button type="button" onClick={() => onSelect(p.id)} className={ROW}>
        <PersonAvatar name={p.name} className="size-8 text-[11px]" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{p.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{[p.title, company].filter(Boolean).join(" · ") || "—"}</span>
          {detail && <span className="block text-xs text-brand">{detail}</span>}
        </span>
      </button>
    </li>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="px-2 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** A list of people that starts short. */
function People({ ids, network, onSelect, detail, first = 6 }: { ids: string[]; network: Network; onSelect: (id: string) => void; detail?: (id: string) => string | undefined; first?: number }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul>
        {(all ? ids : ids.slice(0, first)).map((id) => (
          <PersonRow key={id} id={id} network={network} onSelect={onSelect} detail={detail?.(id)} />
        ))}
      </ul>
      {ids.length > first && (
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${ids.length}`}
        </Button>
      )}
    </>
  );
}

function Hubs({ items, kind, onSelect, first = 4 }: { items: Counted[]; kind: NodeKind; onSelect: (id: string) => void; first?: number }) {
  return (
    <ul>
      {items.slice(0, first).map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => onSelect(c.id)} className={ROW}>
            <KindIcon kind={kind} className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-sm">{c.label}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{c.count}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What a group's people share, who links it to others, and who's in it. */
export function GroupDetails({ group, network, onSelect }: { group: Group; network: Network; onSelect: (id: string) => void }) {
  const linking = [...network.connectors.values()].filter((c) => c.groups.some((g) => g.id === group.id));
  const others = (c: Connector) => c.groups.filter((g) => g.id !== group.id);
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-3 gap-2 px-2 text-center">
        {(
          [
            [group.companies.length, group.companies.length === 1 ? "company" : "companies"],
            [group.leaders, group.leaders === 1 ? "leader" : "leaders"],
            [group.inTouch, "in touch lately"],
          ] as const
        ).map(([value, label]) => (
          <div key={label} className="flex flex-col-reverse rounded-xl bg-muted/70 px-1 py-2">
            <dt className="text-[11px] text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {(group.industries.length > 1 || group.topics.length > 0) && (
        <div className="flex flex-wrap gap-1.5 px-2">
          {group.industries.slice(0, 3).map((i) => (
            <Badge key={i.id} variant="secondary">
              {i.label}
            </Badge>
          ))}
          {group.topics.slice(0, 4).map((t) => (
            <Badge key={t.id} variant="outline">
              {t.label}
            </Badge>
          ))}
        </div>
      )}
      {linking.length > 0 && (
        <Section title="Links it to other groups">
          <People
            ids={linking.map((c) => c.id)}
            network={network}
            onSelect={onSelect}
            first={3}
            detail={(id) => {
              const [first, ...rest] = others(network.connectors.get(id)!);
              return first && `Links to ${first.name}${rest.length ? ` and ${rest.length} more` : ""}`;
            }}
          />
        </Section>
      )}
      {group.companies.length > 0 && (
        <Section title="Companies">
          <Hubs items={group.companies} kind="company" onSelect={onSelect} />
        </Section>
      )}
      {group.events.length > 0 && (
        <Section title="Where you met">
          <Hubs items={group.events} kind="event" onSelect={onSelect} first={3} />
        </Section>
      )}
      <Section title="People">
        <People ids={group.people} network={network} onSelect={onSelect} />
      </Section>
    </div>
  );
}

function PersonDetails({ id, network, onSelect, onGroup }: { id: string; network: Network; onSelect: (id: string) => void; onGroup: (id: string) => void }) {
  const { data, worked } = network;
  const p = network.people.get(id)!;
  const first = p.name.split(/\s+/)[0];
  const company = p.companyId ? network.companies.get(p.companyId) : undefined;
  const colleagues = company ? data.people.filter((x) => x.companyId === company.id && x.id !== p.id).map((x) => x.id) : [];
  const events = data.metAt.flatMap(([person, e]) => (person === p.id ? (network.events.get(e) ?? []) : []));
  const known = data.links.filter((l) => l.contactId === p.id || l.otherId === p.id).map((l) => statedFrom(l, p.id));
  const together = worked.filter((w) => w.a === p.id || w.b === p.id);
  // People already listed above aren't repeated as similar.
  const similar = similarTo(data, p.id, { exclude: [...known.map((k) => k.otherId), ...together.map((w) => (w.a === p.id ? w.b : w.a))] });
  const connector = network.connectors.get(p.id);
  const home = network.groupOf.get(p.id);
  const groups = connector?.groups ?? (home ? [home] : []);
  return (
    <div className="space-y-5">
      <div className="space-y-2.5 px-2">
        {(p.roleFamily || p.seniority || p.industry) && (
          <div className="flex flex-wrap gap-1.5">
            {p.roleFamily && <Badge variant="secondary">{p.roleFamily}</Badge>}
            {p.seniority && <Badge variant="outline">{p.seniority}</Badge>}
            {p.industry && p.industry !== p.roleFamily && <Badge variant="outline">{p.industry}</Badge>}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {[p.city, p.country && countryLabel(p.country)].filter(Boolean).join(", ")}
          {(p.city || p.country) && " · "}
          Last in touch {timeAgo(p.lastContact)}
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" asChild>
            <Link href={`/contacts/${p.id}`}>
              <ExternalLinkIcon data-icon="inline-start" />
              Open profile
            </Link>
          </Button>
          <Button size="sm" variant="secondary" asChild>
            <Link href={`/ask?q=${encodeURIComponent(`Who else in my network could ${first} help, or help them?`)}`}>
              <MessageCircleIcon data-icon="inline-start" />
              Ask
            </Link>
          </Button>
        </div>
      </div>
      {groups.length > 0 && (
        <Section title={connector ? `Links ${groups.length} groups` : "In this group"}>
          {connector && <p className="px-2 text-xs text-muted-foreground first-letter:uppercase">{connector.reasons.join("; ")}.</p>}
          <div className="flex flex-wrap gap-1.5 px-2 pt-1">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onGroup(g.id)}
                className="flex items-center gap-1.5 rounded-full bg-brand-subtle px-2.5 py-1 text-left text-xs font-medium text-brand transition-colors hover:bg-brand/15"
              >
                <UsersIcon className="size-3 shrink-0" />
                {g.name}
              </button>
            ))}
          </div>
        </Section>
      )}
      {known.length > 0 && (
        <Section title="Know each other">
          <ul>
            {known.map((k) => (
              <PersonRow
                key={`${k.label}-${k.otherId}`}
                id={k.otherId}
                network={network}
                onSelect={onSelect}
                detail={
                  k.label === "Knows"
                    ? `Knows ${first}`
                    : k.label === "Introduced by"
                      ? `Introduced you to ${first}`
                      : `${first} introduced you to ${network.people.get(k.otherId)?.name.split(/\s+/)[0]}`
                }
              />
            ))}
          </ul>
        </Section>
      )}
      {together.length > 0 && (
        <Section title="Worked together">
          <ul>
            {together.slice(0, 12).map((w) => (
              <PersonRow
                key={`${w.a}-${w.b}`}
                id={w.a === p.id ? w.b : w.a}
                network={network}
                onSelect={onSelect}
                detail={w.how.kind === "both_past" ? `Both used to work at ${w.company}` : w.how.formerly === p.id ? `Now at ${w.company}` : `Used to work at ${w.company}`}
              />
            ))}
          </ul>
        </Section>
      )}
      {similar.length > 0 && (
        <Section title="Similar people">
          <ul>
            {similar.map((s) => (
              <PersonRow key={s.person.id} id={s.person.id} network={network} onSelect={onSelect} detail={s.reasons.slice(0, 2).join(" · ")} />
            ))}
          </ul>
        </Section>
      )}
      {company && (
        <Section title={`At ${company.name}`}>
          {colleagues.length ? <People ids={colleagues} network={network} onSelect={onSelect} /> : <p className="px-2 text-sm text-muted-foreground">No one else from {company.name} yet.</p>}
        </Section>
      )}
      {events.length > 0 && (
        <Section title="Met at">
          <ul>
            {events.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => onSelect(e.id)} className={ROW}>
                  <CalendarDaysIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-sm">{e.name}</span>
                  {e.date && <span className="text-xs text-muted-foreground">{formatDay(e.date)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/** Everyone at a company, event, place or topic. */
export function peopleAt(network: Network, id: string, kind: NodeKind): string[] {
  const { data } = network;
  if (kind === "company") return data.people.filter((p) => p.companyId === id).map((p) => p.id);
  if (kind === "place") return data.people.filter((p) => p.city && placeId(p) === id).map((p) => p.id);
  if (kind === "topic") return data.people.filter((p) => p.topics.includes(id.slice("topic:".length))).map((p) => p.id);
  return data.metAt.filter(([, e]) => e === id).map(([p]) => p);
}

/** Details of whatever is picked: a person, or a company, event, place or topic. */
export function NodeDetails({ id, kind, network, onSelect, onGroup }: { id: string; kind: NodeKind; network: Network; onSelect: (id: string) => void; onGroup: (id: string) => void }) {
  if (kind === "person") return <PersonDetails id={id} network={network} onSelect={onSelect} onGroup={onGroup} />;
  const people = peopleAt(network, id, kind);
  const past = kind === "company" ? (network.pastAt.get(id) ?? []) : [];
  const event = kind === "event" ? network.events.get(id) : undefined;
  const facts =
    kind === "company"
      ? [network.companies.get(id)?.industry, count(people.length), past.length > 0 && `${past.length} used to work here`]
      : kind === "place"
        ? [`${count(people.length)} based here`]
        : kind === "topic"
          ? [`${count(people.length)} ${people.length === 1 ? "works" : "work"} on this`]
          : [event?.date && formatDay(event.date), event?.location, `${count(people.length)} met`];
  return (
    <div className="space-y-5">
      <div className="space-y-2.5 px-2">
        <p className="text-xs text-muted-foreground">{facts.filter(Boolean).join(" · ")}</p>
        {event && (
          <Button size="sm" variant="secondary" asChild>
            <Link href={`/events/${id}`}>
              <ExternalLinkIcon data-icon="inline-start" />
              Open event
            </Link>
          </Button>
        )}
      </div>
      {people.length > 0 && (
        <Section title={kind === "company" ? "Work here" : "People"}>
          <People ids={people} network={network} onSelect={onSelect} first={12} />
        </Section>
      )}
      {past.length > 0 && (
        <Section title="Used to work here">
          <People ids={past} network={network} onSelect={onSelect} />
        </Section>
      )}
    </div>
  );
}

/** The same people as the map, as text. Groups first; inside a group, its companies and events. */
export function ListView({
  network,
  group,
  bright,
  onSelect,
  onGroup,
  className,
}: {
  network: Network;
  group: Group | null;
  /** People matching the filters, or null for everyone. */
  bright: Set<string> | null;
  onSelect: (id: string) => void;
  onGroup: (id: string) => void;
  className?: string;
}) {
  const visible = (ids: string[]) => (bright ? ids.filter((id) => bright.has(id)) : ids);
  const inside = group && new Set(group.people);
  const sections =
    group || network.groups.length === 0
      ? [
          ...(group?.companies ?? network.data.companies.map((c) => ({ id: c.id, label: c.name }))).map((c) => ({ id: c.id, kind: "company" as const, name: c.label })),
          ...(group?.events ?? network.data.events.map((e) => ({ id: e.id, label: e.name }))).map((e) => ({ id: e.id, kind: "event" as const, name: e.label })),
        ].map((s) => ({ ...s, people: visible(peopleAt(network, s.id, s.kind).filter((id) => !inside || inside.has(id))) }))
      : network.groups.map((g) => ({ id: g.id, kind: "group" as const, name: g.name, people: visible(g.people) }));
  const listed = new Set(sections.flatMap((s) => s.people));
  const rest = visible(group ? group.people : network.data.people.map((p) => p.id)).filter((id) => !listed.has(id));
  const shown = sections.filter((s) => s.people.length > 0).sort((a, b) => (group || a.kind !== "group" ? b.people.length - a.people.length || a.name.localeCompare(b.name) : 0));
  if (shown.length === 0 && rest.length === 0) return <p className="p-6 text-sm text-muted-foreground">No one matches these filters.</p>;
  return (
    <div className={cn("grid content-start gap-x-4 gap-y-5 p-4 sm:grid-cols-2 xl:grid-cols-3", className)}>
      {shown.map((s) => (
        <section key={s.id} className="min-w-0">
          <h3>
            <button type="button" onClick={() => (s.kind === "group" ? onGroup(s.id) : onSelect(s.id))} className={ROW}>
              {s.kind === "group" ? <UsersIcon className="size-4 shrink-0 text-brand" /> : <KindIcon kind={s.kind} className="size-4 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{s.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{s.people.length}</span>
            </button>
          </h3>
          <People ids={s.people} network={network} onSelect={onSelect} first={5} />
        </section>
      ))}
      {rest.length > 0 && (
        <section className="min-w-0">
          <h3 className="px-2 py-1.5 text-sm font-semibold">{group || network.groups.length === 0 ? "Everyone else" : "Not in a group yet"}</h3>
          <People ids={rest} network={network} onSelect={onSelect} first={5} />
        </section>
      )}
    </div>
  );
}
