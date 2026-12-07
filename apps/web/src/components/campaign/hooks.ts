"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { CampaignDto, Network, PositionDto } from "@opencall/shared";
import { get } from "@/lib/api";

export function useCampaign(network: Network, id: string, initial?: CampaignDto | null) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["campaign", network, id],
    queryFn: () => get<CampaignDto>(network, `/campaigns/${id}`),
    initialData: initial ?? undefined,
    refetchInterval: 15_000,
  });

  // Live invalidation hints; polling above remains the fallback and the source of truth.
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const source = new EventSource(`/api/v1/${network}/events?campaignId=${id}`);
    source.addEventListener("invalidate", () => {
      void queryClient.invalidateQueries({ queryKey: ["campaign", network, id] });
      void queryClient.invalidateQueries({ queryKey: ["position", network, id] });
      void queryClient.invalidateQueries({ queryKey: ["history", network, id] });
    });
    source.onerror = () => source.close();
    return () => source.close();
  }, [network, id, queryClient]);
  return query;
}

export function usePosition(network: Network, id: string, wallet: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["position", network, id, wallet],
    queryFn: () => get<PositionDto>(network, `/campaigns/${id}/position?wallet=${wallet}`),
    enabled: !!wallet && enabled,
    refetchInterval: 20_000,
  });
}

export interface HistoryDto {
  samples: { at: string; priceBps: number; slot: number }[];
  method: string;
  events: {
    signature: string;
    type: string;
    actor: string;
    detail: string | null;
    inputRaw: string | null;
    outputRaw: string | null;
    collateralRaw: string | null;
    slot: number;
    blockTime: string | null;
    finality: string;
    attributed: boolean;
  }[];
  coverage: { lastIndexedAt: string | null; gaps: number };
}

export function useHistory(network: Network, id: string, enabled = true) {
  return useQuery({
    queryKey: ["history", network, id],
    queryFn: () => get<HistoryDto>(network, `/campaigns/${id}/history`),
    enabled,
    refetchInterval: 30_000,
  });
}
