import { Suspense } from "react";
import TagsPageClient from "@/app/(app)/daily/tags/tags-client";
import { AdminTabs } from "@/components/layout/ration-tabs";
import { Skeleton } from "@/components/ui/skeleton";

export default function AdminDailyRrPage() {
  return (
    <Suspense
      fallback={
        <div className="page-pane">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-40 w-full" />
        </div>
      }
    >
      <TagsPageClient
        headerTabs={<AdminTabs />}
        unlockPast
        printBase="/admin/daily-rr/print"
        memberBack="/admin/daily-rr"
      />
    </Suspense>
  );
}
