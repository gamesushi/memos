import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceServiceClient } from "@/connect";
import { showErrorToast } from "@/lib/toast";

export type Sharing = "PRIVATE" | "SUMMARY" | "DETAILS";

export function useFanProfile(viewer: string, parent: string, user: string, zh: boolean) {
  const client = useQueryClient();
  const base = ["schedule", viewer, parent, "profile"];
  const query = useQuery({
    queryKey: [...base, user],
    enabled: !!viewer && !!parent,
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
    queryFn: ({ signal }) => spaceServiceClient.getFanProfile({ parent, user }, { signal }),
  });
  const change = useMutation({
    mutationFn: (visibility: Sharing) => spaceServiceClient.setFanProfileSharing({ parent, visibility }),
    onSuccess: () => client.invalidateQueries({ queryKey: base }),
    onError: () => showErrorToast(zh ? "足迹展示设置未能保存，请重试。" : "Could not save profile sharing. Try again."),
  });
  return { query, change };
}
