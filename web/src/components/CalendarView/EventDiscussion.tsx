import { Button, Spinner } from "@usememos/ui";
import { useState } from "react";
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
  const [mode, setMode] = useState<"chat" | "companion" | "photo">("chat");
  const actions = zh
    ? { chat: "普通讨论", companion: "寻找同行", photo: "Cosplay 约拍" }
    : { chat: "Discussion", companion: "Find companions", photo: "Cosplay shoot" };
  const drafts = zh
    ? {
        chat: "",
        companion: "#同行约伴\n\n想找同行的伙伴\n\n- 场次与时间：\n- 集合地点：\n- 人数和行程：\n- 希望一起做的事：",
        photo:
          "#Cosplay约拍\n\n- 我是 / 寻找（Coser、摄影师）：\n- 作品与角色：\n- 服装与道具：\n- 时间和集合地点：\n- 拍摄需求与费用：\n- 返图及发布授权：",
      }
    : {
        chat: "",
        companion:
          "#companions\n\nLooking for company\n\n- Session and time: \n- Meeting place: \n- Group size and plans: \n- Activities: ",
        photo:
          "#cosplayShoot\n\n- My role / seeking (cosplayer, photographer): \n- Series and character: \n- Costume and props: \n- Time and meeting place: \n- Shoot requirements and fees: \n- Photo delivery and publishing consent: ",
      };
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
      <div className="flex flex-wrap gap-1">
        {(["chat", "companion", "photo"] as const).map((k) => (
          <Button key={k} size="sm" variant={mode === k ? "primary" : "ghost"} aria-pressed={mode === k} onClick={() => setMode(k)}>
            {actions[k]}
          </Button>
        ))}
      </div>
      {mode !== "chat" && (
        <p className="mu-caption text-mu-text-secondary">
          {zh
            ? "编辑下方草稿并保存后才会发到本群。请勿填写私人联系方式或票码。"
            : "Edit the draft and save to post in this space. Leave out private contact details and ticket codes."}
        </p>
      )}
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
