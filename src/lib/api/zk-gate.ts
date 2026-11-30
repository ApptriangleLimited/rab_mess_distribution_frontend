import { apiJson } from "@/lib/api/client";

export type ZkGateStatus =
  | "accepted"
  | "already_accepted"
  | "not_allowed"
  | "rfid_not_found";

export type ZkGateRow = {
  name: string;
  rab_id: string;
  rfid?: string;
  punched_at: string;
  allowed: boolean;
  status?: ZkGateStatus;
  shift_id?: string;
  shift_name?: string;
};

export type ZkGateSnapshot = {
  reachable: boolean;
  host: string;
  port: number;
  error: string;
  syncing: boolean;
  enrolled: number;
  removed: number;
  skipped: number;
  last_sync: string | null;
  date: string;
  rows: ZkGateRow[];
  started?: boolean;
};

export function fetchZkGate() {
  return apiJson<ZkGateSnapshot>("/api/v1/zk/gate");
}

export function fetchZkDisplay() {
  return apiJson<ZkGateSnapshot>("/api/v1/zk/display", { cache: "no-store" });
}

export function fetchHazzDisplay() {
  return apiJson<ZkGateSnapshot>("/api/v1/zk/hazz-camp/display", { cache: "no-store" });
}

export function fetchZkPunches(dateFrom: string, dateTo: string) {
  const search = new URLSearchParams({ date_from: dateFrom, date_to: dateTo });
  return apiJson<{ rows: (ZkGateRow & { mess?: string })[] }>(
    `/api/v1/zk/punches?${search}`,
  );
}

export function syncZkGate() {
  return apiJson<ZkGateSnapshot>("/api/v1/zk/sync", { method: "POST" });
}
