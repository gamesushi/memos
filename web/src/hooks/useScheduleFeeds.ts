import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceServiceClient } from "@/connect";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { showErrorToast } from "@/lib/toast";

export function useScheduleFeeds(viewer: string, parent: string, lang: FanLocale) {
  const toggle = useToggleScheduleFeed(viewer, parent, lang);
  const key = ["scheduleFeeds", viewer, parent];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => spaceServiceClient.listScheduleFeeds({ parent }, { signal }),
    gcTime: 0,
    retry: false,
    refetchInterval: (query) => (query.state.data?.feeds.some((feed) => feed.status === "QUEUED") ? 5000 : 30000),
  });
  return { query, toggle };
}

export function useToggleScheduleFeed(viewer: string, parent: string, lang: FanLocale) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ source, enabled }: { source: string; enabled: boolean }) =>
      spaceServiceClient.setScheduleFeed({ parent, source, enabled }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["scheduleFeeds", viewer, parent] }),
        client.invalidateQueries({ queryKey: ["scheduleCatalog", viewer, parent] }),
      ]),
    onError: () => showErrorToast(fanCopy[lang].feedError),
  });
}
