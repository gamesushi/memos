import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceServiceClient } from "@/connect";
import { showErrorToast } from "@/lib/toast";

type Choice = { artist: string; choice: "FOLLOW" | "" } | { uid: string; choice: "INTERESTED" | "TICKETED" | "GOING" | "ATTENDED" | "" };

export function useFanPlans(viewer: string, parent: string, enabled: boolean, zh: boolean) {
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
    onError: () => showErrorToast(zh ? "未能保存个人计划，请重试。" : "Could not save your plans. Try again."),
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
  return useQuery({
    queryKey: ["schedule", viewer, parent, "upcoming"],
    enabled,
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
    queryFn: async ({ signal }) => {
      const now = Date.now();
      const result = await spaceServiceClient.listScheduleEvents(
        { parent, startTime: new Date(now).toISOString(), endTime: new Date(now + 90 * 86400000).toISOString() },
        { signal },
      );
      return result.events
        .flatMap((event) => event.occurrenceStarts.map((start) => ({ event, start })))
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    },
  });
}
