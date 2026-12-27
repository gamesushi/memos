import { Button, Input } from "@usememos/ui";
import { useState } from "react";
import type { useSchedule } from "@/hooks/useSchedule";
import type { ScheduleEvent } from "@/types/proto/api/space_service_pb";

export function ReminderControl({
  event,
  reminder,
  zh,
}: {
  event: ScheduleEvent;
  reminder: ReturnType<typeof useSchedule>["reminder"];
  zh: boolean;
}) {
  const [minutes, setMinutes] = useState(String(event.reminderMinutes || 10));
  const saved = event.reminderMinutes;
  const pending = reminder.isPending;
  const mine = reminder.variables?.event.uid === event.uid;
  const update = (value: number) => reminder.mutate({ event, minutes: value });
  const label = saved ? (zh ? `提前 ${saved} 分钟提醒` : `Remind me ${saved} min before`) : zh ? "设置个人提醒" : "Set a personal reminder";
  return (
    <details className="mu-caption">
      <summary className="cursor-pointer rounded-sm text-mu-text-secondary mu-focus">{label}</summary>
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
              {(zh ? ["10 分钟", "1 小时", "1 天"] : ["10 min", "1 hour", "1 day"])[i]}
            </Button>
          ))}
        </div>
        <label className="flex items-center gap-2">
          {zh ? "提前分钟数" : "Minutes before"}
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
        <p className="text-mu-text-secondary">
          {zh
            ? "仅提醒我，适用于整组日程。已过提醒时间的场次会跳过。"
            : "Only you will be reminded, for the whole series. Past reminder times are skipped."}
        </p>
        <div className="flex gap-1">
          <Button size="sm" type="submit" variant="primary" disabled={pending || Number(minutes) === saved}>
            {zh ? "保存提醒" : "Save reminder"}
          </Button>
          {saved > 0 && (
            <Button size="sm" type="button" variant="ghost" disabled={pending} onClick={() => update(0)}>
              {zh ? "关闭提醒" : "Turn off"}
            </Button>
          )}
        </div>
        {mine && reminder.isError && <p role="alert">{zh ? "保存失败，请刷新日程后重试。" : "Refresh the schedule and retry."}</p>}
        {mine && reminder.isSuccess && <p role="status">{zh ? "提醒已更新" : "Reminder updated"}</p>}
      </form>
    </details>
  );
}
