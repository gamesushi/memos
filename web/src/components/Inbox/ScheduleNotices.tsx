import { Button } from "@usememos/ui";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { buildCalendarPath } from "@/components/CalendarView/paths";
import type { useScheduleNotices } from "@/hooks/useScheduleNotices";
import { fanCopy, fanLocale } from "@/lib/fan-locale";
import { buildCollectionPath } from "@/router/routes";
import type { ScheduleNotice } from "@/types/proto/api/space_service_pb";
import { useTranslate } from "@/utils/i18n";

export function ScheduleNotices({ data, visible }: { data: ReturnType<typeof useScheduleNotices>; visible: ScheduleNotice[] }) {
  const { i18n } = useTranslation();
  const t = useTranslate();
  const lang = fanLocale(i18n.language);
  const supported =
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "PushManager" in window &&
    "serviceWorker" in navigator &&
    "Notification" in window &&
    import.meta.env.PROD;
  const label = (kind: string) =>
    kind === "NEW"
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
    <section className="mb-3 flex flex-col gap-2 border-b border-mu-line pb-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="mu-label">{fanCopy[lang].reminders}</h2>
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
      {(data.push.isError || data.read.isError) && <p role="alert">{fanCopy[lang].pushError}</p>}
      {visible.map((n) => {
        const date = dayjs(n.startTime).format("YYYY-MM-DD");
        const path = buildCollectionPath(buildCalendarPath(date.slice(0, 7), date), n.space);
        const mark = () => {
          if (!n.read) data.read.mutate([n.id]);
        };
        return (
          <div key={n.id} className="flex items-center justify-between gap-3 py-1">
            <Link
              to={path}
              state={n.kind === "CANCELLED" ? undefined : { scheduleUid: n.eventUid }}
              onClick={mark}
              className="min-w-0 flex-1 rounded-sm border border-transparent mu-focus"
            >
              <p className={n.read ? "mu-body text-mu-text-secondary" : "mu-label text-mu-text"}>
                {label(n.kind)} · <bdi>{n.title}</bdi>
              </p>
              <time className="mu-caption text-mu-text-secondary" dateTime={n.startTime}>
                {new Date(n.startTime).toLocaleString(i18n.language)}
              </time>
            </Link>
            {!n.read && (
              <Button size="sm" variant="ghost" disabled={data.read.isPending} onClick={mark}>
                {t("inbox.read")}
              </Button>
            )}
          </div>
        );
      })}
    </section>
  );
}
