"use client";

import { useState } from "react";
import { UsersIcon, WaypointsIcon } from "lucide-react";
import { PersonAvatar } from "@/components/contacts/person-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { BigPicture } from "@/lib/overview";
import { cn } from "@/lib/utils";

const FIRST = 4;
const ROW = "flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-accent";

/** A card with the first few rows and a button for the rest. */
function Ranking<T>({ icon: Icon, title, description, items, noun, row }: { icon: typeof UsersIcon; title: string; description: string; items: T[]; noun: string; row: (item: T) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <Card className="gap-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4 text-brand" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="px-3">
        <ol aria-label={title}>{(all ? items : items.slice(0, FIRST)).map(row)}</ol>
        {items.length > FIRST && (
          <Button size="sm" variant="ghost" className="mt-1 text-muted-foreground" onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer" : `Show all ${items.length} ${noun}`}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/** The top of the graph page: the network in words, its strongest groups, and the people who link them. */
export function OverviewCards({ picture, nameOf, onGroup, onPerson }: { picture: BigPicture; nameOf: (id: string) => string; onGroup: (id: string) => void; onPerson: (id: string) => void }) {
  const { groups, connectors, overview } = picture;
  const largest = Math.max(1, ...groups.map((g) => g.people.length));
  return (
    <div className={cn("grid items-start gap-4", groups.length > 0 && (connectors.length > 0 ? "md:grid-cols-2 lg:grid-cols-[1.25fr_1fr_1fr]" : "md:grid-cols-2"))}>
      <section aria-label="Overview" className={cn("space-y-3 px-1 text-pretty lg:py-3 lg:pr-4", groups.length > 0 && connectors.length > 0 && "md:col-span-2 lg:col-span-1")}>
        {overview.map((parts, i) => (
          <p key={i} className={cn("leading-relaxed", i === 0 ? "text-lg font-medium sm:text-xl sm:leading-relaxed" : "text-muted-foreground")}>
            {parts.map((part, j) =>
              typeof part === "string" ? (
                part
              ) : (
                // A link rather than a button, so a long name wraps like the text around it.
                <a
                  key={j}
                  href={"group" in part ? `?group=${part.group}` : `?focus=${part.person}`}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                    e.preventDefault();
                    if ("group" in part) onGroup(part.group);
                    else onPerson(part.person);
                  }}
                  className="font-semibold text-brand underline-offset-4 hover:underline"
                >
                  {part.text}
                </a>
              ),
            )}
          </p>
        ))}
      </section>
      {groups.length > 0 && (
        <Ranking
          icon={UsersIcon}
          title="Strong areas"
          description="By size, and who you've been in touch with in the last 3 months."
          noun="groups"
          items={groups}
          row={(g) => (
            <li key={g.id}>
              <button type="button" onClick={() => onGroup(g.id)} className={ROW}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{g.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{g.inTouch > 0 ? `In touch with ${g.inTouch}` : "Not in touch lately"}</span>
                </span>
                <span className="flex w-24 shrink-0 items-center gap-2" aria-hidden>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full bg-[#e0563a] dark:bg-[#ec7350]" style={{ width: `${(g.people.length / largest) * 100}%` }} />
                  </span>
                  <span className="w-7 text-right text-sm text-muted-foreground tabular-nums">{g.people.length}</span>
                </span>
                <span className="sr-only">{g.people.length} people</span>
              </button>
            </li>
          )}
        />
      )}
      {connectors.length > 0 && (
        <Ranking
          icon={WaypointsIcon}
          title="Connectors"
          description="People who link your groups to each other."
          noun="connectors"
          items={connectors}
          row={(c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onPerson(c.id)} className={ROW}>
                <PersonAvatar name={nameOf(c.id)} className="size-9" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{nameOf(c.id)}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    Links {c.groups.length} groups · {c.reasons[0]}
                  </span>
                </span>
              </button>
            </li>
          )}
        />
      )}
    </div>
  );
}
