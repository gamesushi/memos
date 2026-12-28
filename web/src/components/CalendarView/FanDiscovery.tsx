import { Button, Input, Spinner } from "@usememos/ui";
import { lazy, Suspense, useState } from "react";
import { type FanPlans, useUpcomingEvents } from "@/hooks/useFanPlans";
import { useFilteredMemoStats } from "@/hooks/useFilteredMemoStats";
import { buildCollectionScopeFilter, combineCELFilters, TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { Categories } from "./FanFields";
import { type Kind, labels, matches, normalizeSearch, readFanInfo } from "./fanEvents";

const RecommendationFeed = lazy(() => import("./RecommendationFeed"));
const choices = ["INTERESTED", "TICKETED", "GOING"] as const;
const statusLabel = (zh: boolean) =>
  zh
    ? { INTERESTED: "想去", TICKETED: "已购票", GOING: "确定参加", ATTENDED: "参加过" }
    : { INTERESTED: "Interested", TICKETED: "Have tickets", GOING: "Going", ATTENDED: "Attended" };
export function Attendance({
  plans,
  uid,
  zh,
  series,
  ended,
}: {
  ended: boolean;
  plans: FanPlans;
  uid: string;
  zh: boolean;
  series: boolean;
}) {
  const selected = plans.attendance[uid];
  if (ended || selected === "ATTENDED") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={!plans.ready || plans.busy}
          aria-pressed={selected === "ATTENDED"}
          variant={selected === "ATTENDED" ? "primary" : "ghost"}
          onClick={() => plans.save({ uid, choice: selected === "ATTENDED" ? "" : "ATTENDED" })}
        >
          {selected === "ATTENDED" ? (zh ? "已参加 · 点击撤销" : "Attended · Undo") : zh ? "标记参加过" : "Mark attended"}
        </Button>
        <span className="mu-caption text-mu-text-secondary">
          {zh ? "仅自己可见，用于本群推荐。" : "Private. Used for recommendations in this space."}
          {series && (zh ? " 整个系列计一次。" : " Counts once per series.")}
        </span>
        {selected && selected !== "ATTENDED" && (
          <Button variant="ghost" size="sm" disabled={!plans.ready || plans.busy} onClick={() => plans.save({ uid, choice: "" })}>
            {zh ? "清除原计划" : "Clear previous plan"}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="mu-caption text-mu-text-secondary">
        {series ? (zh ? "整组参加意向 · 仅自己可见" : "Whole series · only you") : zh ? "参加意向 · 仅自己可见" : "Attendance · only you"}
      </span>
      <div className="flex flex-wrap gap-1">
        {choices.map((choice) => (
          <Button
            size="sm"
            key={choice}
            disabled={!plans.ready || plans.busy}
            variant={selected === choice ? "primary" : "ghost"}
            aria-pressed={selected === choice}
            onClick={() => plans.save({ uid, choice: selected === choice ? "" : choice })}
          >
            {statusLabel(zh)[choice]}
          </Button>
        ))}
      </div>
    </div>
  );
}

type Props = {
  parent: string;
  viewer: string;
  zh: boolean;
  plans: FanPlans;
  artist: string;
  onArtist: (name: string) => void;
  onEvent: (start: string, uid: string) => void;
  time: (start: number) => string;
};
const sections = ["recommended", "upcoming", "artists", "following", "mine", "popular"] as const;
type Section = (typeof sections)[number];
const splitArtists = (raw?: string) =>
  raw
    ?.split(/[、,，]/)
    .map((a) => a.trim())
    .filter(Boolean) ?? [];
export default function FanDiscovery({ parent, viewer, zh, plans, artist, onArtist, onEvent, time }: Props) {
  const [tab, setTab] = useState<Section>(artist ? "artists" : "recommended");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Kind>("general");
  const events = useUpcomingEvents(viewer, parent, tab !== "recommended");
  const stats = useFilteredMemoStats({
    context: "collection",
    enabled: tab === "popular",
    filter: combineCELFilters(
      buildCollectionScopeFilter({ kind: "space", name: parent }),
      TOP_LEVEL_MEMO_FILTER,
      'visibility in ["SPACE"]',
    ),
  });
  const l = labels(zh);
  const tabs = zh
    ? { recommended: "为你推荐", upcoming: "近期活动", artists: "明星与社团", following: "我的关注", mine: "我的计划", popular: "热门漫展" }
    : {
        recommended: "For you",
        upcoming: "Upcoming",
        artists: "Artists & circles",
        following: "Following",
        mine: "My plans",
        popular: "Popular conventions",
      };
  const followed = new Map(plans.artists.map((name) => [normalizeSearch(name), name]));
  const names = new Map(followed);
  const rows = (events.isError ? [] : (events.data ?? [])).map(({ event, start }) => {
    const info = readFanInfo(event.description);
    const artists = splitArtists(info.artists);
    for (const name of artists) names.set(normalizeSearch(name), name);
    return { event, start, info, artists, posts: stats.error ? 0 : (stats.tags["event/" + event.uid] ?? 0) };
  });
  const chosen = followed.get(normalizeSearch(artist));
  const visible = rows.filter(({ event, info, artists, posts }) => {
    if (artist) return artists.some((name) => normalizeSearch(artist) === normalizeSearch(name));
    if (tab === "upcoming" && category !== "general" && info.kind !== category) return false;
    if (tab === "mine" && !plans.attendance[event.uid]) return false;
    if (tab === "following" && !artists.some((name) => followed.has(normalizeSearch(name)))) return false;
    if (tab === "popular" && (info.kind !== "convention" || !posts)) return false;
    return matches([event.title, event.location, event.description].join(" "), query);
  });
  if (tab === "popular") visible.sort((a, b) => b.posts - a.posts);
  const people = Array.from(names.values()).filter((n) => matches(n, query));
  const directory = tab === "artists" && !artist;
  const canAdd =
    directory && query.trim() && Array.from(query.trim()).length <= 160 && !names.has(normalizeSearch(query)) && !/[、,，]/.test(query);
  const loading = events.isLoading || (tab === "popular" && stats.loading);
  const failed = events.isError || (tab === "popular" && stats.error);
  const navigation = (
    <div className="flex gap-1 flex-wrap">
      {sections.map((key) => (
        <Button
          key={key}
          size="sm"
          variant={key === tab ? "primary" : "ghost"}
          aria-pressed={key === tab}
          onClick={() => {
            setTab(key);
            setQuery("");
            onArtist("");
          }}
        >
          {tabs[key]}
        </Button>
      ))}
    </div>
  );
  if (tab === "recommended")
    return (
      <>
        {navigation}
        <Suspense fallback={<Spinner />}>
          <RecommendationFeed viewer={viewer} parent={parent} zh={zh} time={time} onEvent={onEvent} />
        </Suspense>
      </>
    );
  return (
    <>
      {navigation}
      <p className="mu-caption text-mu-text-secondary">
        {zh
          ? "本群未来 90 天 · 关注后收到新活动提醒，个人计划仅自己可见"
          : "Next 90 days · follow for new event alerts. Plans are private."}
      </p>
      {tab === "upcoming" && <Categories filter kind={category} onChange={setCategory} zh={zh} />}
      {artist ? (
        <div className="rounded-mu-md bg-mu-well/50 p-3 flex flex-col gap-2">
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <strong className="mu-heading break-all">{artist}</strong>
            <Button
              size="sm"
              disabled={!plans.ready || plans.busy || Array.from(artist).length > 160}
              aria-pressed={!!chosen}
              variant={chosen ? "ghost" : "primary"}
              onClick={() => plans.save({ artist: chosen ?? artist, choice: chosen ? "" : "FOLLOW" })}
            >
              {chosen ? (zh ? "取消关注" : "Unfollow") : zh ? "关注" : "Follow"}
            </Button>
          </div>
          <span className="mu-caption">
            {zh
              ? `${visible.length} 场活动 · ${new Set(visible.map((r) => r.event.location).filter(Boolean)).size} 个场馆`
              : `${visible.length} events · ${new Set(visible.map((r) => r.event.location).filter(Boolean)).size} venues`}
          </span>
        </div>
      ) : (
        <Input type="search" value={query} aria-label={l.search} placeholder={l.search} onChange={(e) => setQuery(e.target.value)} />
      )}
      {loading ? (
        <Spinner />
      ) : failed ? (
        <p role="alert">{zh ? "无法加载本群活动或讨论统计" : "Cannot load events or discussion counts"}</p>
      ) : directory ? (
        <div className="flex flex-wrap gap-2">
          {people.map((name) => (
            <Button key={name} className="max-w-full" onClick={() => onArtist(name)}>
              <span className="truncate">
                {followed.has(normalizeSearch(name)) ? "★ " : ""}
                {name}
              </span>
            </Button>
          ))}
          {canAdd && (
            <Button className="max-w-full" onClick={() => onArtist(query.trim())}>
              <span className="truncate">
                {zh ? "查看或关注" : "View or follow"} · {query.trim()}
              </span>
            </Button>
          )}
          {!people.length && !canAdd && (
            <p>
              {zh
                ? "输入明星或社团全名即可提前关注。发布活动时请用逗号分隔不同出演者。"
                : "Enter a full name to follow ahead of a show. Use commas between performers in an event."}
            </p>
          )}
        </div>
      ) : (
        <>
          {tab === "popular" && (
            <p className="mu-caption">
              {zh ? "按群内讨论主帖数排序，同一系列共用讨论。" : "Ranked by space discussion posts, shared across a series."}
            </p>
          )}
          {tab === "following" && (
            <div className="flex flex-wrap gap-1">
              {plans.artists.map((name) => (
                <Button
                  key={name}
                  size="sm"
                  onClick={() => {
                    setTab("artists");
                    onArtist(name);
                  }}
                >
                  {name}
                </Button>
              ))}
            </div>
          )}
          {!visible.length && (
            <p>
              {tab === "following"
                ? zh
                  ? "在明星与社团中关注后，相关活动会显示在这里。"
                  : "Follow artists or circles to see their events here."
                : tab === "mine"
                  ? zh
                    ? "在活动详情选择参加意向后，日程会显示在这里。"
                    : "Set your attendance on an event to see it here."
                  : l.empty}
            </p>
          )}
          {visible.map(({ event, start, info, artists, posts }) => {
            const choice = [...choices, "ATTENDED" as const].find((k) => k === plans.attendance[event.uid]);
            return (
              <article className="flex flex-col gap-2 py-3 border-t border-mu-line" key={event.uid + start}>
                <p className="mu-caption text-mu-text-secondary">
                  {time(Date.parse(start))} · {l[info.kind]} {choice && " · " + statusLabel(zh)[choice]}{" "}
                  {tab === "popular" && " · " + posts + (zh ? " 帖" : posts === 1 ? " post" : " posts")}
                </p>
                <strong>{event.title}</strong>
                {event.location && <span className="mu-body">{event.location}</span>}
                <div className="flex gap-1 flex-wrap">
                  {!artist &&
                    Array.from(new Set(artists)).map((name) => (
                      <Button
                        key={name}
                        size="sm"
                        className="max-w-full"
                        variant="ghost"
                        onClick={() => {
                          setTab("artists");
                          onArtist(name);
                        }}
                      >
                        <span className="truncate">{name}</span>
                      </Button>
                    ))}
                  <Button size="sm" onClick={() => onEvent(start, event.uid)}>
                    {zh ? "查看日程" : "View event"}
                  </Button>
                </div>
              </article>
            );
          })}
        </>
      )}
    </>
  );
}
