import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceServiceClient } from "@/connect";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { showErrorToast } from "@/lib/toast";

export type Sharing = "PRIVATE" | "SUMMARY" | "DETAILS";

export function useFanProfile(viewer: string, parent: string, user: string, lang: FanLocale) {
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
    onError: () => showErrorToast(fanCopy[lang].sharingError),
  });
  return { query, change };
}
