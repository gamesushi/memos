import { Badge, Button, Field, Input, Spinner } from "@usememos/ui";
import { HeartIcon, PencilIcon } from "lucide-react";
import { useState } from "react";
import { useFanCards } from "@/hooks/useFanSocial";
import type { FanLocale } from "@/lib/fan-locale";
import { meetupCopy } from "@/lib/fan-meetups";
import { socialCopy } from "@/lib/fan-social";
import type { FanCard } from "@/types/proto/api/space_service_pb";

export default function FanCards({ viewer, parent, lang }: { viewer: string; parent: string; lang: FanLocale }) {
  const l = socialCopy[lang];
  const { query, save } = useFanCards(viewer, parent, lang);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [intro, setIntro] = useState("");
  const [common, setCommon] = useState(false);
  const [limit, setLimit] = useState(12);
  if (query.isError || query.isPaused) return <Button onClick={() => void query.refetch()}>{meetupCopy[lang].retry}</Button>;
  if (!query.data) return <Spinner />;
  const { cards, following } = query.data;
  const mine = cards.find((c) => c.member?.user === viewer);
  const peers = cards
    .filter((c) => c.member?.user !== viewer && (!common || c.commonArtists.length))
    .sort((a, b) => b.commonArtists.length - a.commonArtists.length);
  const submit = (artists: string[]) =>
    save.mutate({ artists, introduction: artists.length ? intro : "" }, { onSuccess: () => setEditing(false) });
  const card = (c: FanCard, own = false) => (
    <article key={c.member?.user} className="star-ticket flex flex-col gap-2 rounded-mu-xl border border-mu-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mu-label font-bold">{c.member?.nickname || c.member?.user.replace(/^users\//, "@")}</strong>
        {c.member?.nickname && <span className="mu-caption text-mu-text-secondary">{c.member.user.replace(/^users\//, "@")}</span>}
        {own && <Badge>{l.mine}</Badge>}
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
      {mine && card(mine, true)}
      {following.length ? (
        <Button
          className="min-h-11"
          variant="primary"
          icon={<PencilIcon />}
          onClick={() => {
            setSelected(mine?.artists ?? []);
            setIntro(mine?.introduction ?? "");
            setEditing(true);
          }}
        >
          {mine ? l.edit : l.create}
        </Button>
      ) : (
        <p className="mu-body">{l.noFollows}</p>
      )}
      <div className="flex flex-wrap gap-1">
        {[false, true].map((value) => (
          <Button
            key={String(value)}
            size="sm"
            className="min-h-11"
            variant={common === value ? "neutral" : "ghost"}
            aria-pressed={common === value}
            onClick={() => {
              setCommon(value);
              setLimit(12);
            }}
          >
            {value ? l.sharedOnly : l.all}
          </Button>
        ))}
      </div>
      {peers.length === 0 && <p className="mu-body text-mu-text-secondary">{common ? meetupCopy[lang].empty : l.noCards}</p>}
      {peers.slice(0, limit).map((c) => card(c))}
      {limit < peers.length && <Button onClick={() => setLimit(limit + 12)}>{l.more}</Button>}
    </>
  );
}
