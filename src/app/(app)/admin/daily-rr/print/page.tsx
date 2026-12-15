import { Suspense } from "react";
import DailyRegisterPrintClient from "@/app/(app)/daily/tags/print/print-client";
import { Skeleton } from "@/components/ui/skeleton";

export default function AdminDailyRrPrintPage() {
  return (
    <Suspense
      fallback={
        <div className="page-pane">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="mt-4 h-64 w-full" />
        </div>
      }
    >
      <DailyRegisterPrintClient />
    </Suspense>
  );
}
