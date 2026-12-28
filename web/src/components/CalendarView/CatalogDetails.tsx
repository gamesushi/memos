import { Button, Spinner } from "@usememos/ui";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { useScheduleCatalog } from "@/hooks/useScheduleCatalog";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import type { ScheduleCatalogProfile, ScheduleCatalogStats } from "@/types/proto/api/space_service_pb";

const EventDiscussion = lazy(() => import("./EventDiscussion"));

export type CatalogFocus = { kind: "ARTISTS" | "VENUES"; profile: ScheduleCatalogProfile };

type Navigation = {
  lang: FanLocale;
  openProfile: (focus: CatalogFocus) => void;
  openYear: (year: string) => void;
};

export function CatalogDiscussion({
  space,
  tag,
  start,
  end,
  title,
  lang,
  children,
}: {
  space: string;
  tag: string;
  start?: string;
  end?: string;
  title: string;
  lang: FanLocale;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!tag && !children) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="star-discuss-actions flex flex-wrap items-center gap-2">
        {children}
        {tag && (
          <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? fanCopy[lang].hideDiscussion : fanCopy[lang].discussion}
          </Button>
        )}
      </div>
      {tag && open && (
        <Suspense fallback={<Spinner />}>
          <EventDiscussion
            key={space + ":" + tag}
            space={space}
            tag={tag}
            title={title}
            lang={lang}
            start={start ? Date.parse(start) : undefined}
            end={end ? Date.parse(end) : undefined}
          />
        </Suspense>
      )}
    </div>
  );
}

export function ProfileStats({
  viewer,
  parent,
  focus,
  ...navigation
}: Navigation & { viewer: string; parent: string; focus: CatalogFocus }) {
  const artist = focus.kind === "ARTISTS";
  const key = focus.profile.key;
  const stats = useScheduleCatalog(viewer, parent, "STATS", "", artist ? key : "", artist ? "" : key, 0);
  if (stats.isLoading) return <Spinner />;
  if (stats.isError)
    return (
      <Button size="sm" variant="ghost" onClick={() => void stats.refetch()}>
        {fanCopy[navigation.lang].retryStats}
      </Button>
    );
  return stats.data?.stats && <CatalogStats {...navigation} kind={focus.kind} stats={stats.data.stats} />;
}

export function CatalogStats({
  stats,
  kind,
  lang,
  openYear,
  openProfile,
}: Navigation & { stats: ScheduleCatalogStats; kind?: CatalogFocus["kind"] }) {
  const [all, setAll] = useState(false);
  if (!stats.eventCount) return <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].emptyArchive}</p>;
  const artist = kind === "ARTISTS";
  const venue = kind === "VENUES";
  const metrics = [
    { label: fanCopy[lang].indexed, value: stats.eventCount },
    { label: fanCopy[lang].fromToday, value: stats.upcomingCount },
    { label: artist ? fanCopy[lang].coArtists : fanCopy[lang].performers, value: stats.artistCount },
  ];
  if (!venue) metrics.push({ label: fanCopy[lang].venues, value: stats.venueCount });
  const peak = Math.max(1, ...stats.years.map((y) => y.eventCount));
  const ranking = (title: string, list: ScheduleCatalogProfile[], type: CatalogFocus["kind"]) =>
    list.length > 0 && (
      <div className="flex min-w-0 flex-col gap-1">
        <strong className="mu-label">{title}</strong>
        {list.map((p) => (
          <Button
            key={p.key}
            variant="ghost"
            size="sm"
            className="h-auto w-full justify-between gap-2 py-1.5 text-start"
            onClick={() => openProfile({ kind: type, profile: p })}
          >
            <span className="min-w-0 whitespace-normal break-words">{p.name}</span>
            <span className="mu-caption shrink-0 tabular-nums text-mu-text-secondary">{fanCopy[lang].eventCount(p.eventCount)}</span>
          </Button>
        ))}
      </div>
    );
  return (
    <div className="flex flex-col gap-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong className="mu-label">{fanCopy[lang].coverage}</strong>
        <span className="mu-caption tabular-nums text-mu-text-secondary">
          {stats.firstDay} – {stats.lastDay}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        {metrics.map((m) => (
          <div key={m.label} className="rounded-mu-md border border-mu-line bg-mu-surface px-3 py-2">
            <dt className="mu-caption text-mu-text-secondary">{m.label}</dt>
            <dd className="mu-heading tabular-nums">{m.value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-1">
        <strong className="mu-label">{fanCopy[lang].byYear}</strong>
        {(all ? stats.years : stats.years.slice(0, 5)).map((y) => (
          <Button
            key={y.year}
            variant="ghost"
            size="sm"
            className="w-full justify-between gap-3 tabular-nums"
            onClick={() => openYear(y.year)}
          >
            <span>{y.year}</span>
            <span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-mu-sm bg-mu-well">
              <span
                className="block h-full min-w-px rounded-mu-sm bg-mu-text-secondary"
                style={{ width: (100 * y.eventCount) / peak + "%" }}
              />
            </span>
            <span>{fanCopy[lang].eventCount(y.eventCount)}</span>
          </Button>
        ))}
        {stats.years.length > 5 && (
          <Button variant="ghost" size="sm" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? fanCopy[lang].fewerYears : fanCopy[lang].allYears}
          </Button>
        )}
      </div>
      {ranking(artist ? fanCopy[lang].frequentArtists : fanCopy[lang].mostAppearances, stats.topArtists, "ARTISTS")}
      {ranking(artist ? fanCopy[lang].frequentVenues : fanCopy[lang].busiestVenues, stats.topVenues, "VENUES")}
      <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].statsHint}</p>
    </div>
  );
}
