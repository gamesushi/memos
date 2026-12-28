import { Button, Input, Link, Spinner } from "@usememos/ui";
import { useState } from "react";
import type { FanPlans } from "@/hooks/useFanPlans";
import { type CatalogView, useScheduleCatalog } from "@/hooks/useScheduleCatalog";
import { useScheduleFeeds, useToggleScheduleFeed } from "@/hooks/useScheduleFeeds";
import type { ScheduleCatalogProfile } from "@/types/proto/api/space_service_pb";
import { CatalogDiscussion, CatalogStats, type CatalogFocus as Focus, ProfileStats } from "./CatalogDetails";
import { type Featured, normalizeSearch, sourceURL } from "./fanEvents";

type Props = {
  viewer: string;
  parent: string;
  admin: boolean;
  zh: boolean;
  plans: FanPlans;
  time: (ts: number) => string;
  pick: (draft: Featured) => void;
  onEvent: (start: string, uid: string) => void;
  manage: () => void;
};
const views = ["EVENTS", "LATEST", "ARTISTS", "VENUES", "HISTORY", "STATS"] as const;
const archiveTabs = ["HISTORY", "FORWARD", "ALL_ARTISTS", "ALL_VENUES"] as const;

function ArtistSubscription({
  viewer,
  parent,
  zh,
  profile,
}: {
  viewer: string;
  parent: string;
  zh: boolean;
  profile: ScheduleCatalogProfile;
}) {
  const { query, toggle } = useScheduleFeeds(viewer, parent, zh);
  if (!query.data) return null;
  const enabled = query.data.feeds.filter((f) => f.enabled && f.source.startsWith("eventernote:"));
  if (enabled.some((f) => f.source === profile.key))
    return <span className="mu-caption">{zh ? "本群已订阅该艺人" : "Subscribed in this space"}</span>;
  if (enabled.length >= 24)
    return <span className="mu-caption">{zh ? "本群艺人订阅已满，请先暂停其他订阅。" : "Pause another artist before subscribing."}</span>;
  return (
    <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate({ source: profile.key, enabled: true })}>
      {zh ? "本群订阅并自动发布该艺人场次" : "Subscribe and publish this artist’s events"}
    </Button>
  );
}

export function ScheduleCatalog({ viewer, parent, admin, zh, plans, time, pick, onEvent, manage }: Props) {
  const [view, setView] = useState<CatalogView>("EVENTS");
  const [focus, setFocus] = useState<Focus>();
  const [period, setPeriod] = useState("");
  const [search, setSearch] = useState("");
  const [pages, setPages] = useState<number[]>([]);
  const [expanded, setExpanded] = useState("");
  const artist = focus?.kind === "ARTISTS" ? focus.profile : undefined;
  const followed = artist && plans.artists.find((a) => normalizeSearch(a) === normalizeSearch(artist.name));
  const result = useScheduleCatalog(
    viewer,
    parent,
    view,
    search,
    artist?.key ?? "",
    focus?.kind === "VENUES" ? focus.profile.key : "",
    pages.at(-1) ?? 0,
    period,
  );
  const toggle = useToggleScheduleFeed(viewer, parent, zh);
  const archive = view === "TIMELINE" || archiveTabs.some((v) => v === view);
  const labels = zh
    ? {
        EVENTS: "演出与活动",
        LATEST: "最新收录",
        HISTORY: "历史档案",
        STATS: "统计看板",
        FORWARD: "今日及以后",
        ALL_ARTISTS: "全部艺人",
        ALL_VENUES: "全部场馆",
        ARTISTS: "明星与组合",
        VENUES: "场馆",
      }
    : {
        EVENTS: "Events",
        LATEST: "New arrivals",
        HISTORY: "Archive",
        STATS: "Statistics",
        FORWARD: "Today and later",
        ALL_ARTISTS: "All artists",
        ALL_VENUES: "All venues",
        ARTISTS: "Artists",
        VENUES: "Venues",
      };
  const choose = (tab: CatalogView, next?: Focus, range = "") => {
    setPeriod(range);
    setView(tab);
    setFocus(next);
    setPages([]);
    setExpanded("");
    setSearch("");
  };
  const navigation = {
    zh,
    openProfile: (next: Focus) => choose("HISTORY", next),
    openYear: (year: string) => choose("TIMELINE", focus, year),
  };
  const page = result.data;
  const progress = page?.archive;
  const jobLabels: Record<string, string> = zh
    ? { BLOCKED: "访问受限", GAP: "日期页缺失", ERROR: "读取失败", OFF: "已关闭", OK: "自动补全中", QUEUED: "等待首次检查" }
    : {
        BLOCKED: "Access limited",
        GAP: "Missing date page",
        ERROR: "Read failed",
        OFF: "Off",
        OK: "Collecting",
        QUEUED: "Waiting for first check",
      };
  const profileView = archive ? (view === "FORWARD" ? "FORWARD" : "HISTORY") : "EVENTS";
  const profileURL = sourceURL(focus?.profile.url);
  const placeholder = zh ? "搜索艺人、演出或场馆" : "Search artists, events or venues";
  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        {views.map((v) => (
          <Button
            key={v}
            size="sm"
            variant={(v === "HISTORY" ? archive : view === v) ? "primary" : "ghost"}
            aria-pressed={v === "HISTORY" ? archive : view === v}
            onClick={() => choose(v)}
          >
            {labels[v]}
          </Button>
        ))}
      </div>
      <p className="mu-caption text-mu-text-secondary">
        {zh
          ? "公开资料由各群共享。自动发现的活动不会直接发布到本群。"
          : "Public listings are shared across spaces. Discovered events stay out of this calendar until published."}
      </p>
      {archive && (
        <>
          <div className="flex flex-wrap gap-1">
            {archiveTabs.map((tab) => (
              <Button
                size="sm"
                key={tab}
                variant={view === tab ? "primary" : "ghost"}
                aria-pressed={view === tab}
                onClick={() => choose(tab, tab === "HISTORY" || tab === "FORWARD" ? focus : undefined)}
              >
                {tab === "HISTORY" ? (zh ? "往期演出" : "Past events") : labels[tab]}
              </Button>
            ))}
          </div>
          {period && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="mu-heading">
                {period} · {period.length === 4 ? (zh ? "年度演出" : "Year in events") : zh ? "同日演出" : "Events on this day"}
              </strong>
              <Button size="sm" variant="ghost" onClick={() => choose(focus ? "HISTORY" : "STATS", focus)}>
                {zh ? "返回统计" : "Back to statistics"}
              </Button>
            </div>
          )}
          {progress && (
            <div className="flex flex-col gap-1 rounded-mu-md bg-mu-well/50 p-3 mu-caption">
              <div className="flex flex-wrap justify-between gap-1">
                <strong>Eventernote · {jobLabels[progress.status]}</strong>
                <span>
                  {zh
                    ? `已读取 ${progress.pagesRead} 页 · 待重试 ${progress.pendingRetries} 页`
                    : `${progress.pagesRead} pages read · ${progress.pendingRetries} pending retries`}
                </span>
              </div>
              <span>
                {zh ? "下一历史页" : "Next past date"} · {progress.historyDay} ·{" "}
                {zh ? `第 ${progress.historyPage} 页` : `Page ${progress.historyPage}`}
              </span>
              <span>
                {zh ? "下一近期页" : "Next upcoming date"} · {progress.upcomingDay} ·{" "}
                {zh ? `第 ${progress.upcomingPage} 页` : `Page ${progress.upcomingPage}`}
              </span>
              {progress.syncedAt && (
                <span className="text-mu-text-secondary">
                  {zh ? "最近成功" : "Last successful page"} · {time(Date.parse(progress.syncedAt))}
                </span>
              )}
              {progress.status !== "OFF" && progress.nextCheck && (
                <span className="text-mu-text-secondary">
                  {zh ? "下次检查" : "Next check"} · {time(Date.parse(progress.nextCheck))}
                </span>
              )}
              <span className="text-mu-text-secondary">
                {zh
                  ? "按日本日期归档。数量仅统计已收录资料，可搜索年份、日期、演出、艺人或场馆。"
                  : "Dates follow Japan time. Counts cover indexed listings only. Search by date, show, artist or venue."}
              </span>
            </div>
          )}
        </>
      )}
      {view === "LATEST" &&
        page?.discovery?.map((d) => {
          const title =
            d.source === "eventernote:latest" ? (zh ? "Eventernote 新着" : "Eventernote latest") : zh ? "未来七天轮询" : "Next seven days";
          const status =
            d.status === "BLOCKED"
              ? zh
                ? "访问受限"
                : "Access limited"
              : d.status === "ERROR"
                ? zh
                  ? "读取失败"
                  : "Update failed"
                : d.status === "OFF"
                  ? zh
                    ? "已关闭"
                    : "Off"
                  : d.status === "OK"
                    ? zh
                      ? "已更新"
                      : "Updated"
                    : zh
                      ? "等待首次检查"
                      : "Awaiting first check";
          return (
            <div key={d.source} className="flex flex-wrap justify-between gap-1 mu-caption text-mu-text-secondary">
              <span>
                {title} · {status}
                {d.syncedAt && " · " + time(Date.parse(d.syncedAt))}
              </span>
              {d.nextCheck && (
                <span>
                  {zh ? "下次检查" : "Next check"} · {time(Date.parse(d.nextCheck))}
                </span>
              )}
            </div>
          );
        })}
      {focus && (
        <div className="flex flex-col gap-1 rounded-mu-md bg-mu-well/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="mu-caption text-mu-text-secondary">
                {artist ? (zh ? "艺人详情" : "Artist details") : zh ? "场馆详情" : "Venue details"}
              </span>
              <div className="mu-heading break-words">{focus.profile.name}</div>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => choose(archive ? (focus.kind === "ARTISTS" ? "ALL_ARTISTS" : "ALL_VENUES") : focus.kind)}
            >
              {zh ? "返回" : "Back to "}
              {labels[focus.kind]}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {profileURL && (
              <Link href={profileURL} target="_blank" rel="noopener noreferrer">
                Eventernote ↗
              </Link>
            )}
            {artist && (
              <Button
                size="sm"
                variant={followed ? "ghost" : "primary"}
                aria-pressed={!!followed}
                disabled={!plans.ready || plans.busy || Array.from(artist.name).length > 160}
                onClick={() => plans.save({ artist: followed ?? artist.name, choice: followed ? "" : "FOLLOW" })}
              >
                {followed ? (zh ? "取消关注" : "Unfollow") : zh ? "个人关注" : "Follow privately"}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" onClick={() => choose(archive ? "EVENTS" : "HISTORY", focus)}>
              {archive ? (zh ? "查看近期活动" : "View upcoming events") : zh ? "查看历史演出" : "See history"}
            </Button>
          </div>
          {artist && admin && /^eventernote:[1-9]\d{0,9}$/.test(artist.key) && (
            <ArtistSubscription profile={artist} viewer={viewer} parent={parent} zh={zh} />
          )}
          {artist && (
            <p className="mu-caption text-mu-text-secondary">
              {zh ? "个人关注只提醒本群新发布的场次。" : "Personal follows notify you of new events published in this space."}
            </p>
          )}
          <CatalogDiscussion
            key={focus.profile.discussionTag}
            space={parent}
            tag={focus.profile.discussionTag}
            title={focus.profile.name}
            zh={zh}
          />
          <ProfileStats key={focus.profile.key} viewer={viewer} parent={parent} focus={focus} {...navigation} />
        </div>
      )}
      {view !== "STATS" && (
        <>
          <Input
            type="search"
            maxLength={160}
            aria-label={placeholder}
            placeholder={placeholder}
            value={search}
            onChange={(e) => {
              setPages([]);
              setExpanded("");
              setSearch(e.target.value);
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="mu-caption text-mu-text-secondary">{page && (zh ? `共 ${page.total} 条` : `${page.total} results`)}</span>
            {admin && (
              <Button variant="ghost" size="sm" onClick={manage}>
                {zh ? "管理本群来源" : "Manage space sources"}
              </Button>
            )}
          </div>
        </>
      )}
      {result.isLoading ? (
        <Spinner />
      ) : result.isError ? (
        <Button onClick={() => void result.refetch()}>{zh ? "加载失败，点击重试" : "Retry loading listings"}</Button>
      ) : view === "STATS" ? (
        page?.stats && <CatalogStats stats={page.stats} {...navigation} />
      ) : (
        page && (
          <>
            {!page.total && (
              <p className="mu-body text-mu-text-secondary">
                {archive
                  ? zh
                    ? "暂无匹配的档案，可切换日期范围或稍后再查。"
                    : "No indexed matches. Try another date range or check back later."
                  : search || focus
                    ? zh
                      ? "没有匹配的资料"
                      : "No matches"
                    : zh
                      ? "暂无近期资料，可在「最新收录」查看自动发现状态。"
                      : "No upcoming entries. Check New arrivals for discovery status."}
              </p>
            )}
            {page.profiles.map((p) => (
              <div key={p.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-mu-line pt-2">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-auto whitespace-normal text-start"
                  onClick={() =>
                    choose(profileView, { kind: view === "VENUES" || view === "ALL_VENUES" ? "VENUES" : "ARTISTS", profile: p })
                  }
                >
                  {p.name}
                </Button>
                <span className="mu-caption text-mu-text-secondary">{zh ? `${p.eventCount} 场` : `${p.eventCount} events`}</span>
              </div>
            ))}
            {page.events.map((e) => {
              const item = e.item;
              if (!item) return null;
              const link = sourceURL(item.url);
              const venue = e.venue;
              const discovered = e.source === "eventernote:latest" || e.source === "eventernote:week";
              const active = expanded === e.key;
              return (
                <section key={e.key} className="flex flex-col gap-2 border-t border-mu-line pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-1 mu-caption text-mu-text-secondary">
                    <span>{item.startTime ? time(Date.parse(item.startTime)) : item.date}</span>
                    <span>
                      {e.sourceLabel}
                      {discovered && (zh ? " · 自动发现" : " · Discovered")}
                    </span>
                  </div>
                  <strong className="mu-heading">{item.title}</strong>
                  {venue && (
                    <div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-auto whitespace-normal text-start"
                        onClick={() => choose(profileView, { kind: "VENUES", profile: venue })}
                      >
                        {venue.name}
                      </Button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1">
                    {(active ? e.artists : e.artists.slice(0, 3)).map((a) => (
                      <Button
                        key={a.key}
                        size="sm"
                        className="h-auto whitespace-normal break-all text-start"
                        variant="ghost"
                        onClick={() => choose(profileView, { kind: "ARTISTS", profile: a })}
                      >
                        {a.name}
                      </Button>
                    ))}
                    {!active && e.artists.length > 3 && <span className="mu-caption">+{e.artists.length - 3}</span>}
                  </div>
                  {e.stale && (
                    <span className="mu-caption text-mu-danger">{zh ? "来源未更新，请核对原文" : "Outdated. Check the source."}</span>
                  )}
                  {item.status === "CHECK" && (
                    <span className="mu-caption text-mu-danger">
                      {zh ? "可能延期或取消，请核对来源" : "Check for postponement or cancellation"}
                    </span>
                  )}
                  {item.status === "DATE_ONLY" && <span className="mu-caption">{zh ? "待补时间" : "Time needed"}</span>}
                  {active && (
                    <div className="flex flex-col gap-2 rounded-mu-md bg-mu-well/50 p-3 mu-caption">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="mu-label">
                          {item.kind === "convention" ? (zh ? "展会" : "Convention") : zh ? "演出" : "Show"} · {e.artists.length}{" "}
                          {zh ? "位艺人或组合" : "artists or groups"}
                        </strong>
                        {item.date && (
                          <Button size="sm" variant="ghost" onClick={() => choose("TIMELINE", undefined, item.date)}>
                            {item.date} · {zh ? "同日演出" : "Same day"}
                          </Button>
                        )}
                      </div>
                      {!item.startTime && <span>{zh ? "开演时间待确认" : "Start time unconfirmed"}</span>}
                      {item.doors && (
                        <span>
                          {zh ? "入场" : "Doors"} · {item.doors}
                        </span>
                      )}
                      {item.endTime && (
                        <span>
                          {zh ? "结束" : "Ends"} · {time(Date.parse(item.endTime))}
                        </span>
                      )}
                      {item.notes && <span>{item.notes}</span>}
                      {link && (
                        <Link href={link} target="_blank" rel="noopener noreferrer">
                          {zh ? "查看来源" : "View source"} ↗
                        </Link>
                      )}
                      <span className="text-mu-text-secondary">
                        {zh ? "资料更新" : "Updated"} · {time(Date.parse(e.syncedAt))}
                      </span>
                      {admin && !archive && !discovered && !e.subscribed && (
                        <>
                          <span>
                            {zh ? "订阅将自动发布该来源全部时间完整的场次。" : "Subscribing publishes all timed events from this source."}
                          </span>
                          <Button size="sm" disabled={toggle.isPending} onClick={() => toggle.mutate({ source: e.source, enabled: true })}>
                            {zh ? "本群订阅" : "Subscribe space"} · {e.sourceLabel}
                          </Button>
                        </>
                      )}
                      {e.subscribed && <span>{zh ? "本群已订阅此来源" : "Subscribed in this space"}</span>}
                    </div>
                  )}
                  {active && <CatalogDiscussion space={parent} tag={e.discussionTag} title={item.title} zh={zh} />}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="ghost" aria-expanded={active} onClick={() => setExpanded(active ? "" : e.key)}>
                      {active ? (zh ? "收起" : "Hide") : zh ? "场次详情" : "Details"}
                    </Button>
                    {item.uid && item.status === "SYNCED" ? (
                      <Button size="sm" onClick={() => onEvent(item.startTime, item.uid)}>
                        {zh ? "查看群日程与讨论" : "View event and discussion"}
                      </Button>
                    ) : item.uid ? (
                      <span className="mu-caption">{zh ? "本群另有调整" : "Changed in this space"}</span>
                    ) : (
                      view !== "HISTORY" &&
                      view !== "TIMELINE" &&
                      item.status !== "CHECK" &&
                      (!archive || !item.startTime || Date.parse(item.startTime) > Date.now()) &&
                      (!e.subscribed || item.status === "DATE_ONLY") && (
                        <Button
                          size="sm"
                          onClick={() =>
                            pick({
                              title: item.title,
                              location: item.venue,
                              startTime: item.startTime,
                              endTime: item.endTime || undefined,
                              officialDay: item.endTime ? undefined : item.date,
                              info: {
                                kind: item.kind === "convention" ? "convention" : "concert",
                                artists: item.artists,
                                doors: item.doors,
                                source: link,
                                notes: item.notes,
                              },
                            })
                          }
                        >
                          {admin ? (zh ? "创建单场草稿" : "Draft one event") : zh ? "填写投稿" : "Draft submission"}
                        </Button>
                      )
                    )}
                  </div>
                </section>
              );
            })}
            {(pages.length > 0 || page.nextOffset > 0) && (
              <div className="flex justify-between gap-2">
                <Button size="sm" variant="ghost" disabled={!pages.length} onClick={() => setPages((p) => p.slice(0, -1))}>
                  {zh ? "上一页" : "Previous"}
                </Button>
                <Button size="sm" variant="ghost" disabled={!page.nextOffset} onClick={() => setPages((p) => [...p, page.nextOffset])}>
                  {zh ? "下一页" : "Next"}
                </Button>
              </div>
            )}
          </>
        )
      )}
    </>
  );
}
