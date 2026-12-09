import Link from "next/link";
import { UsersIcon } from "lucide-react";
import { PersonAvatar } from "@/components/contacts/person-avatar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SimilarPerson } from "@/lib/contacts/similar";

/** People in the same world as this person, each with what they have in common. */
export function SimilarCard({ contactId, name, people, canMatch }: { contactId: string; name: string; people: SimilarPerson[]; canMatch: boolean }) {
  const first = name.split(/\s+/)[0];
  if (people.length === 0 && canMatch) return null;
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <UsersIcon className="size-4 text-brand" /> Similar people
        </CardTitle>
        <CardDescription>Same industry or topics as {first}, in any role.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {people.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add {first}&apos;s industry or topics to see who&apos;s similar.</p>
        ) : (
          <>
            <ul aria-label={`People similar to ${first}`}>
              {people.map(({ person, reasons }) => (
                <li key={person.id}>
                  <Link href={`/contacts/${person.id}`} className="flex items-center gap-3 rounded-xl py-1.5">
                    <PersonAvatar name={person.name} className="size-8 text-xs" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{person.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{person.subtitle ?? "—"}</span>
                      <span className="block truncate text-xs text-brand">{reasons.slice(0, 2).join(" · ")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={`/graph?focus=${contactId}`} className="block text-xs font-medium text-brand hover:underline">
              See them on the graph
            </Link>
          </>
        )}
      </CardContent>
    </Card>
  );
}
