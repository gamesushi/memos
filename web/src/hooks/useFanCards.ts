import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceServiceClient } from "@/connect";
import type { FanLocale } from "@/lib/fan-locale";
import { socialCopy } from "@/lib/fan-social";
import { showErrorToast } from "@/lib/toast";

export function useFanCards(viewer: string, parent: string, lang: FanLocale) {
  const client = useQueryClient();
  const queryKey = ["fanCards", viewer, parent];
  const query = useQuery({
    queryKey,
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
    queryFn: ({ signal }) => spaceServiceClient.listFanCards({ parent }, { signal }),
  });
  const save = useMutation({
    mutationFn: (card: { introduction: string; artists: string[]; allowFollow: boolean }) =>
      spaceServiceClient.setFanCard({ parent, ...card }),
    onError: () => showErrorToast(socialCopy[lang].error),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  const follow = useMutation({
    mutationFn: (choice: { user: string; follow: boolean }) => spaceServiceClient.setFanFollowing({ parent, ...choice }),
    onError: () => showErrorToast(socialCopy[lang].error),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  return { query, save, follow };
}
