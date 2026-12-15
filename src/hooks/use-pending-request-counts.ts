"use client";

import { useEffect, useMemo, useState } from "react";
import { useStoreFields } from "@/hooks/use-store";
import { onCcDataChange } from "@/lib/api/cc-events";
import { isCcApiEnabled } from "@/lib/api/mode";
import { isApiFeatureMissing, isLegacyLiveApi } from "@/lib/api/compat";
import { tagRequestCounts } from "@/lib/api/tag-requests";
import {
  pendingRequestCountForHref,
  pendingRequestCounts,
  type PendingRequestCounts,
} from "@/lib/store/tag-requests";

const emptyCounts: PendingRequestCounts = {
  daily: 0,
  ration: 0,
  consume: 0,
  mess: 0,
};

export function usePendingRequestCounts() {
  const { tag_requests } = useStoreFields(["tag_requests"]);
  const apiOn = isCcApiEnabled();
  const [apiCounts, setApiCounts] = useState<PendingRequestCounts>(emptyCounts);
  const [tick, setTick] = useState(0);

  useEffect(() => onCcDataChange(() => setTick((n) => n + 1)), []);

  useEffect(() => {
    if (!apiOn || isLegacyLiveApi() || isApiFeatureMissing("tag-requests")) return;
    let cancelled = false;
    tagRequestCounts()
      .then((data) => {
        if (!cancelled) setApiCounts(data);
      })
      .catch(() => {
        if (!cancelled) setApiCounts(emptyCounts);
      });
    return () => {
      cancelled = true;
    };
  }, [apiOn, tick]);

  const demoCounts = useMemo(() => pendingRequestCounts(tag_requests), [tag_requests]);
  return apiOn ? apiCounts : demoCounts;
}

export function useRequestMenuBadge(href: string): number {
  const counts = usePendingRequestCounts();
  return pendingRequestCountForHref(href, counts);
}
