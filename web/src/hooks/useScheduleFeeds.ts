import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceServiceClient } from "@/connect";
import { showErrorToast } from "@/lib/toast";

export function useScheduleFeeds(viewer: string, parent: string, zh: boolean) {
  const toggle = useToggleScheduleFeed(viewer, parent, zh);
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

export function useToggleScheduleFeed(viewer: string, parent: string, zh: boolean) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ source, enabled }: { source: string; enabled: boolean }) =>
      spaceServiceClient.setScheduleFeed({ parent, source, enabled }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["scheduleFeeds", viewer, parent] }),
        client.invalidateQueries({ queryKey: ["scheduleCatalog", viewer, parent] }),
      ]),
    onError: () => showErrorToast(zh ? "无法更改来源，请检查群管理权限。" : "Could not update this source. Check your space permissions."),
  });
}
