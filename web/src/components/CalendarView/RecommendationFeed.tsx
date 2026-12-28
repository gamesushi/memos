import { Button, Link, Spinner } from "@usememos/ui";
import { CalendarDaysIcon, MapPinIcon, Mic2Icon } from "lucide-react";
import MemoView from "@/components/MemoView";
import { type FanPlans, useRecommendations } from "@/hooks/useFanPlans";
import { useInfiniteMemos } from "@/hooks/useMemoQueries";
import { buildCollectionScopeFilter, combineCELFilters, TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { State } from "@/types/proto/api/common_pb";
import type { ListScheduleCatalogResponse } from "@/types/proto/api/space_service_pb";
import { CatalogDiscussion } from "./CatalogDetails";
import { sourceURL } from "./fanEvents";

type Props = {
  viewer: string;
  plans: FanPlans;
  discuss: boolean;
  setDiscuss: (value: boolean) => void;
  parent: string;
  lang: FanLocale;
  time: (ts: number) => string;
  onEvent: (start: string, uid: string) => void;
};

export default function RecommendationFeed(props: Props) {
  const feed = useRecommendations(props.viewer, props.parent);
  if (feed.isLoading) return <Spinner />;
  if (feed.isError) return <Button onClick={() => void feed.refetch()}>{fanCopy[props.lang].retryRecommendations}</Button>;
  return feed.data && <Feed {...props} data={feed.data} />;
}

function Feed({ parent, lang, time, onEvent, data, plans, discuss, setDiscuss }: Props & { data: ListScheduleCatalogResponse }) {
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
  const reasons: Record<string, string> = fanCopy[lang].reasons;
  return (
    <>
      <p className="mu-caption text-mu-text-secondary max-md:hidden">{fanCopy[lang].recommendationsHint}</p>
      <div className="star-switch star-chips flex flex-wrap gap-1">
        <Button size="sm" variant={!discuss ? "primary" : "ghost"} aria-pressed={!discuss} onClick={() => setDiscuss(false)}>
          {fanCopy[lang].recommended}
        </Button>
        <Button size="sm" variant={discuss ? "primary" : "ghost"} aria-pressed={discuss} onClick={() => setDiscuss(true)}>
          {fanCopy[lang].discussions}
        </Button>
      </div>
      {discuss ? (
        <div className="flex flex-col gap-3">
          <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].discussionsHint}</p>
          {topics.length > 0 && posts.isLoading ? (
            <Spinner />
          ) : topics.length > 0 && posts.isError ? (
            <Button onClick={() => void posts.refetch()}>{fanCopy[lang].reloadDiscussions}</Button>
          ) : !messages.length ? (
            <p className="mu-body">{fanCopy[lang].noDiscussions}</p>
          ) : (
            messages.map((m) => {
              const topic = topics.find((t) => m.tags.includes(t.tag));
              return (
                <article key={m.name} className="star-ticket flex min-w-0 flex-col gap-2 rounded-mu-xl p-4">
                  {topic && <strong className="mu-label break-words">{topic.title}</strong>}
                  <MemoView memo={m} showCreator showVisibility compact />
                  {topic && <CatalogDiscussion space={parent} title={topic.title} tag={topic.tag} lang={lang} />}
                </article>
              );
            })
          )}
          {topics.length > 0 && posts.hasNextPage && (
            <Button disabled={posts.isFetchingNextPage} onClick={() => void posts.fetchNextPage()}>
              {fanCopy[lang].moreDiscussions}
            </Button>
          )}
        </div>
      ) : (
        <>
          {(!data.events.length || data.events[0].matchReason === "UPCOMING") && <p className="mu-body">{fanCopy[lang].howToRecommend}</p>}
          {!data.events.length && <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].emptySuggestions}</p>}
          {data.events.map((e) => {
            const item = e.item;
            if (!item) return null;
            const url = sourceURL(item.url);
            const status = item.uid && plans.attendance[item.uid];
            const label = Object.entries(fanCopy[lang].attendance).find(([key]) => key === status)?.[1];
            return (
              <article key={e.key} className="star-ticket flex min-w-0 flex-col gap-2 rounded-mu-xl p-3 sm:p-4 wrap-anywhere">
                <div className="flex flex-wrap items-center justify-between gap-1 mu-caption text-mu-text-secondary">
                  <span className="mu-label text-(--accent)">
                    {reasons[e.matchReason]}
                    {e.matchName && " · " + e.matchName}
                  </span>
                  <span>{label ?? (item.uid ? fanCopy[lang].groupEvent : e.sourceLabel)}</span>
                </div>
                <strong className="mu-label font-bold">{item.title}</strong>
                <p className="mu-body flex items-start gap-2">
                  <CalendarDaysIcon className="mu-icon mt-0.5 shrink-0 text-(--accent)" />
                  <span>
                    {lang === "ja" && item.doors && <>開場 {item.doors}　</>}
                    {lang === "ja" && item.startTime && item.kind === "concert" && "開演 "}
                    {item.startTime ? time(Date.parse(item.startTime)) : item.date + fanCopy[lang].timeTbd}
                  </span>
                </p>
                {item.venue && (
                  <p className="mu-body flex items-start gap-2">
                    <MapPinIcon className="mu-icon mt-0.5 shrink-0 text-(--accent)" />
                    {item.venue}
                  </p>
                )}
                {item.artists && (
                  <p className="mu-caption flex items-start gap-2 text-mu-text-secondary">
                    <Mic2Icon className="mu-icon shrink-0 text-(--accent)" />
                    <span className="line-clamp-2">{item.artists}</span>
                  </p>
                )}
                <CatalogDiscussion
                  tag={e.discussionTag}
                  start={item.startTime}
                  end={item.endTime}
                  title={item.title}
                  space={parent}
                  lang={lang}
                >
                  {item.uid && (
                    <Button variant="primary" size="sm" onClick={() => onEvent(item.startTime, item.uid)}>
                      {fanCopy[lang].viewEvent}
                    </Button>
                  )}
                  {url && (
                    <Link href={url} target="_blank" rel="noopener noreferrer">
                      {fanCopy[lang].source} ↗
                    </Link>
                  )}
                </CatalogDiscussion>
              </article>
            );
          })}
        </>
      )}
    </>
  );
}
