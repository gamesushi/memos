import { Button, Dialog, Input, Textarea } from "@usememos/ui";
import dayjs from "dayjs";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Draft, ScheduleChange, useSchedule } from "@/hooks/useSchedule";
import type { ScheduleEvent } from "@/types/proto/api/space_service_pb";
import { useTranslate } from "@/utils/i18n";

import { ReminderControl } from "./ReminderControl";

const en = {
  schedule: "Space schedule",
  newEvent: "New event",
  submit: "Submit for review",
  publish: "Publish",
  queue: "Review",
  mine: "My submissions",
  empty: "No events this month",
  none: "No submissions",
  title: "Title",
  location: "Location",
  start: "Start",
  end: "End",
  weeks: "Weekly occurrences (1 for a single event)",
  details: "Details",
  approve: "Approve",
  reject: "Reject",
  reason: "Reason for rejection",
  pending: "Pending",
  rejected: "Rejected",
  edit: "Edit",
  cancel: "Cancel event",
  series: "Changes apply to the entire series.",
  failed: "Could not save. Check the times and reload if the event changed.",
  invalid: "End must be after start.",
  loadError: "Could not load the schedule",
  back: "Back",
  confirm: "Confirm cancellation",
  weekly: "Weekly",
  zone: "Local time",
  save: "Save",
  all: "Whole month",
  copy: "Revise and resubmit",
};
const zh: typeof en = {
  schedule: "群日程",
  newEvent: "新建日程",
  submit: "提交审核",
  publish: "发布",
  queue: "投稿审核",
  mine: "我的投稿",
  empty: "本月暂无日程",
  none: "暂无投稿",
  title: "标题",
  location: "地点",
  start: "开始时间",
  end: "结束时间",
  weeks: "每周重复次数（含首次，填 1 表示不重复）",
  details: "活动说明",
  approve: "通过并发布",
  reject: "驳回",
  reason: "驳回原因",
  pending: "待审核",
  rejected: "已驳回",
  edit: "编辑",
  cancel: "取消日程",
  series: "编辑或取消将影响整组重复日程。",
  failed: "保存失败，请检查时间。如日程已变更，请重新打开。",
  invalid: "结束时间必须晚于开始时间。",
  loadError: "加载日程失败",
  back: "返回",
  confirm: "确认取消日程",
  weekly: "每周",
  zone: "本地时间",
  save: "保存",
  all: "查看整月",
  copy: "修改后重新投稿",
};

type Props = { data: ReturnType<typeof useSchedule>; admin: boolean; date: string; month: string };
type Screen = "list" | "queue" | "form" | "reject" | "cancel";

export function Schedule({ data, admin, date, month }: Props) {
  const { i18n } = useTranslation();
  const t = useTranslate();
  const l = i18n.language?.startsWith("zh") ? zh : en;
  const [screen, setScreen] = useState<Screen>();
  const [selected, setSelected] = useState<ScheduleEvent>();
  const [all, setAll] = useState(false);
  const [error, setError] = useState("");
  const { change, days, submissions } = data;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const editing = selected?.state === "PUBLISHED";
  const busy = change.isPending;
  const open = (next?: Screen, target?: ScheduleEvent) => {
    if (busy) return;
    setSelected(target);
    setError("");
    setScreen(next);
  };
  const save = async (input: ScheduleChange) => {
    setError("");
    try {
      const result = await change.mutateAsync(input);
      setSelected(undefined);
      setAll(true);
      setScreen(result.state === "PENDING" || result.state === "REJECTED" ? "queue" : "list");
    } catch {
      setError(l.failed);
    }
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? "").trim();
    if (screen === "reject" && selected) {
      void save({ action: "REJECT", target: selected, reviewNote: value("reason") });
      return;
    }
    const start = new Date(value("start")),
      end = new Date(value("end"));
    if (!(start < end)) {
      setError(l.invalid);
      return;
    }
    const event: Draft = {
      title: value("title"),
      description: value("details"),
      location: value("location"),
      weeklyCount: Number(value("weeks")),
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      timeZone: selected?.timeZone || zone,
    };
    void save(editing && selected ? { action: "EDIT", target: selected, event } : { action: "CREATE", event });
  };
  const start = selected ? dayjs(selected.startTime).format("YYYY-MM-DDTHH:mm") : date + "T09:00";
  const end = selected ? dayjs(selected.endTime).format("YYYY-MM-DDTHH:mm") : date + "T10:00";
  const visible = [...days.entries()].filter(([day]) => all || day === date).sort(([a], [b]) => a.localeCompare(b));
  const review = screen === "queue";
  const seen = new Set<string>();
  const rows = review
    ? submissions.map((event) => ({ event, start: Date.parse(event.startTime), end: Date.parse(event.endTime), key: event.uid }))
    : visible
        .flatMap(([day, items]) => items.map((item) => ({ ...item, key: day + item.event.uid + item.start })))
        .filter(({ event, start }) => {
          const occurrence = event.uid + ":" + start;
          if (seen.has(occurrence)) return false;
          seen.add(occurrence);
          return true;
        });
  const pending = submissions.filter((e) => e.state === "PENDING").length;
  const time = (ts: number) => new Date(ts).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setAll(false);
          open("list");
        }}
      >
        {l.schedule} · {date.slice(5)} ({days.get(date)?.length ?? 0})
      </Button>
      <Button variant="ghost" size="sm" onClick={() => open("queue")}>
        {admin ? l.queue : l.mine} ({pending})
      </Button>
      <Button variant="primary" size="sm" onClick={() => open("form")}>
        {admin ? l.newEvent : l.submit}
      </Button>
      {data.error && (
        <span role="alert" className="mu-caption text-mu-danger">
          {l.loadError}
        </span>
      )}
      <Dialog.Root
        open={!!screen}
        onOpenChange={(v) => {
          if (!v) open();
        }}
      >
        <Dialog.Popup closeLabel={t("common.close")}>
          <div className="flex flex-col gap-3 max-h-[75dvh] overflow-y-auto">
            <Dialog.Title>
              {review
                ? admin
                  ? l.queue
                  : l.mine
                : screen === "form"
                  ? editing
                    ? l.edit
                    : l.newEvent
                  : screen === "reject"
                    ? l.reject
                    : screen === "cancel"
                      ? l.cancel
                      : l.schedule}
            </Dialog.Title>
            <Dialog.Description>
              {l.zone} · {zone}
            </Dialog.Description>
            {error && <p role="alert">{error}</p>}
            {screen === "form" && (
              <form className="flex flex-col gap-3" onSubmit={submit}>
                <label>
                  {l.title}
                  <Input name="title" required maxLength={200} defaultValue={selected?.title} />
                </label>
                <label>
                  {l.location}
                  <Input name="location" maxLength={300} defaultValue={selected?.location} />
                </label>
                <label>
                  {l.start}
                  <Input name="start" type="datetime-local" required defaultValue={start} />
                </label>
                <label>
                  {l.end}
                  <Input name="end" type="datetime-local" required defaultValue={end} />
                </label>
                <label>
                  {l.weeks}
                  <Input name="weeks" type="number" required min={1} max={52} defaultValue={selected?.weeklyCount ?? 1} />
                </label>
                <label>
                  {l.details}
                  <Textarea name="details" maxLength={8000} defaultValue={selected?.description} />
                </label>
                {editing && selected.weeklyCount > 1 && (
                  <p>
                    {l.series} {selected.timeZone}
                  </p>
                )}
                <Button type="submit" variant="primary" disabled={busy}>
                  {editing ? l.save : admin ? l.publish : l.submit}
                </Button>
              </form>
            )}
            {screen === "reject" && selected && (
              <form className="flex flex-col gap-3" onSubmit={submit}>
                <strong>{selected.title}</strong>
                <label>
                  {l.reason}
                  <Textarea name="reason" required maxLength={500} />
                </label>
                <Button type="submit" disabled={busy}>
                  {l.reject}
                </Button>
              </form>
            )}
            {screen === "cancel" && selected && (
              <>
                <strong>{selected.title}</strong>
                <p>{time(Date.parse(selected.startTime))}</p>
                {selected.weeklyCount > 1 && <p>{l.series}</p>}
                <Button disabled={busy} onClick={() => void save({ action: "CANCEL", target: selected })}>
                  {l.confirm}
                </Button>
              </>
            )}
            {(review || screen === "list") && (
              <>
                {!review && (
                  <div className="flex items-center justify-between">
                    <strong>{all ? month : date}</strong>
                    <Button variant="ghost" onClick={() => setAll(!all)}>
                      {all ? date : l.all}
                    </Button>
                  </div>
                )}
                {!data.loading && !data.error && !rows.length && <p>{review ? l.none : all ? l.empty : date + " · 0"}</p>}
                {rows.map(({ event, start, end, key }) => (
                  <article key={key} className="flex flex-col gap-2 border-t border-mu-line py-3 break-words">
                    <strong>{event.title}</strong>
                    <p className="mu-caption">
                      {time(start)} – {time(end)}
                    </p>
                    {event.weeklyCount > 1 && (
                      <p>
                        {l.weekly} × {event.weeklyCount} · {event.timeZone}
                      </p>
                    )}
                    {event.location && <p>{event.location}</p>}
                    {event.description && <p className="whitespace-pre-wrap">{event.description}</p>}
                    <p className="mu-caption text-mu-text-secondary">
                      {event.creator.replace(/^users\//, "@")} {review && (event.state === "PENDING" ? l.pending : l.rejected)}
                    </p>
                    {event.reviewNote && <p>{event.reviewNote}</p>}
                    {!review && (
                      <ReminderControl key={event.uid + ":" + event.reminderMinutes} event={event} reminder={data.reminder} zh={l === zh} />
                    )}
                    <div className="flex flex-wrap gap-2">
                      {admin && event.state === "PENDING" && (
                        <>
                          <Button variant="primary" disabled={busy} onClick={() => void save({ action: "APPROVE", target: event })}>
                            {l.approve}
                          </Button>
                          <Button disabled={busy} onClick={() => open("reject", event)}>
                            {l.reject}
                          </Button>
                        </>
                      )}
                      {admin && !review && (
                        <>
                          <Button onClick={() => open("form", event)}>{l.edit}</Button>
                          <Button variant="ghost" onClick={() => open("cancel", event)}>
                            {l.cancel}
                          </Button>
                        </>
                      )}
                      {!admin && event.state === "REJECTED" && <Button onClick={() => open("form", event)}>{l.copy}</Button>}
                    </div>
                  </article>
                ))}
              </>
            )}
            {selected && (
              <Button variant="ghost" disabled={busy} onClick={() => open(selected.state === "PUBLISHED" ? "list" : "queue")}>
                {l.back}
              </Button>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Root>
    </div>
  );
}
