import { Badge } from "@usememos/ui";
import { ClockIcon, MapPinIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { fanLocale } from "@/lib/fan-locale";
import { meetupCopy, type parseMeetup } from "@/lib/fan-meetups";

export function MeetupHeading({ meetup }: { meetup: NonNullable<ReturnType<typeof parseMeetup>> }) {
  const { i18n } = useTranslation();
  const lang = fanLocale(i18n.language);
  const l = meetupCopy[lang];
  return (
    <div className="mb-2 flex w-full flex-col gap-2 wrap-anywhere rounded-mu-xl border border-mu-line bg-mu-well p-3">
      <Badge className="self-start">{l[meetup.kind]}</Badge>
      <strong className="mu-label font-bold">{meetup.title}</strong>
      {meetup.kind !== "album" && (
        <>
          <div className="mu-label flex items-center gap-2">
            <ClockIcon className="mu-icon shrink-0 text-mu-accent" />
            <span className="mu-visually-hidden">{l.when}</span>
            <time dateTime={new Date(meetup.deadline).toISOString()}>
              {new Intl.DateTimeFormat(lang, {
                month: "short",
                day: "numeric",
                weekday: "short",
                hour: "2-digit",
                minute: "2-digit",
                timeZoneName: "short",
              }).format(meetup.deadline)}
            </time>
          </div>
          {!meetup.moderated && (
            <div className="mu-body flex items-center gap-2">
              <MapPinIcon className="mu-icon shrink-0 text-mu-accent" />
              <span className="mu-visually-hidden">{l.where}</span>
              <span>{meetup.place}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
