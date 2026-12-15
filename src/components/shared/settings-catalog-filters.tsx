"use client";

import { useMemo } from "react";
import { SearchableSelect } from "@/components/shared/searchable-select";
import { useStoreFields } from "@/hooks/use-store";
import { useT } from "@/i18n/provider";
import {
  rankLabelBn,
  rankOfficialName,
  wingDisplayLabel,
  wingOfficialName,
} from "@/lib/constants";
import {
  listOfficialWings,
  listRanks,
  listWingChildren,
} from "@/lib/store/org-options";
import { cn } from "@/lib/utils";

const ALL = "all";

type CatalogFilterProps = {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  triggerClassName?: string;
  /** Main wings only. Sub-wings and nested units stay off the list. */
  rootsOnly?: boolean;
  /** Show the official wing name, without the short code or branch label. */
  namesOnly?: boolean;
  /** Children of this wing, instead of the main-wing list. */
  parent?: string;
  placeholder?: string;
  clearLabel?: string;
};

function settingsRankLabel(
  rank: string,
  labels?: Record<string, string>,
  labelsBn?: Record<string, string>,
) {
  const official = rankOfficialName(rank, labels);
  const bn = rankLabelBn(rank, labelsBn);
  const showOfficial =
    Boolean(official) && official.toLowerCase() !== rank.toLowerCase();
  const showBn =
    Boolean(bn) &&
    bn.toLowerCase() !== rank.toLowerCase() &&
    bn.toLowerCase() !== official.toLowerCase();
  if (showOfficial && showBn) return `${rank} — ${official} (${bn})`;
  if (showOfficial) return `${rank} — ${official}`;
  if (showBn) return `${rank} (${bn})`;
  return rank;
}

/** Searchable rank filter — options from Settings SRB ranks (serial order). */
export function SettingsRankFilter({
  value,
  onChange,
  className,
  triggerClassName,
}: CatalogFilterProps) {
  const t = useT();
  const state = useStoreFields([
    "ranks",
    "rank_serials",
    "rank_labels",
    "rank_labels_bn",
  ]);
  const ranks = useMemo(
    () => listRanks(),
    [state.ranks, state.rank_serials, state.rank_labels],
  );

  return (
    <div className={cn("min-w-0", className)}>
      <SearchableSelect
        options={ranks}
        value={value === ALL ? "" : value}
        onChange={(next) => onChange(next || ALL)}
        placeholder={t("common.allRank")}
        clearLabel={t("common.allRank")}
        getOptionLabel={(rank) =>
          settingsRankLabel(rank, state.rank_labels, state.rank_labels_bn)
        }
        triggerClassName={triggerClassName}
        contentClassName="w-auto min-w-[16rem]"
        ariaLabel={t("cc.fields.rank")}
      />
    </div>
  );
}

/** Searchable wing filter — options from Settings official wings (serial order). */
export function SettingsWingFilter({
  value,
  onChange,
  className,
  triggerClassName,
  rootsOnly = false,
  namesOnly = false,
  parent,
  placeholder,
  clearLabel,
}: CatalogFilterProps) {
  const t = useT();
  const state = useStoreFields([
    "wings",
    "wing_parent",
    "wing_serials",
    "wing_labels",
  ]);
  const wings = useMemo(
    () =>
      parent
        ? listWingChildren(parent)
        : rootsOnly
          ? listWingChildren(null)
          : listOfficialWings(),
    [
      parent,
      rootsOnly,
      state.wings,
      state.wing_parent,
      state.wing_serials,
      state.wing_labels,
    ],
  );

  return (
    <div className={cn("min-w-0", className)}>
      <SearchableSelect
        options={wings}
        value={value === ALL ? "" : value}
        onChange={(next) => onChange(next || ALL)}
        placeholder={placeholder ?? t("common.allWing")}
        clearLabel={clearLabel ?? t("common.allWing")}
        getOptionLabel={(wing) =>
          namesOnly
            ? wingOfficialName(wing, state.wing_labels)
            : wingDisplayLabel(wing, state.wing_labels)
        }
        triggerClassName={triggerClassName}
        contentClassName="w-auto min-w-[18rem]"
        ariaLabel={placeholder ?? t("cc.fields.wing")}
      />
    </div>
  );
}
