import { Button, Field, Input, Link, Spinner } from "@usememos/ui";
import { useState } from "react";
import { useFieldErrors } from "@/hooks/useFieldErrors";
import { useScheduleFeeds } from "@/hooks/useScheduleFeeds";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { type Featured, sourceURL } from "./fanEvents";

function actorId(value: string) {
  const text = value.trim();
  if (/^[1-9]\d{0,9}$/.test(text)) return text;
  try {
    const url = new URL(text);
    if (url.origin !== "https://www.eventernote.com" || url.username || url.password) return;
    return /^\/actors\/(?:[^/]+\/)?([1-9]\d{0,9})\/?$/.exec(url.pathname)?.[1];
  } catch {
    return;
  }
}

type Props = {
  onEvent: (start: string, uid: string) => void;
  viewer: string;
  parent: string;
  admin: boolean;
  lang: FanLocale;
  time: (ts: number) => string;
  pick: (draft: Featured) => void;
};
export function ScheduleFeeds({ onEvent, viewer, parent, admin, lang, time, pick }: Props) {
  const { query, toggle } = useScheduleFeeds(viewer, parent, lang);
  const [profile, setProfile] = useState("");
  const field = useFieldErrors<"profile">();
  const id = actorId(profile);
  const actors = query.data?.feeds.filter((f) => f.source.startsWith("eventernote:") && f.enabled) ?? [];
  const atLimit = actors.length >= 24;
  const names: Record<string, string> = {
    comiket: lang === "ja" ? "コミックマーケット" : "Comiket",
    nana: "水樹奈々",
    lovelive: lang === "ja" ? "ラブライブ！" : "Love Live!",
    calendar: fanCopy[lang].organizer,
  };
  const status: Record<string, string> = fanCopy[lang].feedStatus;
  if (query.isLoading) return <Spinner />;
  if (query.isError) return <Button onClick={() => void query.refetch()}>{fanCopy[lang].retryFeeds}</Button>;
  return (
    <>
      <p className="mu-caption text-mu-text-secondary">{admin ? fanCopy[lang].feedsHint : fanCopy[lang].adminOnly}</p>
      {admin && (
        <form
          className="flex flex-col gap-2 rounded-mu-md bg-mu-well/50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!id) return field.set("profile", fanCopy[lang].profileError);
            const source = "eventernote:" + id;
            if (actors.some((f) => f.source === source)) return field.set("profile", fanCopy[lang].alreadySubscribed);
            toggle.mutate({ source, enabled: true }, { onSuccess: () => setProfile("") });
          }}
        >
          <Field.Root invalid={!!field.errors.profile}>
            <Field.Label>{fanCopy[lang].artistUrl}</Field.Label>
            <Input
              placeholder="https://www.eventernote.com/actors/28"
              value={profile}
              maxLength={1024}
              onChange={(e) => {
                setProfile(e.target.value);
                field.clear("profile");
              }}
            />
            {field.errors.profile && <Field.Error match>{field.errors.profile}</Field.Error>}
          </Field.Root>
          <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].communityInfo}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href={id ? "https://www.eventernote.com/actors/" + id : "https://www.eventernote.com/actors/"}
              target="_blank"
              rel="noopener noreferrer"
            >
              {id ? fanCopy[lang].checkArtist : fanCopy[lang].findArtists} ↗
            </Link>
            <Button type="submit" size="sm" disabled={toggle.isPending || atLimit}>
              {fanCopy[lang].publishFeed} · {actors.length}/24
            </Button>
          </div>
          {atLimit && <p className="mu-caption">{fanCopy[lang].pauseFirst}</p>}
        </form>
      )}
      {query.data?.feeds.map((feed) => {
        const actor = /^eventernote:([1-9]\d{0,9})$/.exec(feed.source)?.[1];
        return (
          <section key={feed.source} className="flex flex-col gap-2 border-t border-mu-line py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {actor ? (
                <Link href={"https://www.eventernote.com/actors/" + actor} target="_blank" rel="noopener noreferrer">
                  Eventernote · {feed.artist || "#" + actor} ↗
                </Link>
              ) : (
                <strong>{names[feed.source]}</strong>
              )}
              {admin && (
                <Button
                  size="sm"
                  variant={feed.enabled ? "ghost" : "primary"}
                  disabled={toggle.isPending || (!!actor && !feed.enabled && atLimit)}
                  onClick={() => toggle.mutate({ source: feed.source, enabled: !feed.enabled })}
                >
                  {feed.enabled ? fanCopy[lang].pause : fanCopy[lang].enable}
                </Button>
              )}
            </div>
            <p className="mu-caption">
              {status[feed.status]}
              {feed.syncedAt && " · " + time(Date.parse(feed.syncedAt))}
            </p>
            {feed.enabled && feed.nextCheck && (
              <p className="mu-caption text-mu-text-secondary">
                {fanCopy[lang].nextCheck} · {time(Date.parse(feed.nextCheck))}
              </p>
            )}
            {feed.enabled && feed.source === "lovelive" && <p className="mu-caption">{fanCopy[lang].sourceWarning}</p>}
            {feed.items.map((item) => {
              const url = sourceURL(item.url);
              return (
                <div key={item.uid || item.date + item.title + item.url} className="flex flex-col gap-1 rounded-mu-md bg-mu-well/50 p-3">
                  <span className="mu-caption text-mu-text-secondary">
                    {item.date} · {status[item.status]}
                  </span>
                  {url ? (
                    <Link href={url} target="_blank" rel="noopener noreferrer">
                      {item.title} ↗
                    </Link>
                  ) : (
                    <span>{item.title}</span>
                  )}
                  {item.startTime && (
                    <span className="mu-caption">
                      {time(Date.parse(item.startTime))}
                      {item.endTime && " – " + time(Date.parse(item.endTime))}
                    </span>
                  )}
                  {item.doors && (
                    <span className="mu-caption">
                      {fanCopy[lang].doors} · {item.doors}
                    </span>
                  )}
                  {item.venue && <span className="mu-caption">{item.venue}</span>}
                  {item.artists && <span className="mu-caption text-mu-text-secondary">{item.artists}</span>}
                  {item.uid && item.status === "SYNCED" && item.startTime && (
                    <Button variant="ghost" size="sm" onClick={() => onEvent(item.startTime, item.uid)}>
                      {fanCopy[lang].openDiscussion}
                    </Button>
                  )}
                  {item.status === "DATE_ONLY" && (
                    <Button
                      size="sm"
                      onClick={() =>
                        pick({
                          title: item.title,
                          location: item.venue || (feed.source === "comiket" ? "東京ビッグサイト" : ""),
                          startTime: item.startTime || "",
                          officialDay: item.date,
                          info: {
                            kind: item.kind === "convention" || feed.source === "comiket" ? "convention" : "concert",
                            source: url,
                            artists: item.artists || (feed.source === "nana" ? "水樹奈々" : ""),
                            doors: item.doors,
                            notes: item.notes || "",
                          },
                        })
                      }
                    >
                      {fanCopy[lang].addTimes}
                    </Button>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
}
