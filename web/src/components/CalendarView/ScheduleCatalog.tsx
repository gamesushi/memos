import { Button, Input, Link, Spinner } from "@usememos/ui";
import { useState } from "react";
import type { FanPlans } from "@/hooks/useFanPlans";
import { type CatalogView, useScheduleCatalog } from "@/hooks/useScheduleCatalog";
import { useScheduleFeeds, useToggleScheduleFeed } from "@/hooks/useScheduleFeeds";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import type { ScheduleCatalogProfile } from "@/types/proto/api/space_service_pb";
import { CatalogDiscussion, CatalogStats, type CatalogFocus as Focus, ProfileStats } from "./CatalogDetails";
import { type Featured, normalizeSearch, sourceURL } from "./fanEvents";

type Props = {
  viewer: string;
  parent: string;
  admin: boolean;
  lang: FanLocale;
  plans: FanPlans;
  time: (ts: number) => string;
  pick: (draft: Featured) => void;
  onEvent: (start: string, uid: string) => void;
  manage: () => void;
};
const views = ["EVENTS", "LATEST", "ARTISTS", "VENUES", "HISTORY", "STATS"] as const;
const archiveTabs = ["HISTORY", "FORWARD", "ALL_ARTISTS", "ALL_VENUES"] as const;

function ArtistSubscription({
  viewer,
  parent,
  lang,
  profile,
}: {
  viewer: string;
  parent: string;
  lang: FanLocale;
  profile: ScheduleCatalogProfile;
}) {
  const { query, toggle } = useScheduleFeeds(viewer, parent, lang);
  if (!query.data) return null;
  const enabled = query.data.feeds.filter((f) => f.enabled && f.source.startsWith("eventernote:"));
  if (enabled.some((f) => f.source === profile.key)) return <span className="mu-caption">{fanCopy[lang].subscribed}</span>;
  if (enabled.length >= 24) return <span className="mu-caption">{fanCopy[lang].subscriptionLimit}</span>;
  return (
    <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate({ source: profile.key, enabled: true })}>
      {fanCopy[lang].subscribeArtist}
    </Button>
  );
}

export function ScheduleCatalog({ viewer, parent, admin, lang, plans, time, pick, onEvent, manage }: Props) {
  const [view, setView] = useState<CatalogView>("EVENTS");
  const [focus, setFocus] = useState<Focus>();
  const [period, setPeriod] = useState("");
  const [search, setSearch] = useState("");
  const [pages, setPages] = useState<number[]>([]);
  const [expanded, setExpanded] = useState("");
  const artist = focus?.kind === "ARTISTS" ? focus.profile : undefined;
  const followed = artist && plans.artists.find((a) => normalizeSearch(a) === normalizeSearch(artist.name));
  const result = useScheduleCatalog(
    viewer,
    parent,
    view,
    search,
    artist?.key ?? "",
    focus?.kind === "VENUES" ? focus.profile.key : "",
    pages.at(-1) ?? 0,
    period,
  );
  const toggle = useToggleScheduleFeed(viewer, parent, lang);
  const archive = view === "TIMELINE" || archiveTabs.some((v) => v === view);
  const labels = fanCopy[lang].views;
  const choose = (tab: CatalogView, next?: Focus, range = "") => {
    setPeriod(range);
    setView(tab);
    setFocus(next);
    setPages([]);
    setExpanded("");
    setSearch("");
  };
  const navigation = {
    lang,
    openProfile: (next: Focus) => choose("HISTORY", next),
    openYear: (year: string) => choose("TIMELINE", focus, year),
  };
  const page = result.data;
  const progress = page?.archive;
  const jobLabels: Record<string, string> = fanCopy[lang].jobs;
  const profileView = archive ? (view === "FORWARD" ? "FORWARD" : "HISTORY") : "EVENTS";
  const profileURL = sourceURL(focus?.profile.url);
  const placeholder = fanCopy[lang].catalogSearch;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        {views.map((v) => (
          <Button
            key={v}
            size="sm"
            variant={(v === "HISTORY" ? archive : view === v) ? "primary" : "ghost"}
            aria-pressed={v === "HISTORY" ? archive : view === v}
            onClick={() => choose(v)}
          >
            {labels[v]}
          </Button>
        ))}
      </div>
      <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].catalogHint}</p>
      {archive && (
        <>
          <div className="flex flex-wrap gap-1">
            {archiveTabs.map((tab) => (
              <Button
                size="sm"
                key={tab}
                variant={view === tab ? "primary" : "ghost"}
                aria-pressed={view === tab}
                onClick={() => choose(tab, tab === "HISTORY" || tab === "FORWARD" ? focus : undefined)}
              >
                {tab === "HISTORY" ? fanCopy[lang].pastEvents : labels[tab]}
              </Button>
            ))}
          </div>
          {period && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="mu-heading">
                {period} · {period.length === 4 ? fanCopy[lang].yearEvents : fanCopy[lang].sameDay}
              </strong>
              <Button size="sm" variant="ghost" onClick={() => choose(focus ? "HISTORY" : "STATS", focus)}>
                {fanCopy[lang].backStats}
              </Button>
            </div>
          )}
          {progress && (
            <div className="flex flex-col gap-1 rounded-mu-md bg-mu-well/50 p-3 mu-caption">
              <div className="flex flex-wrap justify-between gap-1">
                <strong>Eventernote · {jobLabels[progress.status]}</strong>
                <span>{fanCopy[lang].progress(progress.pagesRead, progress.pendingRetries)}</span>
              </div>
              <span>
                {fanCopy[lang].nextPast} · {progress.historyDay} · {fanCopy[lang].page(progress.historyPage)}
              </span>
              <span>
                {fanCopy[lang].nextUpcoming} · {progress.upcomingDay} · {fanCopy[lang].page(progress.upcomingPage)}
              </span>
              {progress.syncedAt && (
                <span className="text-mu-text-secondary">
                  {fanCopy[lang].lastSuccess} · {time(Date.parse(progress.syncedAt))}
                </span>
              )}
              {progress.status !== "OFF" && progress.nextCheck && (
                <span className="text-mu-text-secondary">
                  {fanCopy[lang].nextCheck} · {time(Date.parse(progress.nextCheck))}
                </span>
              )}
              <span className="text-mu-text-secondary">{fanCopy[lang].archiveHint}</span>
            </div>
          )}
        </>
      )}
      {view === "LATEST" &&
        page?.discovery?.map((d) => {
          const title = d.source === "eventernote:latest" ? fanCopy[lang].latest : fanCopy[lang].week;
          const status =
            d.status === "BLOCKED"
              ? fanCopy[lang].blocked
              : d.status === "ERROR"
                ? fanCopy[lang].readError
                : d.status === "OFF"
                  ? fanCopy[lang].off
                  : d.status === "OK"
                    ? fanCopy[lang].updated
                    : fanCopy[lang].waiting;
          return (
            <div key={d.source} className="flex flex-wrap justify-between gap-1 mu-caption text-mu-text-secondary">
              <span>
                {title} · {status}
                {d.syncedAt && " · " + time(Date.parse(d.syncedAt))}
              </span>
              {d.nextCheck && (
                <span>
                  {fanCopy[lang].nextCheck} · {time(Date.parse(d.nextCheck))}
                </span>
              )}
            </div>
          );
        })}
      {focus && (
        <div className="flex flex-col gap-1 rounded-mu-md bg-mu-well/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="mu-caption text-mu-text-secondary">{artist ? fanCopy[lang].artistDetails : fanCopy[lang].venueDetails}</span>
              <div className="mu-heading break-words">{focus.profile.name}</div>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => choose(archive ? (focus.kind === "ARTISTS" ? "ALL_ARTISTS" : "ALL_VENUES") : focus.kind)}
            >
              {lang === "ja" ? labels[focus.kind] + "に戻る" : fanCopy[lang].back + labels[focus.kind]}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {profileURL && (
              <Link href={profileURL} target="_blank" rel="noopener noreferrer">
                Eventernote ↗
              </Link>
            )}
            {artist && (
              <Button
                size="sm"
                variant={followed ? "ghost" : "primary"}
                aria-pressed={!!followed}
                disabled={!plans.ready || plans.busy || Array.from(artist.name).length > 160}
                onClick={() => plans.save({ artist: followed ?? artist.name, choice: followed ? "" : "FOLLOW" })}
              >
                {followed ? fanCopy[lang].unfollow : fanCopy[lang].followPrivately}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" onClick={() => choose(archive ? "EVENTS" : "HISTORY", focus)}>
              {archive ? fanCopy[lang].upcoming : fanCopy[lang].previousEvents}
            </Button>
          </div>
          {artist && admin && /^eventernote:[1-9]\d{0,9}$/.test(artist.key) && (
            <ArtistSubscription profile={artist} viewer={viewer} parent={parent} lang={lang} />
          )}
          {artist && <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].followNotice}</p>}
          <CatalogDiscussion
            key={focus.profile.discussionTag}
            space={parent}
            tag={focus.profile.discussionTag}
            title={focus.profile.name}
            lang={lang}
          />
          <ProfileStats key={focus.profile.key} viewer={viewer} parent={parent} focus={focus} {...navigation} />
        </div>
      )}
      {view !== "STATS" && (
        <>
          <Input
            type="search"
            maxLength={160}
            aria-label={placeholder}
            placeholder={placeholder}
            value={search}
            onChange={(e) => {
              setPages([]);
              setExpanded("");
              setSearch(e.target.value);
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="mu-caption text-mu-text-secondary">{page && fanCopy[lang].results(page.total)}</span>
            {admin && (
              <Button variant="ghost" size="sm" onClick={manage}>
                {fanCopy[lang].manageSources}
              </Button>
            )}
          </div>
        </>
      )}
      {result.isLoading ? (
        <Spinner />
      ) : result.isError ? (
        <Button onClick={() => void result.refetch()}>{fanCopy[lang].retryList}</Button>
      ) : view === "STATS" ? (
        page?.stats && <CatalogStats stats={page.stats} {...navigation} />
      ) : (
        page && (
          <>
            {!page.total && (
              <p className="mu-body text-mu-text-secondary">
                {archive ? fanCopy[lang].archiveNoMatch : search || focus ? fanCopy[lang].noMatch : fanCopy[lang].noUpcoming}
              </p>
            )}
            {page.profiles.map((p) => (
              <div key={p.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-mu-line pt-2">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-auto whitespace-normal text-start"
                  onClick={() =>
                    choose(profileView, { kind: view === "VENUES" || view === "ALL_VENUES" ? "VENUES" : "ARTISTS", profile: p })
                  }
                >
                  {p.name}
                </Button>
                <span className="mu-caption text-mu-text-secondary">{fanCopy[lang].eventCount(p.eventCount)}</span>
              </div>
            ))}
            {page.events.map((e) => {
              const item = e.item;
              if (!item) return null;
              const link = sourceURL(item.url);
              const venue = e.venue;
              const discovered = e.source === "eventernote:latest" || e.source === "eventernote:week";
              const active = expanded === e.key;
              return (
                <section key={e.key} className="flex flex-col gap-2 border-t border-mu-line pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-1 mu-caption text-mu-text-secondary">
                    <span>{item.startTime ? time(Date.parse(item.startTime)) : item.date}</span>
                    <span>
                      {e.sourceLabel}
                      {discovered && fanCopy[lang].discovered}
                    </span>
                  </div>
                  <strong className="mu-heading">{item.title}</strong>
                  {venue && (
                    <div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-auto whitespace-normal text-start"
                        onClick={() => choose(profileView, { kind: "VENUES", profile: venue })}
                      >
                        {venue.name}
                      </Button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1">
                    {(active ? e.artists : e.artists.slice(0, 3)).map((a) => (
                      <Button
                        key={a.key}
                        size="sm"
                        className="h-auto whitespace-normal break-all text-start"
                        variant="ghost"
                        onClick={() => choose(profileView, { kind: "ARTISTS", profile: a })}
                      >
                        {a.name}
                      </Button>
                    ))}
                    {!active && e.artists.length > 3 && <span className="mu-caption">+{e.artists.length - 3}</span>}
                  </div>
                  {e.stale && <span className="mu-caption text-mu-danger">{fanCopy[lang].outdated}</span>}
                  {item.status === "CHECK" && <span className="mu-caption text-mu-danger">{fanCopy[lang].checkStatus}</span>}
                  {item.status === "DATE_ONLY" && <span className="mu-caption">{fanCopy[lang].timeNeeded}</span>}
                  {active && (
                    <div className="flex flex-col gap-2 rounded-mu-md bg-mu-well/50 p-3 mu-caption">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="mu-label">
                          {item.kind === "convention" ? fanCopy[lang].convention : fanCopy[lang].show} · {e.artists.length}{" "}
                          {fanCopy[lang].artistCount}
                        </strong>
                        {item.date && (
                          <Button size="sm" variant="ghost" onClick={() => choose("TIMELINE", undefined, item.date)}>
                            {item.date} · {fanCopy[lang].sameDayLink}
                          </Button>
                        )}
                      </div>
                      {!item.startTime && <span>{fanCopy[lang].startTbd}</span>}
                      {item.doors && (
                        <span>
                          {fanCopy[lang].doors} · {item.doors}
                        </span>
                      )}
                      {item.endTime && (
                        <span>
                          {fanCopy[lang].end} · {time(Date.parse(item.endTime))}
                        </span>
                      )}
                      {item.notes && <span>{item.notes}</span>}
                      {link && (
                        <Link href={link} target="_blank" rel="noopener noreferrer">
                          {fanCopy[lang].viewSource} ↗
                        </Link>
                      )}
                      <span className="text-mu-text-secondary">
                        {fanCopy[lang].lastUpdate} · {time(Date.parse(e.syncedAt))}
                      </span>
                      {admin && !archive && !discovered && !e.subscribed && (
                        <>
                          <span>{fanCopy[lang].subscribeHint}</span>
                          <Button size="sm" disabled={toggle.isPending} onClick={() => toggle.mutate({ source: e.source, enabled: true })}>
                            {fanCopy[lang].subscribe} · {e.sourceLabel}
                          </Button>
                        </>
                      )}
                      {e.subscribed && <span>{fanCopy[lang].subscribedSource}</span>}
                    </div>
                  )}
                  {active && (
                    <CatalogDiscussion
                      space={parent}
                      tag={e.discussionTag}
                      start={item.startTime}
                      end={item.endTime}
                      title={item.title}
                      lang={lang}
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="ghost" aria-expanded={active} onClick={() => setExpanded(active ? "" : e.key)}>
                      {active ? fanCopy[lang].collapse : fanCopy[lang].showDetails}
                    </Button>
                    {item.uid && item.status === "SYNCED" ? (
                      <Button size="sm" onClick={() => onEvent(item.startTime, item.uid)}>
                        {fanCopy[lang].openDiscussion}
                      </Button>
                    ) : item.uid ? (
                      <span className="mu-caption">{fanCopy[lang].adjusted}</span>
                    ) : (
                      view !== "HISTORY" &&
                      view !== "TIMELINE" &&
                      item.status !== "CHECK" &&
                      (!archive || !item.startTime || Date.parse(item.startTime) > Date.now()) &&
                      (!e.subscribed || item.status === "DATE_ONLY") && (
                        <Button
                          size="sm"
                          onClick={() =>
                            pick({
                              title: item.title,
                              location: item.venue,
                              startTime: item.startTime,
                              endTime: item.endTime || undefined,
                              officialDay: item.endTime ? undefined : item.date,
                              info: {
                                kind: item.kind === "convention" ? "convention" : "concert",
                                artists: item.artists,
                                doors: item.doors,
                                source: link,
                                notes: item.notes,
                              },
                            })
                          }
                        >
                          {admin ? fanCopy[lang].singleDraft : fanCopy[lang].submission}
                        </Button>
                      )
                    )}
                  </div>
                </section>
              );
            })}
            {(pages.length > 0 || page.nextOffset > 0) && (
              <div className="flex justify-between gap-2">
                <Button size="sm" variant="ghost" disabled={!pages.length} onClick={() => setPages((p) => p.slice(0, -1))}>
                  {fanCopy[lang].previous}
                </Button>
                <Button size="sm" variant="ghost" disabled={!page.nextOffset} onClick={() => setPages((p) => [...p, page.nextOffset])}>
                  {fanCopy[lang].next}
                </Button>
              </div>
            )}
          </>
        )
      )}
    </>
  );
}
