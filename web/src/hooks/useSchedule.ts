import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useMemo } from "react";
import { spaceServiceClient } from "@/connect";
import { getLocalMonthTimestampRange } from "@/lib/calendar-utils";
import type { ScheduleEvent } from "@/types/proto/api/space_service_pb";

export type Draft = Pick<ScheduleEvent, "title" | "description" | "location" | "startTime" | "endTime" | "timeZone" | "weeklyCount">;
export type ScheduleChange =
  | { action: "CREATE"; event: Draft }
  | { action: "APPROVE" | "REJECT" | "CANCEL" | "EDIT"; target: ScheduleEvent; event?: Draft; reviewNote?: string };

export function groupOccurrences(events: ScheduleEvent[], month: string) {
  const range = getLocalMonthTimestampRange(month);
  const days = new Map<string, { event: ScheduleEvent; start: number; end: number }[]>();
  if (!range) return days;
  for (const event of events) {
    const duration = Date.parse(event.endTime) - Date.parse(event.startTime);
    for (const value of event.occurrenceStarts) {
      const start = Date.parse(value),
        end = start + duration;
      for (
        let day = dayjs(Math.max(start, range.startTimestamp * 1000)).startOf("day");
        day.valueOf() < Math.min(end, range.endTimestamp * 1000);
        day = day.add(1, "day")
      ) {
        const key = day.format("YYYY-MM-DD");
        const items = days.get(key) ?? [];
        items.push({ event, start, end });
        days.set(key, items);
      }
    }
  }
  for (const items of days.values()) items.sort((a, b) => a.start - b.start);
  return days;
}

export function useSchedule(viewer: string, parent: string, month: string, admin: boolean) {
  const client = useQueryClient();
  const key = ["schedule", viewer, parent] as const;
  const range = getLocalMonthTimestampRange(month);
  const shared = { enabled: Boolean(parent && viewer), gcTime: 0, refetchInterval: 30000, retry: false } as const;
  const published = useQuery({
    ...shared,
    queryKey: [...key, month],
    enabled: shared.enabled && !!range,
    queryFn: ({ signal }) =>
      spaceServiceClient.listScheduleEvents(
        {
          parent,
          startTime: new Date((range?.startTimestamp ?? 0) * 1000).toISOString(),
          endTime: new Date((range?.endTimestamp ?? 0) * 1000).toISOString(),
        },
        { signal },
      ),
  });
  const queue = useQuery({
    ...shared,
    queryKey: [...key, "queue", admin],
    queryFn: ({ signal }) => spaceServiceClient.listScheduleEvents({ parent, submissions: true }, { signal }),
  });
  const reminder = useMutation({
    mutationFn: ({ event, minutes }: { event: ScheduleEvent; minutes: number }) =>
      spaceServiceClient.setScheduleReminder({ parent, uid: event.uid, version: event.version, minutes }),
    onSettled: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: ["schedule-notices"] })]);
    },
  });
  const change = useMutation({
    mutationFn: (change: ScheduleChange) =>
      change.action === "CREATE"
        ? spaceServiceClient.createScheduleEvent({ parent, event: change.event })
        : spaceServiceClient.updateScheduleEvent({
            parent,
            uid: change.target.uid,
            version: change.target.version,
            action: change.action,
            event: change.event,
            reviewNote: change.reviewNote,
          }),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const days = useMemo(
    () => groupOccurrences(published.isError ? [] : (published.data?.events ?? []), month),
    [published.isError, published.data, month],
  );
  return {
    parent,
    viewer,
    days,
    submissions: queue.isError ? [] : (queue.data?.events ?? []),
    reminder,
    change,
    error: published.isError || queue.isError,
    loading: published.isLoading || queue.isLoading,
  };
}
