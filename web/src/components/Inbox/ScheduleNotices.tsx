import { Button } from "@usememos/ui";
import dayjs from "dayjs";
import { CameraIcon, ClockIcon, TicketIcon, UsersRoundIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { buildCalendarPath } from "@/components/CalendarView/paths";
import { StarStage } from "@/components/CalendarView/StarStage";
import type { useScheduleNotices } from "@/hooks/useScheduleNotices";
import { type ActivityTab, activityCopy, activityTab, activityTabs } from "@/lib/fan-activity";
import { fanCopy, fanLocale } from "@/lib/fan-locale";
import { buildCollectionPath } from "@/router/routes";
import type { ScheduleNotice } from "@/types/proto/api/space_service_pb";
import { useTranslate } from "@/utils/i18n";

export function ScheduleNotices({ data, visible }: { data: ReturnType<typeof useScheduleNotices>; visible: ScheduleNotice[] }) {
  const { i18n } = useTranslation();
  const t = useTranslate();
  const lang = fanLocale(i18n.language);
  const copy = activityCopy[lang];
  const [tab, setTab] = useState<ActivityTab>("all");
  const [limit, setLimit] = useState(15);
  const shown = visible.filter((n) => tab === "all" || activityTab(n.kind) === tab);
  const supported =
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "PushManager" in window &&
    "serviceWorker" in navigator &&
    "Notification" in window &&
    import.meta.env.PROD;
  const label = (kind: string) =>
    kind === "REQUEST" || kind === "APPROVED" || kind === "DECLINED" || kind === "MEETUP" || kind === "PHOTO"
      ? copy[kind]
      : kind === "NEW"
        ? fanCopy[lang].newNotice
        : kind === "REMINDER"
          ? fanCopy[lang].reminder
          : kind === "CANCELLED"
            ? fanCopy[lang].cancelled
            : fanCopy[lang].changed;
  if (data.loading) return null;
  if (data.error)
    return (
      <Button variant="ghost" onClick={() => void data.refresh()}>
        {fanCopy[lang].retryNotices}
      </Button>
    );
  return (
    <section aria-label={copy.title} className="star-mobile mb-4 flex flex-col gap-3 border-b border-mu-line pb-3">
      <div className="overflow-hidden rounded-mu-2xl border border-mu-line">
        <StarStage>
          <h2 className="mu-label font-bold">{copy.title}</h2>
        </StarStage>
        <div className="grid grid-cols-4 gap-1 bg-mu-surface p-1">
          {activityTabs.map((k) => (
            <Button
              key={k}
              size="sm"
              className="min-h-11 px-1"
              variant={tab === k ? "primary" : "ghost"}
              aria-pressed={tab === k}
              onClick={() => {
                setTab(k);
                setLimit(15);
              }}
            >
              {copy[k]}
            </Button>
          ))}
        </div>
      </div>
      {data.read.isError && <p role="alert">{fanCopy[lang].pushError}</p>}
      {!shown.length && visible.length > 0 && <p className="mu-body py-4 text-center text-mu-text-secondary">{copy.empty}</p>}
      {shown.slice(0, limit).map((n) => {
        const category = activityTab(n.kind);
        const Icon =
          category === "photos" ? CameraIcon : n.kind === "MEETUP" ? ClockIcon : category === "friends" ? UsersRoundIcon : TicketIcon;
        const date = dayjs(n.startTime).format("YYYY-MM-DD");
        const path = n.memo ? "/" + n.memo : buildCollectionPath(buildCalendarPath(date.slice(0, 7), date), n.space);
        const mark = () => {
          if (!n.read) data.read.mutate([n.id]);
        };
        const actor = n.actor?.replace(/^users\//, "@");
        const color = category === "photos" ? "text-(--star-pink)" : category === "events" ? "text-(--star-blue)" : "text-(--star-ink)";
        return (
          <article key={n.id} className="flex min-w-0 items-center gap-1 rounded-mu-xl border border-mu-line bg-mu-surface p-2">
            <Link
              to={path}
              state={!n.memo && n.kind !== "CANCELLED" ? { scheduleUid: n.eventUid } : undefined}
              onClick={mark}
              className="mu-focus flex min-w-0 flex-1 items-start gap-2 rounded-mu-lg border border-transparent p-1 wrap-anywhere"
            >
              <span className={"mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-(--star-wash) " + color}>
                <Icon className="mu-icon" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className={"mu-caption " + (n.read ? "text-mu-text-secondary" : color)}>{label(n.kind)}</span>
                {n.title && <bdi className={n.read ? "mu-body text-mu-text-secondary" : "mu-label font-bold"}>{n.title}</bdi>}
                <span className="mu-caption text-mu-text-secondary">{[n.spaceTitle, actor].filter(Boolean).join(" · ")}</span>
                <time className="mu-caption text-mu-text-secondary" dateTime={n.startTime}>
                  {new Date(n.startTime).toLocaleString(i18n.language, {
                    month: "short",
                    day: "numeric",
                    weekday: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </div>
            </Link>
            {!n.read && (
              <Button size="sm" variant="ghost" className="min-h-11" disabled={data.read.isPending} onClick={mark}>
                {t("inbox.read")}
              </Button>
            )}
          </article>
        );
      })}
      {shown.length > limit && (
        <Button className="min-h-11" onClick={() => setLimit(limit + 15)}>
          {copy.more}
        </Button>
      )}
      <details className="rounded-mu-lg bg-mu-well p-2">
        <summary className="mu-label cursor-pointer py-1">{copy.settings}</summary>
        <div className="flex flex-wrap items-center justify-between gap-1">
          {data.configured && (supported || data.enabled) && (
            <Button variant="ghost" size="sm" disabled={data.push.isPending} onClick={() => data.push.mutate(!data.enabled)}>
              {data.enabled ? fanCopy[lang].disablePush : fanCopy[lang].enablePush}
            </Button>
          )}
        </div>
        <p className="mu-caption text-mu-text-secondary">
          {!data.configured
            ? fanCopy[lang].pushUnconfigured
            : !supported
              ? fanCopy[lang].unsupported
              : data.enabled
                ? fanCopy[lang].pushOn
                : fanCopy[lang].pushHint}
        </p>
        {data.push.isError && <p role="alert">{fanCopy[lang].pushError}</p>}
      </details>
    </section>
  );
}
