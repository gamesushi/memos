import { Button, Dialog, Field, Input, Spinner, Textarea } from "@usememos/ui";
import dayjs from "dayjs";
import { type FormEvent, lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFanPlans } from "@/hooks/useFanPlans";
import { useFieldErrors } from "@/hooks/useFieldErrors";
import type { Draft, ScheduleChange, useSchedule } from "@/hooks/useSchedule";
import { fanCopy, fanLocale, formatJapaneseTime } from "@/lib/fan-locale";
import { showErrorToast } from "@/lib/toast";
import type { ScheduleEvent } from "@/types/proto/api/space_service_pb";
import { useTranslate } from "@/utils/i18n";
import FanDiscovery, { Attendance, type DiscoverySection } from "./FanDiscovery";
import { Categories, FanDetails, FanFields, FeaturedEvents } from "./FanFields";
import { FanProfileButton } from "./FanProfileButton";
import { attributes, describe, type Featured, type Kind, labels, matches, readFanInfo, sourceURL } from "./fanEvents";
import { MeetupButton } from "./MeetupButton";
import { ReminderControl } from "./ReminderControl";
import { ScheduleCatalog } from "./ScheduleCatalog";
import { ScheduleFeeds } from "./ScheduleFeeds";

import { StageHeading } from "./StarStage";

const EventDiscussion = lazy(() => import("./EventDiscussion"));

type Props = {
  data: ReturnType<typeof useSchedule>;
  admin: boolean;
  date: string;
  month: string;
  compact?: boolean;
  initialUid?: string;
  initialCreate?: boolean;
  initialDiscovery?: true | "mine" | "talk";
  returnSection?: DiscoverySection;
  onPublished?: (start: string, uid: string, returnSection?: DiscoverySection) => void;
};
type Screen = "library" | "feeds" | "discovery" | "catalog" | "discussion" | "list" | "queue" | "form" | "reject" | "cancel";

export function Schedule({
  data,
  admin,
  date,
  month,
  compact = false,
  initialUid,
  initialCreate,
  initialDiscovery,
  returnSection,
  onPublished,
}: Props) {
  const { i18n } = useTranslation();
  const t = useTranslate();
  const lang = fanLocale(i18n.language);
  const l = fanCopy[lang].schedule;
  const f = labels(lang);
  const [pick, setPick] = useState<Featured>();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Kind>("general");
  const [screen, setScreen] = useState<Screen | undefined>(
    initialUid ? "list" : initialCreate ? "form" : initialDiscovery ? "discovery" : undefined,
  );
  const plans = useFanPlans(data.viewer, data.parent, screen === "list" || screen === "discovery" || screen === "library", lang);
  const [entry, setEntry] = useState<DiscoverySection>(
    initialDiscovery === "mine" || initialDiscovery === "talk" ? initialDiscovery : "recommended",
  );
  const [origin, setOrigin] = useState(returnSection);
  const [artist, setArtist] = useState("");
  const library = fanCopy[lang].catalog;
  const feeds = fanCopy[lang].autoUpdates;
  const discover = fanCopy[lang].discovery;
  const [focusUid, setFocusUid] = useState(initialUid);
  const [queueFilter, setQueueFilter] = useState<"PENDING" | "REJECTED">("PENDING");
  const [occurrence, setOccurrence] = useState<{ start: number; end: number }>();
  const [selected, setSelected] = useState<ScheduleEvent>();
  const [all, setAll] = useState(false);
  const fieldsState = useFieldErrors<"title" | "end" | "reason" | "source" | "details">();
  const { change, days, submissions } = data;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const editing = selected?.state === "PUBLISHED";
  const busy = change.isPending;
  const open = (next?: Screen, target?: ScheduleEvent) => {
    if (busy) return;
    setSelected(target);
    setPick(undefined);
    if (!next || (next === "list" && screen !== "discussion")) {
      setQuery("");
      setCategory("general");
    }
    fieldsState.clear("source");
    fieldsState.clear("details");
    if (!next) {
      setFocusUid(undefined);
      setOrigin(undefined);
    }
    if (next === "queue" && !target)
      setQueueFilter(!submissions.length || submissions.some((e) => e.state === "PENDING") ? "PENDING" : "REJECTED");
    fieldsState.clear("title");
    fieldsState.clear("end");
    fieldsState.clear("reason");
    setScreen(next);
  };
  const showEvent = (start: string, uid: string, from?: DiscoverySection) => {
    setOrigin(from);
    setAll(false);
    setFocusUid(uid);
    open("list");
    onPublished?.(start, uid, from);
  };
  const save = async (input: ScheduleChange) => {
    try {
      const result = await change.mutateAsync(input);
      setSelected(undefined);
      setFocusUid(undefined);
      if (input.action === "APPROVE" || input.action === "REJECT" || result.state === "PENDING") {
        setQueueFilter("PENDING");
        setScreen("queue");
      } else if (
        (input.action === "CREATE" || input.action === "EDIT") &&
        onPublished &&
        dayjs(result.startTime).format("YYYY-MM") !== month
      ) {
        setScreen(undefined);
        onPublished(result.startTime, result.uid);
      } else {
        setQuery("");
        setCategory("general");
        setAll(true);
        setScreen("list");
      }
    } catch {
      showErrorToast(l.failed);
    }
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? "").trim();
    if (screen === "reject" && selected) {
      if (!value("reason")) return fieldsState.set("reason", l.reasonRequired);
      void save({ action: "REJECT", target: selected, reviewNote: value("reason") });
      return;
    }
    if (!value("title")) return fieldsState.set("title", l.required);
    const start = new Date(value("start")),
      end = new Date(value("end"));
    if (!(start < end)) {
      fieldsState.set("end", l.invalid);
      return;
    }
    const kind = value("kind") as Kind;
    if (value("source") && !sourceURL(value("source"))) return fieldsState.set("source", f.invalid);
    const description = describe({ kind, notes: value("details"), ...Object.fromEntries(attributes.map((k) => [k, value(k)])) });
    if (Array.from(description).length > 8000) return fieldsState.set("details", f.long);
    const event: Draft = {
      title: value("title"),
      description,
      location: value("location"),
      weeklyCount: Number(value("weeks")),
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      timeZone: selected?.timeZone || zone,
    };
    void save(editing && selected ? { action: "EDIT", target: selected, event } : { action: "CREATE", event });
  };
  const start = selected
    ? dayjs(selected.startTime).format("YYYY-MM-DDTHH:mm")
    : pick
      ? !pick.startTime
        ? ""
        : dayjs(pick.startTime).format("YYYY-MM-DDTHH:mm")
      : date + "T09:00";
  const end = selected
    ? dayjs(selected.endTime).format("YYYY-MM-DDTHH:mm")
    : pick
      ? pick.endTime
        ? dayjs(pick.endTime).format("YYYY-MM-DDTHH:mm")
        : ""
      : date + "T10:00";
  const info = pick?.info ?? readFanInfo(selected?.description ?? "");
  const visible = [...days.entries()].filter(([day]) => all || day === date).sort(([a], [b]) => a.localeCompare(b));
  const review = screen === "queue";
  const seen = new Set<string>();
  const rows = review
    ? submissions
        .filter((e) => e.state === queueFilter)
        .map((event) => ({ event, start: Date.parse(event.startTime), end: Date.parse(event.endTime), key: event.uid }))
    : visible
        .flatMap(([day, items]) => items.map((item) => ({ ...item, key: day + item.event.uid + item.start })))
        .filter(({ event, start }) => {
          if (focusUid && event.uid !== focusUid) return false;
          if (all && category !== "general" && readFanInfo(event.description).kind !== category) return false;
          if (all && !matches([event.title, event.location, event.description].join(" "), query)) return false;
          const occurrence = event.uid + ":" + start;
          if (seen.has(occurrence)) return false;
          seen.add(occurrence);
          return true;
        });
  const pending = submissions.filter((e) => e.state === "PENDING").length;
  const time = (ts: number) =>
    lang === "ja" ? formatJapaneseTime(ts) : new Date(ts).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="star-toolbar flex flex-wrap items-center gap-1 rounded-mu-xl bg-(--star-wash) p-2 max-md:mt-3">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setAll(false);
          open("list");
        }}
      >
        {l.schedule} · {lang === "ja" ? dayjs(date).format("M/D") + "（" + "日月火水木金土"[dayjs(date).day()] + "）" : date.slice(5)} (
        {days.get(date)?.length ?? 0})
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setAll(true);
          setFocusUid(undefined);
          open("list");
        }}
      >
        {f.browse}
      </Button>
      <Button
        size="sm"
        variant="primary"
        onClick={() => {
          setArtist("");
          setEntry("recommended");
          open("discovery");
        }}
      >
        {discover}
      </Button>
      <MeetupButton viewer={data.viewer} parent={data.parent} lang={lang} />
      <FanProfileButton viewer={data.viewer} parent={data.parent} lang={lang} onEvent={showEvent} />
      <Button variant="ghost" size="sm" onClick={() => open("library")}>
        {library}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => open("catalog")}>
        {f.catalog}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => open("feeds")}>
        {feeds}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => open("queue")}>
        {admin ? l.queue : l.mine} ({pending})
      </Button>
      <Button variant="primary" size="sm" onClick={() => open("form")}>
        {admin ? l.newEvent : l.submit}
      </Button>
      {compact && !data.loading && !data.error && (
        <div className="mt-2 w-full min-w-0 divide-y divide-mu-line rounded-mu-md bg-mu-well/50 px-3">
          {(days.get(date) ?? []).map(({ event, start, end }) => (
            <Button
              key={event.uid + ":" + start}
              variant="ghost"
              className="h-auto min-h-12 w-full justify-start gap-3 px-0 py-2 text-start"
              onClick={() => {
                setAll(false);
                setFocusUid(event.uid);
                open("list");
              }}
            >
              <span className="mu-caption shrink-0 tabular-nums text-mu-text-secondary">
                {dayjs(start).format("YYYY-MM-DD") === date ? dayjs(start).format("HH:mm") : dayjs(start).format("MM/DD")} –{" "}
                {dayjs(end).format("YYYY-MM-DD") === date ? dayjs(end).format("HH:mm") : dayjs(end).format("MM/DD")}
              </span>
              <span className="min-w-0 flex-1 text-start">
                <span className="block truncate mu-label">{event.title}</span>
                {event.location && <span className="block truncate mu-caption text-mu-text-secondary">{event.location}</span>}
              </span>
            </Button>
          ))}
          {!days.get(date)?.length && <p className="py-3 mu-caption text-mu-text-secondary">{l.emptyDay}</p>}
        </div>
      )}
      {data.error && (
        <span role="alert" className="mu-caption text-mu-danger">
          {l.loadError}
        </span>
      )}
      <Dialog.Root
        open={!!screen}
        onOpenChange={(v) => {
          if (!v) open();
        }}
      >
        <Dialog.Popup
          closeLabel={t("common.close")}
          variant={screen === "discovery" ? "bare" : "panel"}
          className={screen === "discovery" ? "star-panel w-[46rem]" : "star-detail"}
        >
          {screen === "discovery" && <StageHeading title={discover} description={l.zone + " · " + zone} close={t("common.close")} />}
          <div
            key={screen}
            className={
              "flex min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain break-words " +
              (screen === "discovery" ? "star-discovery px-4 pb-6 sm:px-7 md:py-5 [&>*]:shrink-0" : "star-content max-h-[78dvh]")
            }
          >
            {screen !== "discovery" && (
              <>
                <Dialog.Title>
                  {screen === "library"
                    ? library
                    : screen === "feeds"
                      ? feeds
                      : screen === "discussion"
                        ? f.discuss
                        : screen === "catalog"
                          ? f.catalog
                          : review
                            ? admin
                              ? l.queue
                              : l.mine
                            : screen === "form"
                              ? editing
                                ? l.edit
                                : l.newEvent
                              : screen === "reject"
                                ? l.reject
                                : screen === "cancel"
                                  ? l.cancel
                                  : l.schedule}
                </Dialog.Title>
                <Dialog.Description>
                  {l.zone} · {zone}
                </Dialog.Description>
              </>
            )}
            {(screen === "list" || screen === "discovery" || screen === "library") && plans.error && (
              <Button onClick={() => void plans.retry()}>{fanCopy[lang].retryPlans}</Button>
            )}
            {screen === "discovery" && (
              <FanDiscovery
                key={data.viewer + "/" + data.parent}
                viewer={data.viewer}
                parent={data.parent}
                lang={lang}
                plans={plans}
                artist={artist}
                entry={entry}
                onArtist={setArtist}
                time={time}
                onEvent={showEvent}
              />
            )}
            {screen === "library" && (
              <ScheduleCatalog
                key={data.viewer + "/" + data.parent}
                viewer={data.viewer}
                parent={data.parent}
                admin={admin}
                lang={lang}
                plans={plans}
                time={time}
                manage={() => open("feeds")}
                onEvent={showEvent}
                pick={(item) => {
                  open("form");
                  setPick(item);
                }}
              />
            )}
            {screen === "feeds" && (
              <ScheduleFeeds
                onEvent={showEvent}
                parent={data.parent}
                viewer={data.viewer}
                admin={admin}
                lang={lang}
                time={time}
                pick={(item) => {
                  open("form");
                  setPick(item);
                }}
              />
            )}
            {screen === "catalog" && (
              <FeaturedEvents
                lang={lang}
                time={time}
                pick={(item) => {
                  open("form");
                  setPick(item);
                }}
              />
            )}
            {screen === "discussion" && selected && (
              <>
                <strong>{selected.title}</strong>
                <Suspense fallback={<Spinner />}>
                  <EventDiscussion space={data.parent} tag={"event/" + selected.uid} title={selected.title} lang={lang} {...occurrence} />
                </Suspense>
              </>
            )}
            {screen === "form" && (
              <form className="flex flex-col gap-3" onSubmit={submit}>
                <Field.Root invalid={!!fieldsState.errors.title}>
                  <Field.Label>{l.title}</Field.Label>
                  <Input
                    name="title"
                    required
                    maxLength={200}
                    defaultValue={selected?.title ?? pick?.title}
                    onChange={() => fieldsState.clear("title")}
                  />
                  {fieldsState.errors.title && <Field.Error match>{fieldsState.errors.title}</Field.Error>}
                </Field.Root>
                <label>
                  {l.location}
                  <Input name="location" maxLength={300} defaultValue={selected?.location ?? pick?.location} />
                </label>
                {pick?.officialDay && (
                  <p className="mu-caption">
                    {fanCopy[lang].sourceDay} · {pick.officialDay}
                  </p>
                )}
                <label>
                  {l.start}
                  <Input name="start" type="datetime-local" required defaultValue={start} onChange={() => fieldsState.clear("end")} />
                </label>
                {pick && !pick.officialDay && !pick.endTime && <p className="mu-caption">{f.endHint}</p>}
                <Field.Root invalid={!!fieldsState.errors.end}>
                  <Field.Label>{l.end}</Field.Label>
                  <Input name="end" type="datetime-local" required defaultValue={end} onChange={() => fieldsState.clear("end")} />
                  {fieldsState.errors.end && <Field.Error match>{fieldsState.errors.end}</Field.Error>}
                </Field.Root>
                <FanFields info={info} lang={lang} invalid={fieldsState.errors.source} clear={() => fieldsState.clear("source")} />
                <label>
                  {l.weeks}
                  <Input name="weeks" type="number" required min={1} max={52} defaultValue={selected?.weeklyCount ?? 1} />
                </label>
                <Field.Root invalid={!!fieldsState.errors.details}>
                  <Field.Label>{l.details}</Field.Label>
                  <Textarea name="details" maxLength={8000} defaultValue={info.notes} onChange={() => fieldsState.clear("details")} />
                  {fieldsState.errors.details && <Field.Error match>{fieldsState.errors.details}</Field.Error>}
                </Field.Root>
                {editing && selected.weeklyCount > 1 && (
                  <p>
                    {l.series} {selected.timeZone}
                  </p>
                )}
                <Button type="submit" variant="primary" disabled={busy}>
                  {editing ? l.save : admin ? l.publish : l.submit}
                </Button>
              </form>
            )}
            {screen === "reject" && selected && (
              <form className="flex flex-col gap-3" onSubmit={submit}>
                <strong>{selected.title}</strong>
                <Field.Root invalid={!!fieldsState.errors.reason}>
                  <Field.Label>{l.reason}</Field.Label>
                  <Textarea name="reason" required maxLength={500} onChange={() => fieldsState.clear("reason")} />
                  {fieldsState.errors.reason && <Field.Error match>{fieldsState.errors.reason}</Field.Error>}
                </Field.Root>
                <Button type="submit" disabled={busy}>
                  {l.reject}
                </Button>
              </form>
            )}
            {screen === "cancel" && selected && (
              <>
                <strong>{selected.title}</strong>
                <p>{time(Date.parse(selected.startTime))}</p>
                {selected.weeklyCount > 1 && <p>{l.series}</p>}
                <Button disabled={busy} onClick={() => void save({ action: "CANCEL", target: selected })}>
                  {l.confirm}
                </Button>
              </>
            )}
            {(review || screen === "list") && (
              <>
                {review && (
                  <div className="flex gap-2 flex-wrap">
                    {(["PENDING", "REJECTED"] as const).map((status) => (
                      <Button
                        key={status}
                        variant={queueFilter === status ? "primary" : "ghost"}
                        aria-pressed={queueFilter === status}
                        disabled={busy}
                        onClick={() => setQueueFilter(status)}
                      >
                        {status === "PENDING" ? l.pending : l.rejected} ({status === "PENDING" ? pending : submissions.length - pending})
                      </Button>
                    ))}
                  </div>
                )}
                {!review && (
                  <div className="flex items-center justify-between">
                    {origin && !all ? (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setEntry(origin);
                          setArtist("");
                          setFocusUid(undefined);
                          open("discovery");
                        }}
                      >
                        ‹ {origin === "talk" ? fanCopy[lang].discussions : fanCopy[lang].sections[origin]}
                      </Button>
                    ) : (
                      <strong>{all ? month : date}</strong>
                    )}
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setFocusUid(undefined);
                        setAll(!all);
                      }}
                    >
                      {all ? date : l.all}
                    </Button>
                  </div>
                )}
                {!review && all && (
                  <>
                    <Categories filter kind={category} onChange={setCategory} lang={lang} />
                    <Input
                      type="search"
                      aria-label={f.search}
                      placeholder={f.search}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </>
                )}
                {!data.loading && !data.error && !rows.length && (
                  <p>
                    {review ? l.none : all ? (query || category !== "general" ? f.empty : l.empty) : focusUid ? l.unavailable : l.emptyDay}
                  </p>
                )}
                {rows.map(({ event, start, end, key }) => (
                  <article key={key} className="flex flex-col gap-2 border-t border-mu-line py-3 break-words">
                    <strong>{event.title}</strong>
                    <p className="mu-caption">
                      {lang === "ja" && readFanInfo(event.description).kind === "concert" ? (
                        <>
                          開演 {time(start)}
                          <span className="ms-2 inline-block">
                            終演 {dayjs(start).isSame(end, "day") ? dayjs(end).format("HH:mm") : time(end)}
                          </span>
                        </>
                      ) : (
                        <>
                          {time(start)} – {time(end)}
                        </>
                      )}
                    </p>
                    {event.weeklyCount > 1 && (
                      <p>
                        {l.weekly} × {event.weeklyCount} · {event.timeZone}
                      </p>
                    )}
                    {event.location && <p>{event.location}</p>}
                    <FanDetails
                      info={readFanInfo(event.description)}
                      lang={lang}
                      findArtist={
                        review
                          ? undefined
                          : (name) => {
                              setArtist(name);
                              open("discovery");
                            }
                      }
                    />
                    <p className="mu-caption text-mu-text-secondary">
                      {event.creator.replace(/^users\//, "@")} {review && (event.state === "PENDING" ? l.pending : l.rejected)}
                    </p>
                    {!review && (
                      <Attendance ended={end <= Date.now()} uid={event.uid} plans={plans} lang={lang} series={event.weeklyCount > 1} />
                    )}
                    {event.reviewNote && <p>{event.reviewNote}</p>}
                    {!review && (
                      <ReminderControl key={event.uid + ":" + event.reminderMinutes} event={event} reminder={data.reminder} lang={lang} />
                    )}
                    <div className="star-event-actions flex flex-wrap gap-2">
                      {!review && (
                        <Button
                          variant="primary"
                          onClick={() => {
                            setOccurrence({ start, end });
                            open("discussion", event);
                          }}
                        >
                          {f.discuss}
                        </Button>
                      )}
                      {admin && event.state === "PENDING" && (
                        <>
                          <Button variant="primary" disabled={busy} onClick={() => void save({ action: "APPROVE", target: event })}>
                            {l.approve}
                          </Button>
                          <Button disabled={busy} onClick={() => open("reject", event)}>
                            {l.reject}
                          </Button>
                        </>
                      )}
                      {admin && !review && (
                        <>
                          <Button onClick={() => open("form", event)}>{l.edit}</Button>
                          <Button variant="ghost" onClick={() => open("cancel", event)}>
                            {l.cancel}
                          </Button>
                        </>
                      )}
                      {!admin && event.state === "REJECTED" && <Button onClick={() => open("form", event)}>{l.copy}</Button>}
                    </div>
                  </article>
                ))}
              </>
            )}
            {selected && (
              <Button variant="ghost" disabled={busy} onClick={() => open(selected.state === "PUBLISHED" ? "list" : "queue")}>
                {l.back}
              </Button>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Root>
    </div>
  );
}
