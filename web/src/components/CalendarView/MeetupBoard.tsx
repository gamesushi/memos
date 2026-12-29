import { Button, Dialog, Spinner } from "@usememos/ui";
import { ArrowLeftIcon, CalendarDaysIcon, ChevronRightIcon, ImagePlusIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import MemoView from "@/components/MemoView";
import { useFanDates } from "@/hooks/useFanPlans";
import { useInfiniteMemos } from "@/hooks/useMemoQueries";
import { buildCollectionScopeFilter, combineCELFilters, TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { type FanLocale, fanCopy, formatJapaneseTime } from "@/lib/fan-locale";
import { type MeetupKind, meetupCopy, meetupTags, parseMeetup } from "@/lib/fan-meetups";
import { socialCopy } from "@/lib/fan-social";
import { State } from "@/types/proto/api/common_pb";
import { isImage } from "@/utils/attachment";
import EventAlbum from "./EventAlbum";
import EventDiscussion from "./EventDiscussion";
import FanCards from "./FanCards";
import { StageHeading } from "./StarStage";

type Props = { parent: string; viewer: string; lang: FanLocale };
type Occurrence = { uid: string; title: string; start: number; end: number };
const kinds: MeetupKind[] = ["together", "shoot", "album"];

export default function MeetupBoard({ parent, viewer, lang }: Props) {
  const [kind, setKind] = useState<MeetupKind>("together");
  const [picking, setPicking] = useState(false);
  const [event, setEvent] = useState<Occurrence>();
  const l = meetupCopy[lang];
  const [cards, setCards] = useState(false);
  const [album, setAlbum] = useState<{ tag: string; title: string }>();
  const social = socialCopy[lang];
  const photos = kind === "album";
  const time = (ts: number) =>
    lang === "ja" ? formatJapaneseTime(ts) : new Date(ts).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" });
  const dates = useFanDates(viewer, parent, picking && !event, photos);
  const filter = combineCELFilters(
    buildCollectionScopeFilter({ kind: "space", name: parent }),
    TOP_LEVEL_MEMO_FILTER,
    'visibility in ["SPACE"]',
    "tag in " + JSON.stringify(meetupTags(kind)),
    album ? "tag in " + JSON.stringify([album.tag]) : "",
  );
  const posts = useInfiniteMemos(
    { filter, state: State.NORMAL, orderBy: "create_time desc", pageSize: 15 },
    { enabled: !picking && !cards, refetchInterval: 30000 },
  );
  const rows =
    posts.data?.pages
      .flatMap((page) => page.memos)
      .filter(
        (m) =>
          parseMeetup(m)?.kind === kind &&
          (!album || m.content.startsWith("#" + album.tag + "\n")) &&
          (!photos || m.attachments.some((a) => isImage(a.type))),
      ) ?? [];
  const choices = dates.data?.filter((row) => (photos ? row.end <= Date.now() : row.end > Date.now())) ?? [];
  return (
    <Dialog.Popup variant="bare" className="star-panel w-[46rem]">
      <StageHeading title={l.board} description={picking ? l[kind] : fanCopy[lang].groupEvents} close={fanCopy[lang].close} />
      <div
        key={event?.start ?? (picking ? "pick" : cards ? "cards" : (album?.tag ?? kind))}
        className="star-board flex min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain p-3 wrap-anywhere sm:p-5 [&>*]:shrink-0"
      >
        {picking ? (
          <>
            <Button
              className="min-h-11 self-start"
              variant="ghost"
              icon={<ArrowLeftIcon />}
              onClick={() => (event ? setEvent(undefined) : setPicking(false))}
            >
              {l.back}
            </Button>
            {event ? (
              <>
                <strong className="mu-label font-bold">{event.title}</strong>
                <span className="mu-caption text-mu-text-secondary">{time(event.start)}</span>
                <EventDiscussion
                  space={parent}
                  tag={"event/" + event.uid}
                  title={event.title}
                  start={event.start}
                  end={event.end}
                  lang={lang}
                  initialMode={kind}
                  onPosted={() => {
                    setEvent(undefined);
                    setPicking(false);
                  }}
                />
              </>
            ) : (
              <>
                <strong className="mu-label">{l.pick}</strong>
                <p className="mu-caption text-mu-text-secondary">
                  {photos ? l.past : l.future} · {Intl.DateTimeFormat().resolvedOptions().timeZone}
                </p>
                {dates.isLoading ? (
                  <Spinner />
                ) : dates.isError ? (
                  <Button onClick={() => void dates.refetch()}>{l.retry}</Button>
                ) : choices.length === 0 ? (
                  <p>{l.noDates}</p>
                ) : (
                  choices.map(({ event, start, end }) => (
                    <Button
                      variant="ghost"
                      key={event.uid + start}
                      className="h-auto min-h-16 w-full justify-between gap-2 rounded-mu-xl border-mu-line bg-mu-surface p-3 text-start"
                      icon={<CalendarDaysIcon />}
                      iconEnd={<ChevronRightIcon />}
                      onClick={() => setEvent({ uid: event.uid, title: event.title, start: Date.parse(start), end })}
                    >
                      <span className="flex min-w-0 flex-col gap-1 whitespace-normal">
                        <span className="mu-caption flex items-center gap-1 text-(--star-ink)">{time(Date.parse(start))}</span>
                        <strong className="mu-label font-bold">{event.title}</strong>
                        {event.location && <span className="mu-caption text-mu-text-secondary">{event.location}</span>}
                      </span>
                    </Button>
                  ))
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div className="star-topics grid grid-cols-2 gap-1 rounded-mu-xl bg-mu-well p-1 sm:grid-cols-4">
              {kinds.map((k) => (
                <Button
                  key={k}
                  className="min-h-11"
                  size="sm"
                  variant={!cards && kind === k ? "primary" : "ghost"}
                  aria-pressed={!cards && kind === k}
                  onClick={() => {
                    setAlbum(undefined);
                    setCards(false);
                    setKind(k);
                  }}
                >
                  {l[k]}
                </Button>
              ))}
              <Button
                size="sm"
                className="min-h-11"
                variant={cards ? "primary" : "ghost"}
                aria-pressed={cards}
                onClick={() => {
                  setCards(true);
                  setAlbum(undefined);
                }}
              >
                {social.cards}
              </Button>
            </div>
            {cards ? (
              <FanCards viewer={viewer} parent={parent} lang={lang} />
            ) : (
              <>
                {album ? (
                  <>
                    <Button variant="ghost" icon={<ArrowLeftIcon />} className="min-h-11 self-start" onClick={() => setAlbum(undefined)}>
                      {social.back}
                    </Button>
                    <strong className="mu-label">{album.title}</strong>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    icon={photos ? <ImagePlusIcon /> : <PlusIcon />}
                    className="min-h-11"
                    onClick={() => setPicking(true)}
                  >
                    {photos ? l.reply : l.newPost}
                  </Button>
                )}
                {posts.isLoading ? (
                  <Spinner />
                ) : posts.isError ? (
                  <Button onClick={() => void posts.refetch()}>{l.retry}</Button>
                ) : (
                  <>
                    {!rows.length && <p className="mu-body py-6 text-center text-mu-text-secondary">{l.empty}</p>}
                    {album && <EventAlbum rows={rows} />}
                    {rows.map((m) => (
                      <div key={m.name} className="flex flex-col gap-1">
                        {photos && !album && (
                          <Button
                            className="min-h-11"
                            iconEnd={<ChevronRightIcon />}
                            onClick={() =>
                              setAlbum({ tag: m.content.slice(1, m.content.indexOf("\n")), title: parseMeetup(m)?.title ?? "" })
                            }
                          >
                            {social.album}
                          </Button>
                        )}
                        <MemoView memo={m} showCreator showVisibility />
                      </div>
                    ))}
                    {posts.hasNextPage && (
                      <Button onClick={() => void posts.fetchNextPage()} disabled={posts.isFetchingNextPage}>
                        {l.more}
                      </Button>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Dialog.Popup>
  );
}
