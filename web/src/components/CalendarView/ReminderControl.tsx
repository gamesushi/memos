import { Button, Input } from "@usememos/ui";
import { useState } from "react";
import type { useSchedule } from "@/hooks/useSchedule";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import type { ScheduleEvent } from "@/types/proto/api/space_service_pb";

export function ReminderControl({
  event,
  reminder,
  lang,
}: {
  event: ScheduleEvent;
  reminder: ReturnType<typeof useSchedule>["reminder"];
  lang: FanLocale;
}) {
  const [minutes, setMinutes] = useState(String(event.reminderMinutes || 10));
  const saved = event.reminderMinutes;
  const pending = reminder.isPending;
  const mine = reminder.variables?.event.uid === event.uid;
  const update = (value: number) => reminder.mutate({ event, minutes: value });
  const label = saved ? fanCopy[lang].remind(saved) : fanCopy[lang].setReminder;
  return (
    <details className="mu-caption">
      <summary className="cursor-pointer border border-transparent rounded-sm text-mu-text-secondary mu-focus">{label}</summary>
      <form
        className="mt-2 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          update(Number(minutes));
        }}
      >
        <div className="flex flex-wrap items-center gap-1">
          {[10, 60, 1440].map((v, i) => (
            <Button
              type="button"
              key={v}
              size="sm"
              variant={Number(minutes) === v ? "primary" : "ghost"}
              onClick={() => setMinutes(String(v))}
            >
              {fanCopy[lang].intervals[i]}
            </Button>
          ))}
        </div>
        <label className="flex items-center gap-2">
          {fanCopy[lang].minutes}
          <Input
            className="max-w-24"
            type="number"
            name="minutes"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            min={1}
            max={10080}
            step={1}
            required
          />
        </label>
        <p className="text-mu-text-secondary">{fanCopy[lang].reminderHint}</p>
        <div className="flex gap-1">
          <Button size="sm" type="submit" variant="primary" disabled={pending || Number(minutes) === saved}>
            {fanCopy[lang].saveReminder}
          </Button>
          {saved > 0 && (
            <Button size="sm" type="button" variant="ghost" disabled={pending} onClick={() => update(0)}>
              {fanCopy[lang].disableReminder}
            </Button>
          )}
        </div>
        {mine && reminder.isError && <p role="alert">{fanCopy[lang].reminderError}</p>}
        {mine && reminder.isSuccess && <p role="status">{fanCopy[lang].reminderUpdated}</p>}
      </form>
    </details>
  );
}
