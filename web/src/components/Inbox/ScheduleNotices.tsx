import { Button } from "@usememos/ui";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { buildCalendarPath } from "@/components/CalendarView/paths";
import type { useScheduleNotices } from "@/hooks/useScheduleNotices";
import { buildCollectionPath } from "@/router/routes";
import type { ScheduleNotice } from "@/types/proto/api/space_service_pb";
import { useTranslate } from "@/utils/i18n";

export function ScheduleNotices({ data, visible }: { data: ReturnType<typeof useScheduleNotices>; visible: ScheduleNotice[] }) {
  const { i18n } = useTranslation();
  const t = useTranslate();
  const zh = i18n.language?.startsWith("zh");
  const supported =
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "PushManager" in window &&
    "serviceWorker" in navigator &&
    "Notification" in window &&
    import.meta.env.PROD;
  const label = (kind: string) =>
    kind === "NEW"
      ? zh
        ? "关注对象有新活动"
        : "New event for an artist you follow"
      : kind === "REMINDER"
        ? zh
          ? "日程提醒"
          : "Reminder"
        : kind === "CANCELLED"
          ? zh
            ? "已取消"
            : "Cancelled"
          : zh
            ? "日程有变更"
            : "Schedule changed";
  if (data.loading) return null;
  if (data.error)
    return (
      <Button variant="ghost" onClick={() => void data.refresh()}>
        {zh ? "重新加载日程提醒" : "Retry schedule reminders"}
      </Button>
    );
  return (
    <section className="mb-3 flex flex-col gap-2 border-b border-mu-line pb-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="mu-label">{zh ? "日程提醒" : "Schedule reminders"}</h2>
        {data.configured && (supported || data.enabled) && (
          <Button variant="ghost" size="sm" disabled={data.push.isPending} onClick={() => data.push.mutate(!data.enabled)}>
            {data.enabled ? (zh ? "关闭浏览器推送" : "Disable browser push") : zh ? "在本机开启推送" : "Enable push here"}
          </Button>
        )}
      </div>
      <p className="mu-caption text-mu-text-secondary">
        {!data.configured
          ? zh
            ? "服务器未配置浏览器推送，站内提醒仍可用。"
            : "Browser push is not configured. Inbox reminders still work."
          : !supported
            ? zh
              ? "请在支持推送的安全浏览器中使用正式版。"
              : "Use a secure browser with the production app for push."
            : data.enabled
              ? zh
                ? "已开启推送。如要更换设备，请先关闭后在新设备开启。"
                : "Push is on. To switch browsers, turn it off and enable it on your new device."
              : zh
                ? "在群日程中设置提前时间。每个账号支持一台推送设备。"
                : "Set a reminder in the space calendar. One push device per account."}
      </p>
      {(data.push.isError || data.read.isError) && (
        <p role="alert">
          {zh ? "操作失败，请检查浏览器通知权限和网络后重试。" : "Check notification permission and the connection, then retry."}
        </p>
      )}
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
