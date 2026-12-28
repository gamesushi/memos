import { Button, Spinner } from "@usememos/ui";
import { lazy, Suspense, useState } from "react";
import { useScheduleCatalog } from "@/hooks/useScheduleCatalog";
import type { ScheduleCatalogProfile, ScheduleCatalogStats } from "@/types/proto/api/space_service_pb";

const EventDiscussion = lazy(() => import("./EventDiscussion"));

export type CatalogFocus = { kind: "ARTISTS" | "VENUES"; profile: ScheduleCatalogProfile };

type Navigation = {
  zh: boolean;
  openProfile: (focus: CatalogFocus) => void;
  openYear: (year: string) => void;
};

export function CatalogDiscussion({ space, tag, title, zh }: { space: string; tag: string; title: string; zh: boolean }) {
  const [open, setOpen] = useState(false);
  if (!tag) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Button variant="ghost" size="sm" className="self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? (zh ? "收起群内讨论" : "Hide space discussion") : zh ? "群内讨论" : "Space discussion"}
      </Button>
      {open && (
        <Suspense fallback={<Spinner />}>
          <EventDiscussion key={space + ":" + tag} space={space} tag={tag} title={title} zh={zh} />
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
        {navigation.zh ? "统计加载失败，点击重试" : "Retry loading statistics"}
      </Button>
    );
  return stats.data?.stats && <CatalogStats {...navigation} kind={focus.kind} stats={stats.data.stats} />;
}

export function CatalogStats({
  stats,
  kind,
  zh,
  openYear,
  openProfile,
}: Navigation & { stats: ScheduleCatalogStats; kind?: CatalogFocus["kind"] }) {
  const [all, setAll] = useState(false);
  if (!stats.eventCount)
    return (
      <p className="mu-caption text-mu-text-secondary">
        {zh ? "Eventernote 档案尚无对应场次。" : "No matching events in the Eventernote archive yet."}
      </p>
    );
  const artist = kind === "ARTISTS";
  const venue = kind === "VENUES";
  const metrics = [
    { label: zh ? "已收录演出" : "Events", value: stats.eventCount },
    { label: zh ? "今日及以后" : "Today and later", value: stats.upcomingCount },
    { label: artist ? (zh ? "同台艺人" : "Co-performers") : zh ? "出演艺人" : "Artists", value: stats.artistCount },
  ];
  if (!venue) metrics.push({ label: zh ? "演出场馆" : "Venues", value: stats.venueCount });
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
            <span className="mu-caption shrink-0 tabular-nums text-mu-text-secondary">
              {zh ? p.eventCount + " 场" : p.eventCount + " events"}
            </span>
          </Button>
        ))}
      </div>
    );
  return (
    <div className="flex flex-col gap-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong className="mu-label">{zh ? "Eventernote 收录统计" : "Eventernote coverage"}</strong>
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
        <strong className="mu-label">{zh ? "历年场次" : "Events by year"}</strong>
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
            <span>{zh ? y.eventCount + " 场" : y.eventCount + " events"}</span>
          </Button>
        ))}
        {stats.years.length > 5 && (
          <Button variant="ghost" size="sm" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? (zh ? "收起年份" : "Show fewer years") : zh ? "全部年份" : "All years"}
          </Button>
        )}
      </div>
      {ranking(
        artist ? (zh ? "常同台的艺人" : "Frequent co-performers") : zh ? "出演场次最多的艺人" : "Most appearances",
        stats.topArtists,
        "ARTISTS",
      )}
      {ranking(artist ? (zh ? "常去的场馆" : "Frequent venues") : zh ? "演出最多的场馆" : "Busiest venues", stats.topVenues, "VENUES")}
      <p className="mu-caption text-mu-text-secondary">
        {zh ? "按日本日期和已收录场次统计，点年份查看演出。" : "Indexed events by date in Japan. Select a year to browse."}
      </p>
    </div>
  );
}
