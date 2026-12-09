import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PastJob } from "@/lib/connections";
import type { ConnectedPerson } from "@/lib/contacts/connections";
import { openJson } from "@/lib/crypto/envelope";
import { getUserDataKey } from "@/lib/crypto/user-key";
import { MAX_GRAPH_PEOPLE } from "@/lib/graph";
import { sameWorld } from "@/lib/similarity";
import { fromBytea } from "@/lib/supabase/bytea";
import type { Database } from "@/lib/supabase/database.types";
import { allPages } from "@/lib/supabase/pages";

type Supabase = SupabaseClient<Database>;

export type SimilarPerson = { person: ConnectedPerson; reasons: string[] };

/**
 * The people most like one person: same or related industry, or the same topics,
 * at any role. Worked out from the whole network on each visit, so it's never out
 * of date. Row-level security limits every read to the user's own data.
 */
export async function loadSimilarPeople(supabase: Supabase, userId: string, contactId: string, { exclude = [], limit = 5 }: { exclude?: string[]; limit?: number } = {}): Promise<SimilarPerson[]> {
  const [contacts, companies] = await Promise.all([
    allPages(
      (from, to) =>
        supabase
          .from("contacts")
          .select("id, full_name, title, company_id, industry_override, past_positions, topics_enc, last_contacted_at, created_at")
          .order("created_at", { ascending: false })
          .range(from, to),
      MAX_GRAPH_PEOPLE,
    ),
    allPages((from, to) => supabase.from("companies").select("id, name, industry").order("name").range(from, to), 5000),
  ]);
  if (!contacts.some((c) => c.id === contactId)) return [];

  const dek = contacts.some((c) => c.topics_enc) ? await getUserDataKey(userId) : null;
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const world = sameWorld(
    contacts.map((c) => ({
      id: c.id,
      name: c.full_name,
      companyId: c.company_id,
      industry: c.industry_override ?? (c.company_id ? (companyById.get(c.company_id)?.industry ?? null) : null),
      pastCompanies: (Array.isArray(c.past_positions) ? (c.past_positions as PastJob[]) : []).flatMap((j) => (j.company?.trim() ? [j.company.trim()] : [])),
      topics: dek && c.topics_enc ? openJson<string[]>(dek, fromBytea(c.topics_enc), { userId, table: "contacts", column: "topics_enc", rowId: c.id }) : [],
      lastContact: c.last_contacted_at ?? c.created_at,
    })),
    companies,
  );

  const byId = new Map(contacts.map((c) => [c.id, c]));
  return world.matchesFor(contactId, { limit, exclude }).map((m) => {
    const c = byId.get(m.id)!;
    const company = c.company_id ? companyById.get(c.company_id)?.name : null;
    return { person: { id: c.id, name: c.full_name, subtitle: [c.title, company].filter(Boolean).join(" · ") || null }, reasons: m.reasons };
  });
}
