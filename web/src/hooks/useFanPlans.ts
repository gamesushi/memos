import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceServiceClient } from "@/connect";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { showErrorToast } from "@/lib/toast";

type Choice = { artist: string; choice: "FOLLOW" | "" } | { uid: string; choice: "INTERESTED" | "TICKETED" | "GOING" | "ATTENDED" | "" };

export function useFanPlans(viewer: string, parent: string, enabled: boolean, lang: FanLocale) {
  const client = useQueryClient();
  const key = ["fanPlans", viewer, parent];
  const plans = useQuery({
    queryKey: key,
    enabled: enabled && !!viewer && !!parent,
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => spaceServiceClient.getFanPlans({ parent }, { signal }),
  });
  const change = useMutation({
    mutationFn: (item: Choice) =>
      spaceServiceClient.setFanPlan({
        parent,
        choice: item.choice,
        target: "artist" in item ? { case: "artist", value: item.artist } : { case: "eventUid", value: item.uid },
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["schedule", viewer, parent, "recommended"] }),
      ]);
    },
    onError: () => showErrorToast(fanCopy[lang].planError),
  });
  return {
    artists: plans.isError ? [] : (plans.data?.artists ?? []),
    attendance: plans.isError ? {} : (plans.data?.attendance ?? {}),
    ready: plans.isSuccess,
    error: plans.isError,
    busy: change.isPending,
    save: change.mutate,
    retry: plans.refetch,
  };
}

export type FanPlans = ReturnType<typeof useFanPlans>;

export function useRecommendations(viewer: string, parent: string) {
  return useQuery({
    queryKey: ["schedule", viewer, parent, "recommended"],
    enabled: !!viewer && !!parent,
    retry: false,
    gcTime: 0,
    refetchInterval: 120000,
    queryFn: ({ signal }) => spaceServiceClient.listScheduleCatalog({ parent, view: "RECOMMENDED" }, { signal }),
  });
}

export function useUpcomingEvents(viewer: string, parent: string, enabled: boolean) {
  return useFanDates(viewer, parent, enabled, false);
}

export function useFanDates(viewer: string, parent: string, enabled: boolean, past: boolean) {
  return useQuery({
    queryKey: ["schedule", viewer, parent, past ? "recent" : "upcoming"],
    enabled,
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
    queryFn: async ({ signal }) => {
      const now = Date.now();
      const result = await spaceServiceClient.listScheduleEvents(
        {
          parent,
          startTime: new Date(past ? now - 90 * 86400000 : now).toISOString(),
          endTime: new Date(past ? now : now + 90 * 86400000).toISOString(),
        },
        { signal },
      );
      return result.events
        .flatMap((event) =>
          event.occurrenceStarts.map((start) => ({
            event,
            start,
            end: Date.parse(start) + (Date.parse(event.endTime) - Date.parse(event.startTime)),
          })),
        )
        .sort((a, b) => (past ? -1 : 1) * (Date.parse(a.start) - Date.parse(b.start)));
    },
  });
}
