import { Button, buttonClasses, Input, Spinner } from "@usememos/ui";
import dayjs from "dayjs";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type Sharing, useFanProfile } from "@/hooks/useFanProfile";
import { buildCollectionPath } from "@/router/routes";
import type { FanProfileMember, GetFanProfileResponse } from "@/types/proto/api/space_service_pb";
import { buildCalendarPath } from "./paths";

type Props = {
  viewer: string;
  parent: string;
  initialUser: string;
  zh: boolean;
  onEvent?: (start: string, uid: string) => void;
};

function nameOf(m: FanProfileMember) {
  const handle = "@" + m.user.replace(/^users\//, "");
  return m.nickname ? m.nickname + " · " + handle : handle;
}

export default function FanProfile({ viewer, parent, initialUser, zh, onEvent }: Props) {
  const [target, setTarget] = useState(initialUser);
  const [directory, setDirectory] = useState(false);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Sharing>();
  const { query, change } = useFanProfile(viewer, parent, target, zh);
  const owner = !target || target === viewer;
  const data = query.data;
  const levels = zh
    ? { PRIVATE: "仅自己", SUMMARY: "仅统计", DETAILS: "完整足迹" }
    : { PRIVATE: "Only me", SUMMARY: "Totals only", DETAILS: "Full history" };
  const descriptions = zh
    ? {
        PRIVATE: "群友无法查看你的足迹，你也不会出现在本群的足迹名单中。",
        SUMMARY: "群友可看累计和每年的场次、艺人及场馆数量，看不到名称、日期和场次明细。",
        DETAILS: "群友可看你在本群参加过的演出、日期、艺人、场馆及次数，包括以后新增的记录。",
      }
    : {
        PRIVATE: "Your history is hidden and your name stays off the shared profile list.",
        SUMMARY: "Members see overall and annual totals, without names, dates or event details.",
        DETAILS: "Members see attended events in this space, dates, artists, venues and counts, including future additions.",
      };
  const level = (data?.visibility || "PRIVATE") as Sharing;
  const choose = (user: string) => {
    setTarget(user);
    setDirectory(false);
    setDraft(undefined);
    setSearch("");
  };
  const peers = data?.sharedMembers.filter((m) => nameOf(m).toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  return (
    <>
      {!owner && (
        <Button className="self-start" size="sm" variant="ghost" onClick={() => choose("")}>
          {zh ? "返回我的足迹" : "My history"}
        </Button>
      )}
      {query.isLoading ? (
        <Spinner />
      ) : query.isError || !data ? (
        <div className="flex flex-col gap-2">
          <p role="alert">{zh ? "足迹暂不可用。群友可能已关闭展示。" : "History unavailable. This member may have stopped sharing."}</p>
          <Button variant="ghost" onClick={() => void query.refetch()}>
            {zh ? "重试" : "Retry"}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="mu-heading">{data.member && nameOf(data.member)}</strong>
            {owner && (
              <Button
                size="sm"
                variant="ghost"
                disabled={change.isPending}
                onClick={() => {
                  setDirectory(!directory);
                  setDraft(undefined);
                }}
              >
                {directory ? (zh ? "返回我的足迹" : "My history") : zh ? "群友足迹" : "Shared profiles"}
              </Button>
            )}
          </div>
          {directory ? (
            <div className="flex flex-col gap-2">
              <p className="mu-caption text-mu-text-secondary">
                {zh ? "只列出主动向本群展示足迹的成员。" : "Only members sharing with this space appear here."}
              </p>
              <Input
                type="search"
                aria-label={zh ? "查找群友" : "Find a member"}
                placeholder={zh ? "搜索昵称或用户名" : "Name or username"}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {!peers.length && <p className="mu-body">{zh ? "暂无匹配的群友。" : "No matching members."}</p>}
              {peers.map((m) => (
                <Button key={m.user} variant="ghost" className="justify-start" onClick={() => choose(m.user)}>
                  <span className="truncate">{nameOf(m)}</span>
                </Button>
              ))}
            </div>
          ) : (
            <>
              {owner && (
                <div className="flex flex-col gap-2 rounded-mu-md bg-mu-well/50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <strong className="mu-label">
                      {zh ? "本群展示" : "Shared in this space"} · {levels[level]}
                    </strong>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={change.isPending}
                      aria-expanded={!!draft}
                      onClick={() => setDraft(draft ? undefined : level)}
                    >
                      {draft ? (zh ? "取消" : "Cancel") : zh ? "设置可见范围" : "Edit visibility"}
                    </Button>
                  </div>
                  {draft && (
                    <div className="flex flex-wrap gap-1">
                      {(["PRIVATE", "SUMMARY", "DETAILS"] as const).map((k) => (
                        <Button
                          key={k}
                          size="sm"
                          variant={draft === k ? "primary" : "ghost"}
                          aria-pressed={draft === k}
                          disabled={change.isPending}
                          onClick={() => setDraft(k)}
                        >
                          {levels[k]}
                        </Button>
                      ))}
                    </div>
                  )}
                  <p className="mu-caption text-mu-text-secondary">{descriptions[draft ?? level]}</p>
                  {draft && (
                    <Button
                      size="sm"
                      className="self-start"
                      disabled={draft === level || change.isPending}
                      onClick={() => change.mutate(draft, { onSuccess: () => setDraft(undefined) })}
                    >
                      {zh ? "保存展示设置" : "Save visibility"}
                    </Button>
                  )}
                </div>
              )}
              <History key={target + level} data={data} detailed={owner || level === "DETAILS"} zh={zh} parent={parent} onEvent={onEvent} />
            </>
          )}
        </>
      )}
    </>
  );
}

type HistoryProps = Pick<Props, "parent" | "zh" | "onEvent"> & { data: GetFanProfileResponse; detailed: boolean };

function History({ data, detailed, zh, parent, onEvent }: HistoryProps) {
  const [year, setYear] = useState("");
  const [tab, setTab] = useState<"shows" | "artists" | "venues">("shows");
  const [filter, setFilter] = useState<{ artist: boolean; name: string }>();
  const [limit, setLimit] = useState(12);
  const period = data.periods.find((p) => p.year === year) ?? data.periods[0];
  if (!period?.shows)
    return (
      <p className="mu-body">
        {zh
          ? "暂无观演记录。演出或漫展结束后，在群日程里标记「参加过」。"
          : "No visits yet. Mark a past show or convention as attended on the space calendar."}
      </p>
    );
  const labels = zh
    ? { shows: "参加过的演出", artists: "艺人见面次数", venues: "场馆打卡" }
    : { shows: "Events attended", artists: "Artist appearances", venues: "Venue visits" };
  const visits = data.visits.filter(
    (v) =>
      (!period.year || v.day.startsWith(period.year + "-")) &&
      (!filter || (filter.artist ? v.artists.includes(filter.name) : v.venue === filter.name)),
  );
  const rows = tab === "artists" ? period.performances : period.checkins;
  const count = tab === "shows" ? visits.length : rows.length;
  return (
    <>
      <div className="flex flex-wrap gap-1">
        {data.periods.map((p) => (
          <Button
            key={p.year}
            size="sm"
            variant={period.year === p.year ? "primary" : "ghost"}
            aria-pressed={period.year === p.year}
            onClick={() => {
              setYear(p.year);
              setFilter(undefined);
              setLimit(12);
            }}
          >
            {p.year || (zh ? "全部年份" : "All years")} · {p.shows}
          </Button>
        ))}
      </div>
      <dl className="grid grid-cols-3 gap-2">
        {(["shows", "artists", "venues"] as const).map((k, i) => (
          <div key={k} className="flex flex-col gap-1 rounded-mu-md border border-mu-line p-2">
            <dt className="mu-caption text-mu-text-secondary">
              {(zh ? ["观演场次", "见过的艺人", "打卡场馆"] : ["Shows", "Artists", "Venues"])[i]}
            </dt>
            <dd className="mu-heading tabular-nums">{period[k].toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      <p className="mu-caption text-mu-text-secondary">
        {zh
          ? "按活动当地日期统计。系列按首场计一次，艺人次数按出演名单统计。"
          : "Dates follow the event time zone. Series count once at the first show. Artist counts use the lineup."}
      </p>
      {detailed ? (
        <>
          <div className="flex flex-wrap gap-1">
            {(["shows", "artists", "venues"] as const).map((k) => (
              <Button
                key={k}
                size="sm"
                variant={tab === k ? "primary" : "ghost"}
                aria-pressed={tab === k}
                onClick={() => {
                  setTab(k);
                  setFilter(undefined);
                  setLimit(12);
                }}
              >
                {labels[k]}
              </Button>
            ))}
          </div>
          {filter && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setFilter(undefined)}>
              {filter.name} · {zh ? "清除筛选" : "Clear filter"}
            </Button>
          )}
          {tab === "shows"
            ? visits.slice(0, limit).map((v) => {
                const local = dayjs(v.startTime).format("YYYY-MM-DD");
                return (
                  <article key={v.uid} className="flex flex-col gap-1 border-t border-mu-line pt-3">
                    <span className="mu-caption tabular-nums text-mu-text-secondary">
                      {v.day}
                      {v.series && (zh ? " · 系列" : " · Series")}
                      {v.venue && " · " + v.venue}
                    </span>
                    <strong className="mu-label">{v.title}</strong>
                    {v.artists.length > 0 && <p className="mu-body">{v.artists.join("、")}</p>}
                    {onEvent ? (
                      <Button className="self-start" variant="ghost" size="sm" onClick={() => onEvent(v.startTime, v.uid)}>
                        {zh ? "查看群日程" : "View event"}
                      </Button>
                    ) : (
                      <Link
                        className={buttonClasses({ size: "sm", variant: "ghost" })}
                        to={buildCollectionPath(buildCalendarPath(local.slice(0, 7), local), parent)}
                        state={{ scheduleUid: v.uid }}
                      >
                        {zh ? "查看群日程" : "View event"}
                      </Link>
                    )}
                  </article>
                );
              })
            : rows.slice(0, limit).map((r) => (
                <Button
                  key={r.name}
                  variant="ghost"
                  className="h-auto justify-between gap-3 py-2"
                  onClick={() => {
                    setFilter({ artist: tab === "artists", name: r.name });
                    setTab("shows");
                    setLimit(12);
                  }}
                >
                  <span className="whitespace-normal text-start">{r.name}</span>
                  <span className="shrink-0 tabular-nums">{zh ? r.count + " 次" : r.count + " visits"}</span>
                </Button>
              ))}
          {!count && <p className="mu-caption">{zh ? "暂无对应记录。" : "No matching entries."}</p>}
          {count > limit && (
            <Button variant="ghost" onClick={() => setLimit(limit + 12)}>
              {zh ? "显示更多" : "Show more"}
            </Button>
          )}
        </>
      ) : (
        <p className="mu-caption text-mu-text-secondary">{zh ? "这位群友只分享了统计数字。" : "This member shares totals only."}</p>
      )}
    </>
  );
}
