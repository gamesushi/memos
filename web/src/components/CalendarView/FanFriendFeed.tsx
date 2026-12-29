import { Button, Spinner } from "@usememos/ui";
import MemoView from "@/components/MemoView";
import { useInfiniteMemos } from "@/hooks/useMemoQueries";
import { buildCollectionScopeFilter, combineCELFilters, TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { cardCopy } from "@/lib/fan-cards";
import type { FanLocale } from "@/lib/fan-locale";
import { meetupCopy } from "@/lib/fan-meetups";
import { State } from "@/types/proto/api/common_pb";
import { Visibility } from "@/types/proto/api/memo_service_pb";

export default function FanFriendFeed({ parent, users, lang }: { parent: string; users: string[]; lang: FanLocale }) {
  const filter = combineCELFilters(
    buildCollectionScopeFilter({ kind: "space", name: parent }),
    TOP_LEVEL_MEMO_FILTER,
    'visibility in ["SPACE"]',
    "creator in " + JSON.stringify(users),
  );
  const feed = useInfiniteMemos(
    { filter, state: State.NORMAL, orderBy: "create_time desc", pageSize: 12 },
    { enabled: users.length > 0, refetchInterval: 30000 },
  );
  const l = cardCopy[lang];
  if (!users.length) return <p className="mu-body text-mu-text-secondary">{l.noFriends}</p>;
  if (feed.isError || feed.isPaused) return <Button onClick={() => void feed.refetch()}>{meetupCopy[lang].retry}</Button>;
  if (!feed.data) return <Spinner />;
  const posts = feed.data.pages
    .flatMap((page) => page.memos)
    .filter((m) => m.space === parent && m.visibility === Visibility.SPACE && users.includes(m.creator));
  return (
    <>
      <strong className="mu-label font-bold">{l.streamTitle}</strong>
      {!posts.length && <p className="mu-body text-mu-text-secondary">{meetupCopy[lang].empty}</p>}
      {posts.map((memo) => (
        <MemoView key={memo.name} memo={memo} showCreator showVisibility />
      ))}
      {feed.hasNextPage && (
        <Button className="min-h-11" disabled={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
          {l.more}
        </Button>
      )}
    </>
  );
}
