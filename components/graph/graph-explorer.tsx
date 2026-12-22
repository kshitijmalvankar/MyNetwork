"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeftIcon, MaximizeIcon, MinusIcon, PlusIcon, SearchIcon, SlidersHorizontalIcon, XIcon } from "lucide-react";
import { countryLabel, GroupDetails, ListView, NodeDetails, peopleAt, type Network } from "@/components/graph/details";
import { ForceCanvas, KIND_COLORS, type ForceCanvasHandle } from "@/components/graph/force-canvas";
import { OverviewCards } from "@/components/graph/overview-cards";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { employerResolver, formerColleagues } from "@/lib/connections";
import type { GraphData } from "@/lib/graph";
import { bridgesOf, spotsIn, type Layouts } from "@/lib/group-layout";
import { buildGraph, HUB_LINKS, linksBetween, matchingPeople, subgraph, type GraphFilters, type GraphLink, type GraphNode, type GraphOptions, type NodeKind } from "@/lib/graph-model";
import type { BigPicture } from "@/lib/overview";
import { cn } from "@/lib/utils";

const ANY = "__any";
const LAYERS: [keyof GraphOptions, string][] = [
  ["companies", "Companies"],
  ["events", "Events"],
  ["ties", "Who knows whom"],
  ["places", "Places"],
  ["topics", "Topics"],
  ["similar", "Similar people"],
];
const NO_LINKS: GraphLink[] = [];
const NO_GROUPS: string[] = [];
/** Width of the panel beside the map, with its margins. */
const PANEL = 352;

function useMedia(query: string, onServer: boolean) {
  return useSyncExternalStore(
    (changed) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", changed);
      return () => m.removeEventListener("change", changed);
    },
    () => window.matchMedia(query).matches,
    () => onServer,
  );
}

const SHAPES: Record<NodeKind, string> = {
  person: "rounded-full",
  company: "rounded-[3px]",
  event: "rotate-45 rounded-[2px]",
  place: "[clip-path:polygon(50%_0,100%_100%,0_100%)]",
  topic: "[clip-path:polygon(25%_0,75%_0,100%_50%,75%_100%,25%_100%,0_50%)]",
};

/** `mode`: the big picture, one person's links on it, or the detailed map. */
function Legend({ kinds, mode, className }: { kinds: [NodeKind, string][]; mode: "groups" | "person" | "detailed"; className?: string }) {
  const swatch = (kind: NodeKind) => ({ "--c": KIND_COLORS.light[kind], "--cd": KIND_COLORS.dark[kind] }) as React.CSSProperties;
  return (
    <div className={cn("pointer-events-none flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-card/90 px-3 py-1.5 text-xs text-muted-foreground", className)}>
      {mode === "person" ? (
        <>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded-full bg-(--c) dark:bg-(--cd)" style={swatch("person")} />
            Links to a group or person
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2 border-dotted border-foreground" />
            Worked together
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2 border-dashed border-muted-foreground" />
            Similar
          </span>
        </>
      ) : mode === "groups" ? (
        <>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full bg-(--c) opacity-45 dark:bg-(--cd)" style={swatch("person")} />
            Person
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-full bg-(--c) dark:bg-(--cd)" style={swatch("person")} />
            Connector
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-1 w-4 rounded-full bg-(--c) opacity-35 dark:bg-(--cd)" style={swatch("person")} />
            Groups they link
          </span>
        </>
      ) : (
        kinds.map(([kind, label]) => (
          <span key={kind} className="flex items-center gap-1.5">
            <span className={cn("inline-block size-2.5 bg-(--c) dark:bg-(--cd)", SHAPES[kind])} style={swatch(kind)} />
            {label}
          </span>
        ))
      )}
    </div>
  );
}

const countOf = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "person" : "people"}`;
const uniq = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort();

/**
 * The graph page: the network in words, then the map. The map opens on the
 * big picture, with each group as a bubble; opening a group shows its people
 * with the companies, events and places that connect them. What's open is kept
 * in the address, so Back closes a group and links can point at one.
 */
export function GraphExplorer({ data, picture, layouts }: { data: GraphData; picture: BigPicture; layouts: Layouts }) {
  const params = useSearchParams();
  const wide = useMedia("(min-width: 1024px)", true);
  const phone = useMedia("(max-width: 767px)", false);
  const canvas = useRef<ForceCanvasHandle>(null);
  const mapArea = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"map" | "list">("map");
  const [layers, setLayers] = useState<(keyof GraphOptions)[]>(["companies", "events", "ties", "places"]);
  const [filters, setFilters] = useState<GraphFilters>({});
  // Places and topics are picked here only: what someone works on stays out of the address.
  const [hub, setHub] = useState<string | null>(null);

  const network = useMemo<Network>(() => {
    const resolve = employerResolver(data.companies);
    const pastAt = new Map<string, string[]>();
    for (const p of data.people) {
      for (const id of new Set(p.pastCompanies.flatMap((name) => resolve(name)?.id ?? []))) {
        if (id !== p.companyId) pastAt.set(id, [...(pastAt.get(id) ?? []), p.id]);
      }
    }
    return {
      data,
      people: new Map(data.people.map((p) => [p.id, p])),
      companies: new Map(data.companies.map((c) => [c.id, c])),
      events: new Map(data.events.map((e) => [e.id, e])),
      worked: formerColleagues(data.people, data.companies),
      pastAt,
      groups: picture.groups,
      groupOf: new Map(picture.groups.flatMap((g) => g.people.map((p) => [p, g] as const))),
      connectors: new Map(picture.connectors.map((c) => [c.id, c])),
    };
  }, [data, picture]);

  const kindOf = useCallback(
    (id: string): NodeKind | null =>
      network.people.has(id) ? "person" : network.companies.has(id) || id.startsWith("past:") ? "company" : network.events.has(id) ? "event" : id.startsWith("place:") ? "place" : id.startsWith("topic:") ? "topic" : null,
    [network],
  );
  const group = picture.groups.find((g) => g.id === params.get("group")) ?? null;
  const focus = params.get("focus");
  const selected = hub ?? (focus && kindOf(focus) ? focus : null);
  const kind = selected ? kindOf(selected) : null;
  const askedFor = params.get("people");
  const asked = useMemo(() => {
    const ids = (askedFor ?? "").split(",").filter((id) => network.people.has(id));
    return ids.length ? new Set(ids) : null;
  }, [askedFor, network]);

  const go = useCallback((change: { group?: string | null; focus?: string | null; people?: null }) => {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(change)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const url = next.size ? `?${next}` : window.location.pathname;
    // Opening a group is a step Back can undo; picking people isn't.
    window.history[change.group ? "pushState" : "replaceState"](null, "", url);
  }, []);

  const select = useCallback(
    (id: string | null) => {
      const picked = id ? kindOf(id) : null;
      const linkable = picked === "person" || network.companies.has(id ?? "") || picked === "event";
      setHub(id && picked && !linkable ? id : null);
      // Someone outside the open group is shown on the big picture.
      const leaves = group && id && picked === "person" && !group.people.includes(id);
      go({ focus: linkable ? id : null, ...(leaves ? { group: null } : {}) });
    },
    [go, group, kindOf, network],
  );
  const showMap = () => mapArea.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  // Links from a profile or an Ask answer point at someone on the map, so start there.
  const [startAtMap] = useState(() => params.size > 0);
  useEffect(() => {
    if (startAtMap) mapArea.current?.scrollIntoView({ block: "start" });
  }, [startAtMap]);
  const openGroup = useCallback(
    (id: string | null) => {
      setHub(null);
      go({ group: id, focus: null });
    },
    [go],
  );

  const companyName = useCallback((id: string) => network.companies.get(id)?.name, [network]);
  const matched = useMemo(() => {
    const byFilter = matchingPeople(data.people, filters, companyName);
    return asked && byFilter ? new Set([...asked].filter((id) => byFilter.has(id))) : (asked ?? byFilter);
  }, [asked, companyName, data.people, filters]);

  // The big picture: everyone in their group's bubble. Without groups yet, the detailed map shows everyone.
  const bubbled = picture.groups.length > 0 && !group;
  const bridges = useMemo(() => bridgesOf(picture.connectors), [picture.connectors]);
  const bubbles = phone ? layouts.tall : layouts.wide;
  const everyone = useMemo<GraphNode[]>(() => {
    const spots = spotsIn(bubbles, picture.groups, picture.loose);
    return data.people.map((p) => ({ id: p.id, kind: "person", label: p.name, size: 1, fx: spots.get(p.id)?.x, fy: spots.get(p.id)?.y }));
  }, [bubbles, data.people, picture]);
  const connectorIds = useMemo(() => new Set(network.connectors.keys()), [network]);
  const personLinks = useMemo(() => (bubbled && selected && kind === "person" ? linksBetween(data, network.worked, selected) : NO_LINKS), [bubbled, data, kind, network, selected]);

  // The detailed map: one group with what connects its people.
  const detailed = useMemo(() => {
    if (bubbled) return null;
    const full = buildGraph(data, {
      companies: layers.includes("companies"),
      events: layers.includes("events"),
      places: layers.includes("places"),
      topics: layers.includes("topics"),
      ties: layers.includes("ties"),
      similar: true,
    });
    return group ? subgraph(full, new Set(group.people)) : full;
  }, [bubbled, data, group, layers]);
  const nodes = detailed?.nodes ?? everyone;
  const links = detailed?.links ?? personLinks;

  // Bright: people matching the filters or the Ask answer, or everyone at the picked company, event, place or topic.
  const emphasis = useMemo(() => {
    if (bubbled) return selected && kind && kind !== "person" ? new Set([...peopleAt(network, selected, kind), ...(network.pastAt.get(selected) ?? [])]) : matched;
    if (!matched) return null;
    const bright = new Set(matched);
    for (const l of links) if (HUB_LINKS.has(l.kind) && matched.has(l.source)) bright.add(l.target);
    return bright;
  }, [bubbled, kind, links, matched, network, selected]);

  const inView = group ? group.people : data.people.map((p) => p.id);
  const matchCount = matched ? inView.filter((id) => matched.has(id)).length : inView.length;
  const pool = group ? group.people.map((id) => network.people.get(id)!) : data.people;
  const choices = {
    roleFamily: uniq(pool.map((p) => p.roleFamily)),
    seniority: uniq(pool.map((p) => p.seniority)),
    industry: uniq(pool.map((p) => p.industry)),
    country: uniq(pool.map((p) => p.country)),
  };
  const active = (["roleFamily", "seniority", "industry", "country"] as const).filter((key) => filters[key]).length;

  const person = kind === "person" && selected ? network.people.get(selected) : undefined;
  const title = !selected
    ? group?.name
    : (person?.name ?? network.companies.get(selected)?.name ?? network.events.get(selected)?.name ?? (selected.startsWith("place:") ? selected.slice(6).split("|")[0] : (nodes.find((n) => n.id === selected)?.label ?? selected.slice(selected.indexOf(":") + 1))));
  const subtitle = !selected
    ? group && countOf(group.people.length)
    : person
      ? [person.title, person.companyId && companyName(person.companyId)].filter(Boolean).join(" at ")
      : kind === "company"
        ? selected.startsWith("past:")
          ? "Company from past jobs"
          : "Company"
        : kind === "place"
          ? "Place"
          : kind === "topic"
            ? "Topic"
            : "Event";
  const details = selected && kind ? <NodeDetails key={selected} id={selected} kind={kind} network={network} onSelect={select} onGroup={openGroup} /> : group ? <GroupDetails key={group.id} group={group} network={network} onSelect={select} /> : null;
  const panel = wide && details !== null;
  const close = () => (selected ? select(null) : openGroup(null));

  const legendKinds = ([["person", "People"], ["company", "Companies"], ["event", "Events"], ["place", "Places"], ["topic", "Topics"]] as [NodeKind, string][]).filter(([k]) => nodes.some((n) => n.kind === k));

  return (
    <div className="space-y-6">
      <OverviewCards
        picture={picture}
        nameOf={(id) => network.people.get(id)?.name ?? ""}
        onGroup={(id) => {
          openGroup(id);
          showMap();
        }}
        onPerson={(id) => {
          setHub(null);
          go({ focus: id, group: null });
          // Without room for a panel, details open over the page instead.
          if (wide) showMap();
        }}
      />

      <div ref={mapArea} className="scroll-mt-4 space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-72">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filters.query ?? ""}
              onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value || undefined }))}
              placeholder="Find people"
              className="rounded-full bg-card pl-9 shadow-sm dark:bg-card"
              aria-label="Highlight people by name, company, title or city"
            />
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="px-3" aria-label={active ? `Filters, ${active} on` : "Filters"}>
                <SlidersHorizontalIcon />
                <span className="hidden sm:inline">Filters</span>
                {active > 0 && <span className="flex size-5 items-center justify-center rounded-full bg-brand text-[11px] text-brand-foreground">{active}</span>}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 gap-3 p-4">
              {(
                [
                  ["roleFamily", "Any role"],
                  ["seniority", "Any seniority"],
                  ["industry", "Any industry"],
                  ["country", "Any country"],
                ] as const
              ).map(([key, any]) =>
                choices[key].length > 1 || filters[key] ? (
                  <Select key={key} value={filters[key] ?? ANY} onValueChange={(v) => setFilters((f) => ({ ...f, [key]: v === ANY ? undefined : v }))}>
                    <SelectTrigger className="w-full" aria-label={any}>
                      <SelectValue placeholder={any} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY}>{any}</SelectItem>
                      {choices[key].map((v) => (
                        <SelectItem key={v} value={v}>
                          {key === "country" ? countryLabel(v) : v}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null,
              )}
              {!bubbled && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">Show on the map</p>
                  <ToggleGroup type="multiple" size="sm" spacing={1} value={layers} onValueChange={(v) => setLayers(v as (keyof GraphOptions)[])} aria-label="Show on the map" className="flex-wrap">
                    {LAYERS.map(([value, label]) => (
                      <ToggleGroupItem key={value} value={value} className="bg-muted/60 text-muted-foreground data-[state=on]:bg-brand-subtle data-[state=on]:text-brand">
                        {label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
              )}
              {active > 0 && (
                <Button size="sm" variant="ghost" className="self-start" onClick={() => setFilters((f) => ({ query: f.query }))}>
                  Clear filters
                </Button>
              )}
            </PopoverContent>
          </Popover>
          <Tabs value={view} onValueChange={(v) => setView(v as "map" | "list")} className="ml-auto">
            <TabsList>
              <TabsTrigger value="map">Map</TabsTrigger>
              <TabsTrigger value="list">List</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {matched && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-brand-subtle py-1.5 pr-2 pl-4 text-sm">
            <span className="flex-1" role="status">
              {asked ? `${countOf(matchCount)} from your question in Ask` : `${matchCount} of ${countOf(inView.length)}`}
            </span>
            {view === "map" && matchCount > 0 && (
              <Button size="sm" variant="ghost" onClick={() => canvas.current?.fit(emphasis)}>
                Zoom to them
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setFilters({});
                if (asked) go({ people: null });
              }}
            >
              Show everyone
            </Button>
          </div>
        )}

        <div className="relative h-[68dvh] min-h-[420px] overflow-hidden rounded-3xl bg-card shadow-card lg:h-[calc(100dvh-7rem)] lg:min-h-[520px]">
          {view === "map" ? (
            <>
              <ForceCanvas
                ref={canvas}
                nodes={nodes}
                links={links}
                bubbles={bubbled ? bubbles : null}
                bridges={bridges}
                reach={selected ? (network.connectors.get(selected)?.groups.map((g) => g.id) ?? NO_GROUPS) : NO_GROUPS}
                connectors={connectorIds}
                selectedId={bubbled && kind !== "person" ? null : selected}
                emphasis={emphasis}
                showSimilar={bubbled || layers.includes("similar")}
                inset={panel ? PANEL : 0}
                onSelect={select}
                onOpenGroup={openGroup}
              />
              <Legend kinds={legendKinds} mode={!bubbled ? "detailed" : person ? "person" : "groups"} className="absolute bottom-3 left-3 max-w-[calc(100%-5rem)]" />
              <div className={cn("absolute bottom-3 flex flex-col rounded-full bg-card shadow-float", panel ? "right-[21.75rem]" : "right-3")}>
                <Button size="icon" variant="ghost" aria-label="Zoom in" onClick={() => canvas.current?.zoomBy(1.5)}>
                  <PlusIcon />
                </Button>
                <Button size="icon" variant="ghost" aria-label="Zoom out" onClick={() => canvas.current?.zoomBy(1 / 1.5)}>
                  <MinusIcon />
                </Button>
                <Button size="icon" variant="ghost" aria-label="Show everything" onClick={() => canvas.current?.fit()}>
                  <MaximizeIcon />
                </Button>
              </div>
            </>
          ) : (
            <div className="h-full overflow-y-auto">
              <ListView network={network} group={group} bright={matched} onSelect={select} onGroup={openGroup} className={cn(group && "pt-14", panel && "pr-[22rem] xl:grid-cols-2")} />
            </div>
          )}
          {group && (
            <Button variant="outline" className="absolute top-3 left-3 bg-card shadow-float dark:bg-card" onClick={() => openGroup(null)}>
              <ArrowLeftIcon data-icon="inline-start" />
              All groups
            </Button>
          )}
          {panel && (
            <aside aria-label="Details" className="absolute inset-y-3 right-3 flex w-80 animate-in flex-col overflow-hidden rounded-2xl bg-card shadow-float duration-300 fade-in-0 slide-in-from-right-4 dark:bg-popover">
              <div className="flex items-start gap-2 px-5 pt-4 pb-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold text-balance">{title}</h2>
                  {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
                </div>
                <Button size="icon-sm" variant="ghost" className="-mr-2" aria-label="Close" onClick={close}>
                  <XIcon />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-5">{details}</div>
            </aside>
          )}
        </div>

        {/* On a phone a group's details sit under its map; people and companies open in a drawer. */}
        {!wide && group && (
          <section aria-label="Details" className="space-y-4 rounded-3xl bg-card px-3 py-5 shadow-card">
            <div className="px-2">
              <h2 className="text-lg font-semibold">{group.name}</h2>
              <p className="text-sm text-muted-foreground">{countOf(group.people.length)}</p>
            </div>
            <GroupDetails key={group.id} group={group} network={network} onSelect={select} />
          </section>
        )}
        {!wide && (
          <Drawer open={selected !== null} onOpenChange={(open) => !open && select(null)}>
            <DrawerContent className="max-h-[80dvh]">
              <DrawerHeader className="px-5 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
                <DrawerTitle>{title}</DrawerTitle>
                <DrawerDescription>{subtitle}</DrawerDescription>
              </DrawerHeader>
              <div className="overflow-y-auto px-3 pb-6">{selected && details}</div>
            </DrawerContent>
          </Drawer>
        )}
      </div>
    </div>
  );
}
