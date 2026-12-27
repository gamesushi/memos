import { Button, Spinner } from "@usememos/ui";
import { MemoEditor } from "@/components/MemoEditor";
import MemoView from "@/components/MemoView";
import { NewMemoProvider } from "@/contexts/NewMemoContext";
import { useInfiniteMemos } from "@/hooks/useMemoQueries";
import { useOutboxItems } from "@/hooks/useOutbox";
import { buildCollectionScopeFilter, combineCELFilters, TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { State } from "@/types/proto/api/common_pb";
import { Visibility } from "@/types/proto/api/memo_service_pb";
import { labels } from "./fanEvents";

export default function EventDiscussion({ space, uid, title, zh }: { space: string; uid: string; title: string; zh: boolean }) {
  const l = labels(zh);
  const tag = "event/" + uid;
  const filter = combineCELFilters(
    buildCollectionScopeFilter({ kind: "space", name: space }),
    TOP_LEVEL_MEMO_FILTER,
    'visibility in ["SPACE"]',
    "tag in [" + JSON.stringify(tag) + "]",
  );
  const posts = useInfiniteMemos({ filter, state: State.NORMAL, pageSize: 10 }, { refetchInterval: 30000 });
  const pending = useOutboxItems()
    .map((item) => item.memo)
    .filter((m) => m.space === space && m.visibility === Visibility.SPACE && m.content.startsWith("#" + tag + "\n"));
  const sent = posts.isError ? [] : (posts.data?.pages.flatMap((page) => page.memos) ?? []);
  return (
    <NewMemoProvider>
      <p className="mu-caption text-mu-text-secondary">{l.audience}</p>
      <MemoEditor draft={{ space, scope: tag }} discussion={{ tag, title }} placeholder={l.prompt} />
      {posts.isLoading && <Spinner />}
      {posts.isError && <p role="alert">{l.loading}</p>}
      {[...pending.filter((m) => !sent.some((p) => p.name === m.name)), ...sent].map((m) => (
        <MemoView key={m.name} memo={m} showCreator showVisibility compact />
      ))}
      {posts.hasNextPage && (
        <Button disabled={posts.isFetchingNextPage} onClick={() => void posts.fetchNextPage()}>
          {l.more}
        </Button>
      )}
    </NewMemoProvider>
  );
}
