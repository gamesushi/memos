import { Button, Field, Input, Spinner } from "@usememos/ui";
import dayjs from "dayjs";
import { useState } from "react";
import { MemoEditor } from "@/components/MemoEditor";
import MemoView from "@/components/MemoView";
import { NewMemoProvider } from "@/contexts/NewMemoContext";
import { useReserveMeetup } from "@/hooks/useFanSocial";
import { useFieldErrors } from "@/hooks/useFieldErrors";
import { useInfiniteMemos } from "@/hooks/useMemoQueries";
import { useOutboxItems } from "@/hooks/useOutbox";
import { usePassedTime } from "@/hooks/usePassedTime";
import { buildCollectionScopeFilter, combineCELFilters, TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { type MeetupKind, meetupCopy, privateMeetupHeader } from "@/lib/fan-meetups";
import { socialCopy } from "@/lib/fan-social";
import { State } from "@/types/proto/api/common_pb";
import { Visibility } from "@/types/proto/api/memo_service_pb";
import { labels } from "./fanEvents";

type Props = {
  space: string;
  tag: string;
  title: string;
  lang: FanLocale;
  start?: number;
  end?: number;
  initialMode?: MeetupKind;
  onPosted?: () => void;
};

export default function EventDiscussion({ space, tag, title, lang, start, end, initialMode, onPosted }: Props) {
  const l = labels(lang);
  const copy = meetupCopy[lang];
  const reservation = useReserveMeetup(space);
  const ended = usePassedTime(end);
  const [mode, setMode] = useState<"chat" | MeetupKind>(initialMode ?? "chat");
  const [place, setPlace] = useState("");
  const [time, setTime] = useState(() => (start ? dayjs(Math.max(start - 1800000, Date.now() + 300000)).format("YYYY-MM-DDTHH:mm") : ""));
  const fields = useFieldErrors<"place" | "time" | "photo">();
  const recruiting = mode === "together" || mode === "shoot";
  const options: (typeof mode)[] = ["chat"];
  if (ended) options.push("album");
  else if (Number.isFinite(end)) options.push("together", "shoot");
  const prepare = (hasImage: boolean) => {
    if (mode === "album") {
      if (!ended || !hasImage) {
        fields.set("photo", copy.photoError);
        return null;
      }
      return "#" + copy.albumTag + "\n\n";
    }
    if (mode === "chat") return "";
    if (!place.replaceAll("`", "").trim()) {
      fields.set("place", copy.placeError);
      return null;
    }
    const meeting = Date.parse(time);
    if (!end || !Number.isFinite(meeting) || meeting <= Date.now() || meeting >= end) {
      fields.set("time", copy.timeError);
      return null;
    }
    return privateMeetupHeader(copy[`${mode}Tag`], meeting);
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
      {!initialMode && options.length > 1 && (
        <div className="star-topics flex flex-wrap gap-1 rounded-mu-xl bg-mu-well p-1">
          {options.map((k) => (
            <Button key={k} size="sm" variant={mode === k ? "primary" : "ghost"} aria-pressed={mode === k} onClick={() => setMode(k)}>
              {copy[k]}
            </Button>
          ))}
        </div>
      )}
      {recruiting && (
        <div className="flex flex-col gap-3 rounded-mu-xl border border-mu-line bg-mu-surface p-3">
          <Field.Root invalid={!!fields.errors.place}>
            <Field.Label>{copy.where}</Field.Label>
            <p className="mu-caption text-mu-text-secondary">{socialCopy[lang].private}</p>
            <Input
              value={place}
              maxLength={120}
              placeholder={copy.meetingHint}
              onChange={(e) => {
                setPlace(e.target.value);
                fields.clear("place");
              }}
            />
            {fields.errors.place && <Field.Error match>{fields.errors.place}</Field.Error>}
          </Field.Root>
          <Field.Root invalid={!!fields.errors.time}>
            <Field.Label>
              {copy.when} · {Intl.DateTimeFormat().resolvedOptions().timeZone}
            </Field.Label>
            <Input
              type="datetime-local"
              value={time}
              onChange={(e) => {
                setTime(e.target.value);
                fields.clear("time");
              }}
            />
            {fields.errors.time && <Field.Error match>{fields.errors.time}</Field.Error>}
          </Field.Root>
          <p className="mu-caption text-mu-text-secondary">{ended ? copy.expired : fanCopy[lang].postHint}</p>
        </div>
      )}
      {mode === "album" && <p className="mu-caption text-mu-text-secondary">{copy.albumHint}</p>}
      <MemoEditor
        key={mode}
        draft={{
          space,
          scope: mode === "chat" ? tag : [tag, mode, start].join("/"),
          initialContent: mode === "together" ? copy.companionText : mode === "shoot" ? copy.shootText : "",
        }}
        discussion={{
          tag,
          title,
          prepare,
          reserve: recruiting
            ? () => reservation.mutateAsync({ place: place.trim(), meetingTime: new Date(time).toISOString() })
            : undefined,
          imagePickerLabel: mode === "album" ? copy.addPhoto : undefined,
        }}
        placeholder={mode === "album" ? copy.photoPrompt : l.prompt}
        onConfirm={() => {
          setMode("chat");
          setPlace("");
          fields.clear("photo");
          onPosted?.();
        }}
      />
      {mode === "album" && fields.errors.photo && (
        <p role="alert" className="mu-caption text-mu-danger">
          {fields.errors.photo}
        </p>
      )}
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
