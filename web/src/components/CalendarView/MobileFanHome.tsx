import { Button, buttonClasses, Dialog, Spinner } from "@usememos/ui";
import dayjs from "dayjs";
import { BellIcon, CalendarHeartIcon, CalendarPlusIcon, ChevronRightIcon, CompassIcon, MapPinIcon, MessagesSquareIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link } from "react-router-dom";
import { useFanPlans, useUpcomingEvents } from "@/hooks/useFanPlans";
import { useUnreadInbox } from "@/hooks/useUnreadInbox";
import { getCurrentMonth } from "@/lib/calendar-utils";
import { activityCopy } from "@/lib/fan-activity";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { meetupCopy } from "@/lib/fan-meetups";
import { buildCollectionPath, ROUTES } from "@/router/routes";
import { FanProfileButton } from "./FanProfileButton";
import { MeetupButton } from "./MeetupButton";
import { buildCalendarPath } from "./paths";
import { StarStage } from "./StarStage";

const EventDiscussion = lazy(() => import("./EventDiscussion"));

type Props = { viewer: string; parent: string; lang: FanLocale; title: string };

export default function MobileFanHome({ parent, viewer, lang, title }: Props) {
  const copy = fanCopy[lang];
  const inbox = useUnreadInbox();
  const calendar = buildCollectionPath(buildCalendarPath(getCurrentMonth()), parent);
  const actions = [
    { entry: true, icon: CompassIcon, label: copy.mobile.discover, name: copy.discoverEvents },
    { entry: "mine", icon: CalendarHeartIcon, label: copy.mobile.plans, name: copy.sections.mine },
    { entry: "talk", icon: MessagesSquareIcon, label: copy.mobile.talk, name: copy.discussions },
  ];
  return (
    <div className="star-mobile mb-3 flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-mu-2xl border border-mu-line bg-mu-surface">
        <StarStage>
          <strong className="mu-heading max-w-full truncate font-bold">{title}</strong>
        </StarStage>
        <div className="absolute top-2 end-2">
          <Link
            to={ROUTES.INBOX}
            aria-label={activityCopy[lang].title + " · " + inbox.label}
            className={buttonClasses({ size: "sm", variant: "neutral", shape: "pill" }) + " min-h-11 min-w-11"}
          >
            <BellIcon className="mu-icon" />
            {inbox.count > 0 && <span className="mu-caption font-bold text-(--star-pink)">{inbox.text}</span>}
          </Link>
        </div>
        <nav aria-label={copy.groupEvents} className="star-actions grid grid-cols-5 p-1">
          {actions.map(({ entry, label, name, icon: Icon }) => (
            <Link
              key={name}
              aria-label={name}
              className={buttonClasses({ variant: "ghost", size: "sm" })}
              to={calendar}
              state={{ discover: entry }}
            >
              <Icon className="mu-icon" />
              <span>{label}</span>
            </Link>
          ))}
          <MeetupButton viewer={viewer} parent={parent} lang={lang} compact />
          <FanProfileButton viewer={viewer} parent={parent} lang={lang} compactLabel={meetupCopy[lang].shortDiary} />
        </nav>
      </div>
      <NextEvent parent={parent} viewer={viewer} lang={lang} />
    </div>
  );
}

function NextEvent({ viewer, parent, lang }: Omit<Props, "title">) {
  const plans = useFanPlans(viewer, parent, true, lang);
  const events = useUpcomingEvents(viewer, parent, true);
  const [thread, setThread] = useState<{ uid: string; title: string; start: number; end: number }>();
  const copy = fanCopy[lang];
  const now = dayjs();
  const upcoming = events.isError ? [] : events.data?.filter(({ start }) => Date.parse(start) >= now.valueOf());
  const confirmed = upcoming?.find(({ event }) => ["GOING", "TICKETED"].includes(plans.attendance[event.uid]));
  const next = confirmed ?? upcoming?.[0];
  const date = dayjs(next?.start);
  const day = date.format("YYYY-MM-DD");
  return (
    <>
      {events.isSuccess && !next && (
        <div className="star-ticket flex flex-wrap items-center gap-2 rounded-mu-xl p-3">
          <p className="mu-body min-w-0 flex-1 basis-32">{copy.mobile.empty}</p>
          <Link
            className={buttonClasses({ variant: "primary" }) + " min-h-11"}
            to={buildCollectionPath(buildCalendarPath(getCurrentMonth()), parent)}
            state={{ newSchedule: true }}
          >
            <CalendarPlusIcon className="mu-icon" />
            {copy.schedule.newEvent}
          </Link>
        </div>
      )}
      {next && (
        <div className="star-ticket flex min-w-0 items-stretch overflow-hidden rounded-mu-xl">
          <Link
            className="mu-focus flex min-w-0 flex-1 items-stretch rounded-mu-lg border border-transparent"
            to={buildCollectionPath(buildCalendarPath(day.slice(0, 7), day), parent)}
            state={{ scheduleUid: next.event.uid }}
          >
            <time dateTime={next.start} className="star-stub flex w-19 shrink-0 flex-col items-center justify-center gap-0.5 tabular-nums">
              <span className="mu-caption font-bold">{copy.mobile.countdown(date.startOf("day").diff(now.startOf("day"), "day"))}</span>
              <strong className="mu-heading font-bold">{date.format("M/D")}</strong>
              <span className="mu-caption">
                {date.toDate().toLocaleDateString(lang, { weekday: "short" })} {date.format("HH:mm")}
              </span>
            </time>
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 py-3 ps-3">
              <span className="mu-caption flex items-center font-bold text-(--accent)">
                {confirmed ? copy.mobile.next : copy.mobile.soon}
                <ChevronRightIcon className="mu-icon-sm" />
              </span>
              <strong className="mu-label line-clamp-2 wrap-anywhere font-bold">{next.event.title}</strong>
              {next.event.location && (
                <span className="mu-caption flex items-center gap-1 text-mu-text-secondary">
                  <MapPinIcon className="mu-icon-xs shrink-0" />
                  <span className="truncate">{next.event.location}</span>
                </span>
              )}
            </div>
          </Link>
          <Button
            variant="ghost"
            className="me-1 min-h-11 min-w-11 self-center text-(--accent)"
            aria-label={copy.discussion}
            icon={<MessagesSquareIcon />}
            onClick={() => setThread({ uid: next.event.uid, title: next.event.title, start: date.valueOf(), end: next.end })}
          />
        </div>
      )}
      <Dialog.Root
        open={!!thread}
        onOpenChange={(open) => {
          if (!open) setThread(undefined);
        }}
      >
        <Dialog.Popup closeLabel={copy.close} className="star-detail">
          <Dialog.Title>{copy.discussion}</Dialog.Title>
          <Dialog.Description>{thread?.title}</Dialog.Description>
          {thread && (
            <Suspense fallback={<Spinner />}>
              <EventDiscussion
                space={parent}
                tag={"event/" + thread.uid}
                title={thread.title}
                lang={lang}
                start={thread.start}
                end={thread.end}
              />
            </Suspense>
          )}
        </Dialog.Popup>
      </Dialog.Root>
    </>
  );
}
