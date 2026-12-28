import { Button, Link, Spinner } from "@usememos/ui";
import { useState } from "react";
import MemoView from "@/components/MemoView";
import { useRecommendations } from "@/hooks/useFanPlans";
import { useInfiniteMemos } from "@/hooks/useMemoQueries";
import { buildCollectionScopeFilter, combineCELFilters, TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { State } from "@/types/proto/api/common_pb";
import type { ListScheduleCatalogResponse } from "@/types/proto/api/space_service_pb";
import { CatalogDiscussion } from "./CatalogDetails";
import { sourceURL } from "./fanEvents";

type Props = {
  viewer: string;
  parent: string;
  zh: boolean;
  time: (ts: number) => string;
  onEvent: (start: string, uid: string) => void;
};

export default function RecommendationFeed(props: Props) {
  const feed = useRecommendations(props.viewer, props.parent);
  if (feed.isLoading) return <Spinner />;
  if (feed.isError)
    return <Button onClick={() => void feed.refetch()}>{props.zh ? "推荐加载失败，点击重试" : "Retry recommendations"}</Button>;
  return feed.data && <Feed {...props} data={feed.data} />;
}

function Feed({ parent, zh, time, onEvent, data }: Props & { data: ListScheduleCatalogResponse }) {
  const [discuss, setDiscuss] = useState(false);
  const topics = data.topics ?? [];
  const filter = combineCELFilters(
    buildCollectionScopeFilter({ kind: "space", name: parent }),
    TOP_LEVEL_MEMO_FILTER,
    'visibility in ["SPACE"]',
    "tag in " + JSON.stringify(topics.map((t) => t.tag)),
  );
  const posts = useInfiniteMemos(
    { filter, state: State.NORMAL, orderBy: "create_time desc", pageSize: 10 },
    { enabled: topics.length > 0, refetchInterval: 30000 },
  );
  const messages = topics.length && !posts.isError ? (posts.data?.pages.flatMap((page) => page.memos) ?? []) : [];
  const reasons: Record<string, string> = zh
    ? { FOLLOW: "你关注的艺人", PERFORMER: "你看过的艺人", VENUE: "你常去的场馆", SIMILAR: "与参加过的活动同类型", UPCOMING: "近期演出" }
    : {
        FOLLOW: "You follow",
        PERFORMER: "You’ve seen",
        VENUE: "You often visit",
        SIMILAR: "Similar to an event you attended",
        UPCOMING: "Upcoming",
      };
  return (
    <>
      <p className="mu-caption text-mu-text-secondary">
        {zh
          ? "按你在本群的关注和参加记录推荐未来 90 天的活动。去过两次的场馆也会用于推荐。"
          : "Next 90 days, based on follows and attendance in this space, including venues visited at least twice."}
      </p>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant={!discuss ? "primary" : "ghost"} aria-pressed={!discuss} onClick={() => setDiscuss(false)}>
          {zh ? "推荐演出" : "Shows"}
        </Button>
        <Button size="sm" variant={discuss ? "primary" : "ghost"} aria-pressed={discuss} onClick={() => setDiscuss(true)}>
          {zh ? "讨论动态" : "Discussions"}
        </Button>
      </div>
      {discuss ? (
        <div className="flex flex-col gap-3">
          <p className="mu-caption text-mu-text-secondary">
            {zh
              ? "与关注、个人计划和推荐演出有关的本群新帖，按发布时间排列。"
              : "Latest posts in this space about your follows, plans and recommended shows."}
          </p>
          {topics.length > 0 && posts.isLoading ? (
            <Spinner />
          ) : topics.length > 0 && posts.isError ? (
            <Button onClick={() => void posts.refetch()}>{zh ? "重新加载讨论" : "Retry discussions"}</Button>
          ) : !messages.length ? (
            <p className="mu-body">
              {zh ? "还没有相关讨论。可以在演出详情里发起话题。" : "No matching posts yet. Start a discussion from an event."}
            </p>
          ) : (
            messages.map((m) => {
              const topic = topics.find((t) => m.tags.includes(t.tag));
              return (
                <article key={m.name} className="flex min-w-0 flex-col gap-2 border-t border-mu-line pt-3">
                  {topic && <strong className="mu-label break-words">{topic.title}</strong>}
                  <MemoView memo={m} showCreator showVisibility compact />
                  {topic && <CatalogDiscussion space={parent} title={topic.title} tag={topic.tag} zh={zh} />}
                </article>
              );
            })
          )}
          {topics.length > 0 && posts.hasNextPage && (
            <Button disabled={posts.isFetchingNextPage} onClick={() => void posts.fetchNextPage()}>
              {zh ? "更多讨论" : "More posts"}
            </Button>
          )}
        </div>
      ) : (
        <>
          {(!data.events.length || data.events[0].matchReason === "UPCOMING") && (
            <p className="mu-body">
              {zh
                ? "在「明星与社团」关注艺人，或在已结束的群日程中标记「参加过」，帮助找到合适的演出。"
                : "Follow an artist or mark past events as attended to personalize your feed."}
            </p>
          )}
          {!data.events.length && (
            <p className="mu-caption text-mu-text-secondary">{zh ? "暂时没有合适的新场次。" : "No new matches yet."}</p>
          )}
          {data.events.map((e) => {
            const item = e.item;
            if (!item) return null;
            const url = sourceURL(item.url);
            return (
              <article key={e.key} className="flex min-w-0 flex-col gap-2 border-t border-mu-line pt-3">
                <div className="flex flex-wrap items-center justify-between gap-1 mu-caption text-mu-text-secondary">
                  <span>
                    {reasons[e.matchReason]}
                    {e.matchName && " · " + e.matchName}
                  </span>
                  <span>{item.uid ? (zh ? "本群日程" : "Space event") : e.sourceLabel}</span>
                </div>
                <strong className="mu-heading break-words">{item.title}</strong>
                <p className="mu-body">
                  {item.startTime ? time(Date.parse(item.startTime)) : item.date + (zh ? " · 时间待定" : " · Time TBD")}
                  {item.venue && " · " + item.venue}
                </p>
                {item.artists && <p className="mu-caption line-clamp-2 break-words text-mu-text-secondary">{item.artists}</p>}
                <div className="flex flex-wrap items-start gap-2">
                  {item.uid && (
                    <Button size="sm" onClick={() => onEvent(item.startTime, item.uid)}>
                      {zh ? "查看日程" : "View event"}
                    </Button>
                  )}
                  {url && (
                    <Link href={url} target="_blank" rel="noopener noreferrer">
                      {zh ? "查看来源" : "Source"} ↗
                    </Link>
                  )}
                </div>
                <CatalogDiscussion tag={e.discussionTag} title={item.title} space={parent} zh={zh} />
              </article>
            );
          })}
        </>
      )}
    </>
  );
}
