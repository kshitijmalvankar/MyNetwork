import Link from "next/link";
import type { Metadata } from "next";
import { after } from "next/server";
import { LightbulbIcon, ScanLineIcon, WaypointsIcon } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { GraphExplorer } from "@/components/graph/graph-explorer";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { getProfile, requireUser } from "@/lib/auth/dal";
import { todayIn } from "@/lib/dates";
import { getGraphData, MAX_GRAPH_PEOPLE } from "@/lib/graph";
import { layoutsFor } from "@/lib/group-layout";
import { indexBacklog, indexStale } from "@/lib/knowledge/indexer";
import { bigPicture } from "@/lib/overview";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Graph" };

export default async function GraphPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [data, backlog, profile] = await Promise.all([getGraphData(supabase, user.id), indexBacklog(supabase), getProfile(user.id)]);
  // People added or changed recently get indexed for Ask in the background.
  if (backlog > 0) after(() => indexStale({ userId: user.id, limit: 200 }));

  const picture = bigPicture(data, todayIn(profile?.timezone));

  return (
    <PageContainer className="max-w-[90rem]">
      <PageHeader
        title="Graph"
        description={data.truncated ? `Showing your ${MAX_GRAPH_PEOPLE.toLocaleString("en")} most recently added people.` : "The big picture: your strongest groups, and who links them."}
        actions={
          data.people.length > 0 && (
            <Button variant="outline" asChild>
              <Link href="/insights">
                <LightbulbIcon data-icon="inline-start" />
                Trends in Insights
              </Link>
            </Button>
          )
        }
      />
      {data.people.length === 0 ? (
        <EmptyState icon={WaypointsIcon} title="Your network map appears here" description="People gather into groups by industry, company and event as you add them.">
          <Button asChild>
            <Link href="/scan">
              <ScanLineIcon data-icon="inline-start" />
              Scan cards
            </Link>
          </Button>
        </EmptyState>
      ) : (
        <GraphExplorer data={data} picture={picture} layouts={layoutsFor(picture.groups, picture.loose, picture.connectors)} />
      )}
    </PageContainer>
  );
}
