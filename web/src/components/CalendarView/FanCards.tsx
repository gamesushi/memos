import { Badge, Button, Field, Input, Spinner, Switch } from "@usememos/ui";
import { CheckIcon, ChevronDownIcon, HeartIcon, PencilIcon, TicketIcon, UserPlusIcon } from "lucide-react";
import { useState } from "react";
import { useFanCards } from "@/hooks/useFanCards";
import { cardCopy } from "@/lib/fan-cards";
import type { FanLocale } from "@/lib/fan-locale";
import { meetupCopy } from "@/lib/fan-meetups";
import type { FanCard } from "@/types/proto/api/space_service_pb";

import FanFriendFeed from "./FanFriendFeed";

const tabs = ["all", "sharedOnly", "following", "stream"] as const;

export default function FanCards({ viewer, parent, lang }: { viewer: string; parent: string; lang: FanLocale }) {
  const l = cardCopy[lang];
  const { query, save, follow } = useFanCards(viewer, parent, lang);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [intro, setIntro] = useState("");
  const [tab, setTab] = useState<(typeof tabs)[number]>("all");
  const [allow, setAllow] = useState(false);
  const [limit, setLimit] = useState(12);
  if (query.isError || query.isPaused) return <Button onClick={() => void query.refetch()}>{meetupCopy[lang].retry}</Button>;
  if (!query.data) return <Spinner />;
  const { cards, following } = query.data;
  const mine = cards.find((c) => c.member?.user === viewer);
  const friends = cards.flatMap((c) => (c.isFollowing && c.member ? [c.member.user] : []));
  const peers = cards
    .filter((c) => c.member?.user !== viewer && (tab !== "sharedOnly" || c.commonArtists.length) && (tab !== "following" || c.isFollowing))
    .sort((a, b) => b.commonArtists.length - a.commonArtists.length || b.sharedConcertCount - a.sharedConcertCount);
  const submit = (artists: string[]) =>
    save.mutate(
      { artists, allowFollow: !!artists.length && allow, introduction: artists.length ? intro : "" },
      { onSuccess: () => setEditing(false) },
    );
  const card = (c: FanCard, own = false) => (
    <article key={c.member?.user} className="star-ticket flex flex-col gap-2 rounded-mu-xl border border-mu-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mu-label font-bold">{c.member?.nickname || c.member?.user.replace(/^users\//, "@")}</strong>
        {c.member?.nickname && <span className="mu-caption text-mu-text-secondary">{c.member.user.replace(/^users\//, "@")}</span>}
        {own && <Badge>{l.mine}</Badge>}
        {!own && c.member && c.allowFollow && (
          <Button
            className="ml-auto min-h-11"
            icon={c.isFollowing ? <CheckIcon /> : <UserPlusIcon />}
            variant={c.isFollowing ? "neutral" : "primary"}
            aria-pressed={c.isFollowing}
            aria-label={(c.isFollowing ? l.unfollow : l.follow) + " · @" + c.member.user.slice(6)}
            disabled={follow.isPending}
            onClick={() => c.member && follow.mutate({ user: c.member.user, follow: !c.isFollowing })}
          >
            {c.isFollowing ? l.following : l.follow}
          </Button>
        )}
      </div>
      {c.introduction && <p className="mu-body">{c.introduction}</p>}
      <div className="flex flex-wrap gap-1">
        {c.artists.map((artist) => (
          <span key={artist} className="mu-caption rounded-mu-lg bg-mu-surface px-2 py-1">
            {artist}
          </span>
        ))}
      </div>
      {!own && c.commonArtists.length > 0 && (
        <p className="mu-label text-(--star-ink)">
          <HeartIcon className="mu-icon mr-1 inline" />
          {l.shared} · {c.commonArtists.join("、")}
        </p>
      )}
      {!own && c.sharedConcertCount > 0 && (
        <details className="group rounded-mu-lg bg-mu-surface px-3">
          <summary className="mu-focus mu-label flex min-h-11 cursor-pointer items-center gap-2 rounded-mu-md border border-transparent">
            <TicketIcon className="mu-icon" />
            {l.concerts} · {c.sharedConcertCount}
            <ChevronDownIcon aria-hidden="true" className="mu-icon ml-auto group-open:rotate-180" />
          </summary>
          {c.sharedConcertCount > c.sharedConcerts.length && <p className="mu-caption mb-2 text-mu-text-secondary">{l.recent}</p>}
          <ul className="flex flex-col gap-2 pb-3">
            {c.sharedConcerts.map((show, i) => (
              <li className="mu-body" key={show.startTime + i}>
                <time dateTime={show.startTime} className="mu-caption mr-2 text-mu-text-secondary">
                  {new Date(show.startTime).toLocaleDateString(lang, { timeZone: "Asia/Tokyo" })}
                </time>
                {show.title}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
  if (editing)
    return (
      <>
        <p className="mu-body">{l.hint}</p>
        <div className="flex flex-wrap gap-2">
          {following.map((artist) => {
            const on = selected.includes(artist);
            return (
              <Button
                key={artist}
                variant={on ? "primary" : "neutral"}
                className="min-h-11 max-w-full whitespace-normal"
                aria-pressed={on}
                disabled={save.isPending || (!on && selected.length >= 5)}
                onClick={() => setSelected(on ? selected.filter((a) => a !== artist) : [...selected, artist])}
              >
                {artist}
              </Button>
            );
          })}
        </div>
        <Field.Root>
          <Field.Label>{l.intro}</Field.Label>
          <Input value={intro} maxLength={120} onChange={(event) => setIntro(event.target.value)} />
        </Field.Root>
        <label className="mu-label flex min-h-11 items-center justify-between gap-2">
          {l.allow}
          <Switch aria-label={l.allow} checked={allow} disabled={save.isPending} onCheckedChange={setAllow} />
        </label>
        <p className="mu-caption text-mu-text-secondary">{l.consent}</p>
        <Button variant="primary" className="min-h-11" disabled={!selected.length || save.isPending} onClick={() => submit(selected)}>
          {l.show}
        </Button>
        {mine && (
          <Button className="min-h-11" disabled={save.isPending} onClick={() => submit([])}>
            {l.hide}
          </Button>
        )}
        <Button variant="ghost" className="min-h-11" disabled={save.isPending} onClick={() => setEditing(false)}>
          {l.cancel}
        </Button>
      </>
    );
  return (
    <>
      <div className="grid grid-cols-4 gap-0.5 rounded-mu-xl border border-mu-line bg-mu-surface p-1">
        {tabs.map((value) => (
          <Button
            key={value}
            size="sm"
            className="min-h-11 min-w-0 px-0.5"
            variant={tab === value ? "primary" : "ghost"}
            aria-pressed={tab === value}
            onClick={() => {
              setTab(value);
              setLimit(12);
            }}
          >
            {l[value]}
          </Button>
        ))}
      </div>
      {tab === "all" && mine && card(mine, true)}
      {tab === "all" &&
        (following.length ? (
          <Button
            className="min-h-11"
            variant="primary"
            icon={<PencilIcon />}
            onClick={() => {
              setSelected(mine?.artists ?? []);
              setAllow(!!mine?.allowFollow);
              setIntro(mine?.introduction ?? "");
              setEditing(true);
            }}
          >
            {mine ? l.edit : l.create}
          </Button>
        ) : (
          <p className="mu-body">{l.noFollows}</p>
        ))}
      {tab === "stream" ? (
        <FanFriendFeed parent={parent} users={friends} lang={lang} />
      ) : (
        <>
          <p className="mu-caption text-mu-text-secondary">{l.privacy}</p>
          {!peers.length && (
            <p className="mu-body text-mu-text-secondary">
              {tab === "following" ? l.noFriends : tab === "sharedOnly" ? l.noCommon : l.noCards}
            </p>
          )}
          {peers.slice(0, limit).map((c) => card(c))}
          {limit < peers.length && <Button onClick={() => setLimit(limit + 12)}>{l.more}</Button>}
        </>
      )}
    </>
  );
}
