import { Button, Field, Input, Link, Spinner } from "@usememos/ui";
import { useState } from "react";
import { useFieldErrors } from "@/hooks/useFieldErrors";
import { useScheduleFeeds } from "@/hooks/useScheduleFeeds";
import { type Featured, sourceURL } from "./fanEvents";

function actorId(value: string) {
  const text = value.trim();
  if (/^[1-9]\d{0,9}$/.test(text)) return text;
  try {
    const url = new URL(text);
    if (url.origin !== "https://www.eventernote.com" || url.username || url.password) return;
    return /^\/actors\/(?:[^/]+\/)?([1-9]\d{0,9})\/?$/.exec(url.pathname)?.[1];
  } catch {
    return;
  }
}

type Props = {
  onEvent: (start: string, uid: string) => void;
  viewer: string;
  parent: string;
  admin: boolean;
  zh: boolean;
  time: (ts: number) => string;
  pick: (draft: Featured) => void;
};
export function ScheduleFeeds({ onEvent, viewer, parent, admin, zh, time, pick }: Props) {
  const { query, toggle } = useScheduleFeeds(viewer, parent, zh);
  const [profile, setProfile] = useState("");
  const field = useFieldErrors<"profile">();
  const id = actorId(profile);
  const actors = query.data?.feeds.filter((f) => f.source.startsWith("eventernote:") && f.enabled) ?? [];
  const atLimit = actors.length >= 24;
  const names: Record<string, string> = {
    comiket: "Comiket",
    nana: "水樹奈々",
    lovelive: "Love Live!",
    calendar: zh ? "主办方日历 · ICS" : "Organizer calendar · ICS",
  };
  const status: Record<string, string> = zh
    ? {
        OFF: "未启用",
        PAUSED: "已暂停",
        QUEUED: "等待首次同步",
        OK: "已更新",
        REAUTHORIZE: "请现任管理员重新开启",
        ERROR: "更新失败，保留上次结果",
        BLOCKED: "来源拒绝读取或已限流，已保留上次结果，24 小时后重试。",
        DATE_ONLY: "待补时间",
        CHECK: "需核对来源",
        MANUAL: "保留人工调整",
        SYNCED: "已入历",
        CANCELLED: "已取消",
        DUPLICATE: "已有日程，未接管",
      }
    : {
        OFF: "Off",
        PAUSED: "Paused",
        QUEUED: "Queued",
        OK: "Updated",
        REAUTHORIZE: "Re-enable as a current admin",
        ERROR: "Update failed. Last results retained.",
        BLOCKED: "Source denied access. Previous results retained. Retrying in 24 hours.",
        DATE_ONLY: "Time needed",
        CHECK: "Check source",
        MANUAL: "Manual change kept",
        SYNCED: "On calendar",
        CANCELLED: "Cancelled",
        DUPLICATE: "Existing event left alone",
      };
  if (query.isLoading) return <Spinner />;
  if (query.isError) return <Button onClick={() => void query.refetch()}>{zh ? "来源加载失败，点击重试" : "Retry loading sources"}</Button>;
  return (
    <>
      <p className="mu-caption text-mu-text-secondary">
        {admin
          ? zh
            ? "每 6 小时同步。公开来源的资料会共享给同一站点的其他群。自动发布和关注通知只在本群生效，暂停保留已发布日程。"
            : "Public listings are shared across this site. Every six hours, publish timed sessions and notify followers in this space. Pausing keeps published events."
          : zh
            ? "仅群管理员可开启自动发布。"
            : "Only space admins can enable automatic publishing."}
      </p>
      {admin && (
        <form
          className="flex flex-col gap-2 rounded-mu-md bg-mu-well/50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!id)
              return field.set(
                "profile",
                zh ? "请粘贴 Eventernote 艺人主页链接或填写数字 ID。" : "Enter an Eventernote artist URL or numeric ID.",
              );
            const source = "eventernote:" + id;
            if (actors.some((f) => f.source === source))
              return field.set("profile", zh ? "本群已订阅该艺人。" : "This artist is already subscribed.");
            toggle.mutate({ source, enabled: true }, { onSuccess: () => setProfile("") });
          }}
        >
          <Field.Root invalid={!!field.errors.profile}>
            <Field.Label>{zh ? "Eventernote 艺人主页或 ID" : "Eventernote artist URL or ID"}</Field.Label>
            <Input
              placeholder="https://www.eventernote.com/actors/28"
              value={profile}
              maxLength={1024}
              onChange={(e) => {
                setProfile(e.target.value);
                field.clear("profile");
              }}
            />
            {field.errors.profile && <Field.Error match>{field.errors.profile}</Field.Error>}
          </Field.Root>
          <p className="mu-caption text-mu-text-secondary">
            {zh
              ? "社区资料，订阅后自动发布时间完整的近期场次。请按主办方公告核对。"
              : "Community listings. Subscribing publishes recent events with complete times. Verify with the organizer."}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href={id ? "https://www.eventernote.com/actors/" + id : "https://www.eventernote.com/actors/"}
              target="_blank"
              rel="noopener noreferrer"
            >
              {id ? (zh ? "核对艺人主页" : "Check profile") : zh ? "查找艺人" : "Find artists"} ↗
            </Link>
            <Button type="submit" size="sm" disabled={toggle.isPending || atLimit}>
              {zh ? "订阅并自动发布" : "Subscribe and publish"} · {actors.length}/24
            </Button>
          </div>
          {atLimit && <p className="mu-caption">{zh ? "请先暂停一个艺人订阅。" : "Pause another artist first."}</p>}
        </form>
      )}
      {query.data?.feeds.map((feed) => {
        const actor = /^eventernote:([1-9]\d{0,9})$/.exec(feed.source)?.[1];
        return (
          <section key={feed.source} className="flex flex-col gap-2 border-t border-mu-line py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {actor ? (
                <Link href={"https://www.eventernote.com/actors/" + actor} target="_blank" rel="noopener noreferrer">
                  Eventernote · {feed.artist || "#" + actor} ↗
                </Link>
              ) : (
                <strong>{names[feed.source]}</strong>
              )}
              {admin && (
                <Button
                  size="sm"
                  variant={feed.enabled ? "ghost" : "primary"}
                  disabled={toggle.isPending || (!!actor && !feed.enabled && atLimit)}
                  onClick={() => toggle.mutate({ source: feed.source, enabled: !feed.enabled })}
                >
                  {feed.enabled ? (zh ? "暂停更新" : "Pause") : zh ? "开启自动发布" : "Enable auto-publish"}
                </Button>
              )}
            </div>
            <p className="mu-caption">
              {status[feed.status]}
              {feed.syncedAt && " · " + time(Date.parse(feed.syncedAt))}
            </p>
            {feed.enabled && feed.nextCheck && (
              <p className="mu-caption text-mu-text-secondary">
                {zh ? "下次检查" : "Next check"} · {time(Date.parse(feed.nextCheck))}
              </p>
            )}
            {feed.enabled && feed.source === "lovelive" && (
              <p className="mu-caption">
                {zh
                  ? "部分页面可能限制自动访问。未公布散场时间时，按 2 小时估算并标注。"
                  : "Some pages restrict automatic access. Unannounced end times are marked as two-hour estimates."}
              </p>
            )}
            {feed.items.map((item) => {
              const url = sourceURL(item.url);
              return (
                <div key={item.uid || item.date + item.title + item.url} className="flex flex-col gap-1 rounded-mu-md bg-mu-well/50 p-3">
                  <span className="mu-caption text-mu-text-secondary">
                    {item.date} · {status[item.status]}
                  </span>
                  {url ? (
                    <Link href={url} target="_blank" rel="noopener noreferrer">
                      {item.title} ↗
                    </Link>
                  ) : (
                    <span>{item.title}</span>
                  )}
                  {item.startTime && (
                    <span className="mu-caption">
                      {time(Date.parse(item.startTime))}
                      {item.endTime && " – " + time(Date.parse(item.endTime))}
                    </span>
                  )}
                  {item.doors && (
                    <span className="mu-caption">
                      {zh ? "入场" : "Doors"} · {item.doors}
                    </span>
                  )}
                  {item.venue && <span className="mu-caption">{item.venue}</span>}
                  {item.artists && <span className="mu-caption text-mu-text-secondary">{item.artists}</span>}
                  {item.uid && item.status === "SYNCED" && item.startTime && (
                    <Button variant="ghost" size="sm" onClick={() => onEvent(item.startTime, item.uid)}>
                      {zh ? "查看群日程与讨论" : "View event and discussion"}
                    </Button>
                  )}
                  {item.status === "DATE_ONLY" && (
                    <Button
                      size="sm"
                      onClick={() =>
                        pick({
                          title: item.title,
                          location: item.venue || (feed.source === "comiket" ? "東京ビッグサイト" : ""),
                          startTime: item.startTime || "",
                          officialDay: item.date,
                          info: {
                            kind: item.kind === "convention" || feed.source === "comiket" ? "convention" : "concert",
                            source: url,
                            artists: item.artists || (feed.source === "nana" ? "水樹奈々" : ""),
                            doors: item.doors,
                            notes: item.notes || "",
                          },
                        })
                      }
                    >
                      {zh ? "核对并补充时间" : "Review and add times"}
                    </Button>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
}
