import { Button, Input, Spinner } from "@usememos/ui";
import { HeartIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { type FanPlans, useUpcomingEvents } from "@/hooks/useFanPlans";
import { useFilteredMemoStats } from "@/hooks/useFilteredMemoStats";
import { buildCollectionScopeFilter, combineCELFilters, TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { Categories } from "./FanFields";
import { type Kind, labels, matches, normalizeSearch, readFanInfo } from "./fanEvents";

const RecommendationFeed = lazy(() => import("./RecommendationFeed"));
const choices = ["INTERESTED", "TICKETED", "GOING"] as const;
const statusLabel = (lang: FanLocale) => fanCopy[lang].attendance;
export function Attendance({
  plans,
  uid,
  lang,
  series,
  ended,
}: {
  ended: boolean;
  plans: FanPlans;
  uid: string;
  lang: FanLocale;
  series: boolean;
}) {
  const selected = plans.attendance[uid];
  if (ended || selected === "ATTENDED") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={!plans.ready || plans.busy}
          aria-pressed={selected === "ATTENDED"}
          variant={selected === "ATTENDED" ? "primary" : "ghost"}
          onClick={() => plans.save({ uid, choice: selected === "ATTENDED" ? "" : "ATTENDED" })}
        >
          {selected === "ATTENDED" ? fanCopy[lang].undoVisit : fanCopy[lang].attended}
        </Button>
        <span className="mu-caption text-mu-text-secondary">
          {fanCopy[lang].privatePlan}
          {series && fanCopy[lang].seriesCount}
        </span>
        {selected && selected !== "ATTENDED" && (
          <Button variant="ghost" size="sm" disabled={!plans.ready || plans.busy} onClick={() => plans.save({ uid, choice: "" })}>
            {fanCopy[lang].clearPlan}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="mu-caption text-mu-text-secondary">{series ? fanCopy[lang].seriesPlan : fanCopy[lang].myPlan}</span>
      <div className="flex flex-wrap gap-1">
        {choices.map((choice) => (
          <Button
            size="sm"
            key={choice}
            disabled={!plans.ready || plans.busy}
            variant={selected === choice ? "primary" : "ghost"}
            aria-pressed={selected === choice}
            onClick={() => plans.save({ uid, choice: selected === choice ? "" : choice })}
          >
            {statusLabel(lang)[choice]}
          </Button>
        ))}
      </div>
    </div>
  );
}

type Props = {
  parent: string;
  viewer: string;
  lang: FanLocale;
  plans: FanPlans;
  artist: string;
  onArtist: (name: string) => void;
  entry: DiscoverySection;
  onEvent: (start: string, uid: string, from: DiscoverySection) => void;
  time: (start: number) => string;
};
const sections = ["recommended", "upcoming", "mine", "following", "artists", "popular"] as const;
export type DiscoverySection = (typeof sections)[number] | "talk";
const splitArtists = (raw?: string) =>
  raw
    ?.split(/[、,，]/)
    .map((a) => a.trim())
    .filter(Boolean) ?? [];
export default function FanDiscovery({ parent, viewer, lang, plans, artist, onArtist, onEvent, time, entry }: Props) {
  const [tab, setTab] = useState<DiscoverySection>(artist ? "artists" : entry);
  const recommended = tab === "recommended" || tab === "talk";
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Kind>("general");
  const events = useUpcomingEvents(viewer, parent, !recommended);
  const stats = useFilteredMemoStats({
    context: "collection",
    enabled: tab === "popular",
    filter: combineCELFilters(
      buildCollectionScopeFilter({ kind: "space", name: parent }),
      TOP_LEVEL_MEMO_FILTER,
      'visibility in ["SPACE"]',
    ),
  });
  const l = labels(lang);
  const tabs = fanCopy[lang].sections;
  const followed = new Map(plans.artists.map((name) => [normalizeSearch(name), name]));
  const names = new Map(followed);
  const rows = (events.isError ? [] : (events.data ?? [])).map(({ event, start }) => {
    const info = readFanInfo(event.description);
    const artists = splitArtists(info.artists);
    for (const name of artists) names.set(normalizeSearch(name), name);
    return { event, start, info, artists, posts: stats.error ? 0 : (stats.tags["event/" + event.uid] ?? 0) };
  });
  const chosen = followed.get(normalizeSearch(artist));
  const visible = rows.filter(({ event, info, artists, posts }) => {
    if (artist) return artists.some((name) => normalizeSearch(artist) === normalizeSearch(name));
    if (tab === "upcoming" && category !== "general" && info.kind !== category) return false;
    if (tab === "mine" && !plans.attendance[event.uid]) return false;
    if (tab === "following" && !artists.some((name) => followed.has(normalizeSearch(name)))) return false;
    if (tab === "popular" && (info.kind !== "convention" || !posts)) return false;
    return matches([event.title, event.location, event.description].join(" "), query);
  });
  if (tab === "popular") visible.sort((a, b) => b.posts - a.posts);
  const people = Array.from(names.values()).filter((n) => matches(n, query));
  const directory = tab === "artists" && !artist;
  const canAdd =
    directory && query.trim() && Array.from(query.trim()).length <= 160 && !names.has(normalizeSearch(query)) && !/[、,，]/.test(query);
  const loading =
    events.isLoading || ((tab === "mine" || tab === "following") && !plans.ready && !plans.error) || (tab === "popular" && stats.loading);
  const failed = events.isError || (tab === "popular" && stats.error);
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (rail.current?.parentElement) rail.current.parentElement.scrollTop = 0;
    const active = rail.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (rail.current && active && rail.current.scrollWidth > rail.current.clientWidth) {
      active.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [tab]);
  const navigation = (
    <div ref={rail} className="star-rail star-chips flex gap-1 md:flex-wrap">
      {sections.map((key) => (
        <Button
          key={key}
          size="sm"
          variant={key === (recommended ? "recommended" : tab) ? "primary" : "ghost"}
          aria-pressed={key === (recommended ? "recommended" : tab)}
          onClick={() => {
            setTab(key);
            setQuery("");
            onArtist("");
          }}
        >
          {tabs[key]}
        </Button>
      ))}
    </div>
  );
  if (recommended)
    return (
      <>
        {navigation}
        <Suspense fallback={<Spinner />}>
          <RecommendationFeed
            viewer={viewer}
            parent={parent}
            lang={lang}
            time={time}
            plans={plans}
            discuss={tab === "talk"}
            setDiscuss={(show) => setTab(show ? "talk" : "recommended")}
            onEvent={(start, uid) => onEvent(start, uid, tab)}
          />
        </Suspense>
      </>
    );
  return (
    <>
      {navigation}
      <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].planHint}</p>
      {tab === "upcoming" && <Categories filter kind={category} onChange={setCategory} lang={lang} />}
      {artist ? (
        <div className="rounded-mu-md bg-mu-well/50 p-3 flex flex-col gap-2">
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <strong className="mu-heading break-all">{artist}</strong>
            <Button
              size="sm"
              disabled={!plans.ready || plans.busy || Array.from(artist).length > 160}
              aria-pressed={!!chosen}
              variant={chosen ? "ghost" : "primary"}
              onClick={() => plans.save({ artist: chosen ?? artist, choice: chosen ? "" : "FOLLOW" })}
            >
              {chosen ? fanCopy[lang].unfollow : fanCopy[lang].follow}
            </Button>
          </div>
          <span className="mu-caption">
            {fanCopy[lang].artistSummary(visible.length, new Set(visible.map((r) => r.event.location).filter(Boolean)).size)}
          </span>
        </div>
      ) : (
        <Input type="search" value={query} aria-label={l.search} placeholder={l.search} onChange={(e) => setQuery(e.target.value)} />
      )}
      {loading ? (
        <Spinner />
      ) : failed ? (
        <p role="alert">{fanCopy[lang].discoveryError}</p>
      ) : directory ? (
        <div className="flex flex-wrap gap-2">
          {people.map((name) => (
            <Button key={name} className="max-w-full" onClick={() => onArtist(name)}>
              <span className="truncate">
                {followed.has(normalizeSearch(name)) ? "★ " : ""}
                {name}
              </span>
            </Button>
          ))}
          {canAdd && (
            <Button className="max-w-full" onClick={() => onArtist(query.trim())}>
              <span className="truncate">
                {fanCopy[lang].viewArtist} · {query.trim()}
              </span>
            </Button>
          )}
          {!people.length && !canAdd && <p>{fanCopy[lang].addArtistHint}</p>}
        </div>
      ) : (
        <>
          {tab === "popular" && <p className="mu-caption">{fanCopy[lang].popularHint}</p>}
          {tab === "following" && (
            <div className="flex flex-wrap gap-1">
              {plans.artists.map((name) => (
                <Button
                  key={name}
                  size="sm"
                  onClick={() => {
                    setTab("artists");
                    onArtist(name);
                  }}
                >
                  {name}
                </Button>
              ))}
            </div>
          )}
          {!visible.length && <p>{tab === "following" ? fanCopy[lang].followHint : tab === "mine" ? fanCopy[lang].myPlanHint : l.empty}</p>}
          {visible.map(({ event, start, info, artists, posts }) => {
            const choice = [...choices, "ATTENDED" as const].find((k) => k === plans.attendance[event.uid]);
            return (
              <article className="star-ticket flex flex-col gap-2 rounded-mu-xl p-4" key={event.uid + start}>
                <p className="mu-caption text-mu-text-secondary">
                  {time(Date.parse(start))} · {l[info.kind]} {choice && " · " + statusLabel(lang)[choice]}{" "}
                  {tab === "popular" && " · " + fanCopy[lang].postCount(posts)}
                </p>
                <strong>{event.title}</strong>
                {event.location && <span className="mu-body">{event.location}</span>}
                <div className="flex gap-1 flex-wrap">
                  {!artist &&
                    Array.from(new Set(artists)).map((name) => (
                      <Button
                        key={name}
                        size="sm"
                        className="max-w-full"
                        variant="ghost"
                        onClick={() => {
                          setTab("artists");
                          onArtist(name);
                        }}
                      >
                        <span className="truncate">{name}</span>
                      </Button>
                    ))}
                  {event.weeklyCount <= 1 && !plans.error && (!choice || choice === "INTERESTED") && Date.parse(start) > Date.now() && (
                    <Button
                      size="sm"
                      variant={choice ? "primary" : "ghost"}
                      icon={<HeartIcon />}
                      aria-pressed={!!choice}
                      disabled={!plans.ready || plans.busy}
                      onClick={() => plans.save({ uid: event.uid, choice: choice ? "" : "INTERESTED" })}
                    >
                      {statusLabel(lang).INTERESTED}
                    </Button>
                  )}
                  <Button size="sm" onClick={() => onEvent(start, event.uid, tab)}>
                    {fanCopy[lang].viewEvent}
                  </Button>
                </div>
              </article>
            );
          })}
        </>
      )}
    </>
  );
}
