import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceServiceClient } from "@/connect";
import { noticeKey } from "@/hooks/useScheduleNotices";
import type { FanLocale } from "@/lib/fan-locale";
import { socialCopy } from "@/lib/fan-social";
import { showErrorToast } from "@/lib/toast";

export function useReserveMeetup(parent: string) {
  return useMutation({
    networkMode: "always",
    gcTime: 0,
    retry: false,
    mutationFn: async ({ place, meetingTime }: { place: string; meetingTime: string }) =>
      (await spaceServiceClient.reserveFanMeetup({ parent, place, meetingTime })).uid,
  });
}

type Action = "APPLY" | "WITHDRAW" | "APPROVE" | "DECLINE" | "CLOSE" | "REOPEN";
export function useFanMeetup(viewer: string, parent: string, uid: string, lang: FanLocale) {
  const client = useQueryClient();
  const queryKey = ["fanMeetup", viewer, parent, uid];
  const query = useQuery({
    queryKey,
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
    queryFn: ({ signal }) => spaceServiceClient.getFanMeetup({ parent, uid }, { signal }),
  });
  const action = useMutation({
    mutationFn: ({ action, user }: { action: Action; user?: string }) => spaceServiceClient.updateFanMeetup({ parent, uid, action, user }),
    onError: () => showErrorToast(socialCopy[lang].error),
    onSettled: async () => {
      await Promise.all([client.invalidateQueries({ queryKey }), client.invalidateQueries({ queryKey: noticeKey })]);
    },
  });
  return { query, action };
}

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
    mutationFn: ({ introduction, artists }: { introduction: string; artists: string[] }) =>
      spaceServiceClient.setFanCard({ parent, introduction, artists }),
    onError: () => showErrorToast(socialCopy[lang].error),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  return { query, save };
}
