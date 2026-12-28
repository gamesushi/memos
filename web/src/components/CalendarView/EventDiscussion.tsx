import { Button, Spinner } from "@usememos/ui";
import { useState } from "react";
import { MemoEditor } from "@/components/MemoEditor";
import MemoView from "@/components/MemoView";
import { NewMemoProvider } from "@/contexts/NewMemoContext";
import { useInfiniteMemos } from "@/hooks/useMemoQueries";
import { useOutboxItems } from "@/hooks/useOutbox";
import { buildCollectionScopeFilter, combineCELFilters, TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { State } from "@/types/proto/api/common_pb";
import { Visibility } from "@/types/proto/api/memo_service_pb";
import { labels } from "./fanEvents";

export default function EventDiscussion({ space, tag, title, lang }: { space: string; tag: string; title: string; lang: FanLocale }) {
  const l = labels(lang);
  const [mode, setMode] = useState<"chat" | "companion" | "photo">("chat");
  const actions = fanCopy[lang].topics;
  const drafts = fanCopy[lang].drafts;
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
      <div className="star-topics flex flex-wrap gap-1">
        {(["chat", "companion", "photo"] as const).map((k) => (
          <Button key={k} size="sm" variant={mode === k ? "primary" : "ghost"} aria-pressed={mode === k} onClick={() => setMode(k)}>
            {actions[k]}
          </Button>
        ))}
      </div>
      {mode !== "chat" && <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].postHint}</p>}
      <MemoEditor
        key={mode}
        draft={{ space, scope: mode === "chat" ? tag : tag + "/" + mode, initialContent: drafts[mode] }}
        discussion={{ tag, title }}
        placeholder={l.prompt}
        onConfirm={() => setMode("chat")}
      />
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
