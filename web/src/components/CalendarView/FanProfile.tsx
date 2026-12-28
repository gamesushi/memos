import { Button, buttonClasses, Input, Spinner } from "@usememos/ui";
import dayjs from "dayjs";
import {
  ArrowUpRightIcon,
  ChevronRightIcon,
  EyeIcon,
  LockKeyholeIcon,
  MapPinIcon,
  MicVocalIcon,
  TicketIcon,
  UsersIcon,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type Sharing, useFanProfile } from "@/hooks/useFanProfile";
import { parseLocalDate } from "@/lib/calendar-utils";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { buildCollectionPath } from "@/router/routes";
import type { FanProfileMember, GetFanProfileResponse } from "@/types/proto/api/space_service_pb";
import { buildCalendarPath } from "./paths";

type Props = {
  viewer: string;
  parent: string;
  initialUser: string;
  lang: FanLocale;
  onEvent?: (start: string, uid: string) => void;
};

function nameOf(m: FanProfileMember) {
  const handle = "@" + m.user.replace(/^users\//, "");
  return m.nickname ? m.nickname + " · " + handle : handle;
}

export default function FanProfile({ viewer, parent, initialUser, lang, onEvent }: Props) {
  const [target, setTarget] = useState(initialUser);
  const [directory, setDirectory] = useState(false);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Sharing>();
  const { query, change } = useFanProfile(viewer, parent, target, lang);
  const owner = !target || target === viewer;
  const data = query.data;
  const levels = fanCopy[lang].visibility;
  const descriptions = fanCopy[lang].visibilityHints;
  const level = (data?.visibility || "PRIVATE") as Sharing;
  const choose = (user: string) => {
    setTarget(user);
    setDirectory(false);
    setDraft(undefined);
    setSearch("");
  };
  const peers = data?.sharedMembers.filter((m) => nameOf(m).toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  return (
    <>
      {!owner && (
        <Button className="self-start" size="sm" variant="ghost" onClick={() => choose("")}>
          {fanCopy[lang].myHistory}
        </Button>
      )}
      {query.isLoading ? (
        <Spinner />
      ) : query.isError || !data ? (
        <div className="flex flex-col gap-2">
          <p role="alert">{fanCopy[lang].historyError}</p>
          <Button variant="ghost" onClick={() => void query.refetch()}>
            {fanCopy[lang].retry}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="mu-heading flex size-10 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-violet-600 to-pink-500 font-bold text-white"
              >
                {Array.from(data.member?.nickname || data.member?.user.replace(/^users\//, "") || "★")[0]}
              </span>
              <strong className="mu-label truncate">{data.member && nameOf(data.member)}</strong>
            </div>
            {owner && (
              <Button
                size="sm"
                variant="ghost"
                className="rounded-full bg-(--star-wash) text-(--star-ink)"
                icon={<UsersIcon />}
                disabled={change.isPending}
                onClick={() => {
                  setDirectory(!directory);
                  setDraft(undefined);
                }}
              >
                {directory ? fanCopy[lang].myHistory : fanCopy[lang].peers}
              </Button>
            )}
          </div>
          {directory ? (
            <div className="flex flex-col gap-2">
              <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].peersHint}</p>
              <Input
                type="search"
                aria-label={fanCopy[lang].findMember}
                placeholder={fanCopy[lang].memberSearch}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {!peers.length && <p className="mu-body">{fanCopy[lang].emptyMembers}</p>}
              {peers.map((m) => (
                <Button
                  key={m.user}
                  variant="ghost"
                  className="h-auto justify-between rounded-mu-lg bg-mu-surface p-3"
                  iconEnd={<ChevronRightIcon />}
                  onClick={() => choose(m.user)}
                >
                  <span className="truncate">{nameOf(m)}</span>
                </Button>
              ))}
            </div>
          ) : (
            <>
              {owner && (
                <div className="flex flex-col gap-2 rounded-mu-lg bg-(--star-wash) px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <strong className="mu-label flex items-center gap-2 text-(--star-ink)">
                      {level === "PRIVATE" ? <LockKeyholeIcon className="mu-icon-sm" /> : <EyeIcon className="mu-icon-sm" />}
                      {fanCopy[lang].visibilityInGroup} · {levels[level]}
                    </strong>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={change.isPending}
                      aria-expanded={!!draft}
                      onClick={() => setDraft(draft ? undefined : level)}
                    >
                      {draft ? fanCopy[lang].cancel : fanCopy[lang].editVisibility}
                    </Button>
                  </div>
                  {draft && (
                    <div className="flex flex-wrap gap-1">
                      {(["PRIVATE", "SUMMARY", "DETAILS"] as const).map((k) => (
                        <Button
                          key={k}
                          size="sm"
                          variant={draft === k ? "primary" : "ghost"}
                          aria-pressed={draft === k}
                          disabled={change.isPending}
                          onClick={() => setDraft(k)}
                        >
                          {levels[k]}
                        </Button>
                      ))}
                    </div>
                  )}
                  {(draft || level !== "PRIVATE") && <p className="mu-caption text-mu-text-secondary">{descriptions[draft ?? level]}</p>}
                  {draft && (
                    <Button
                      size="sm"
                      className="self-start"
                      disabled={draft === level || change.isPending}
                      onClick={() => change.mutate(draft, { onSuccess: () => setDraft(undefined) })}
                    >
                      {fanCopy[lang].saveVisibility}
                    </Button>
                  )}
                </div>
              )}
              <History
                key={target + level}
                data={data}
                detailed={owner || level === "DETAILS"}
                lang={lang}
                parent={parent}
                onEvent={onEvent}
              />
            </>
          )}
        </>
      )}
    </>
  );
}

type HistoryProps = Pick<Props, "parent" | "lang" | "onEvent"> & { data: GetFanProfileResponse; detailed: boolean };

function History({ data, detailed, lang, parent, onEvent }: HistoryProps) {
  const [year, setYear] = useState("");
  const [tab, setTab] = useState<"shows" | "artists" | "venues">("shows");
  const [filter, setFilter] = useState<{ artist: boolean; name: string }>();
  const [limit, setLimit] = useState(12);
  const period = data.periods.find((p) => p.year === year) ?? data.periods[0];
  if (!period?.shows) return <p className="mu-body">{fanCopy[lang].emptyVisits}</p>;
  const labels = fanCopy[lang].historyTabs;
  const visits = data.visits.filter(
    (v) =>
      (!period.year || v.day.startsWith(period.year + "-")) &&
      (!filter || (filter.artist ? v.artists.includes(filter.name) : v.venue === filter.name)),
  );
  const rows = tab === "artists" ? period.performances : period.checkins;
  const count = tab === "shows" ? visits.length : rows.length;
  const maxCount = rows.reduce((max, row) => Math.max(max, row.count), 1);
  return (
    <>
      <div className="star-chips flex flex-wrap gap-1">
        {data.periods.map((p) => (
          <Button
            key={p.year}
            size="sm"
            variant={period.year === p.year ? "primary" : "ghost"}
            aria-pressed={period.year === p.year}
            onClick={() => {
              setYear(p.year);
              setFilter(undefined);
              setLimit(12);
            }}
          >
            {lang === "ja" ? (
              `${p.year ? p.year + "年" : "すべて"}（${p.shows}）`
            ) : (
              <>
                {p.year || fanCopy[lang].allYears} · {p.shows}
              </>
            )}
          </Button>
        ))}
      </div>
      <dl className="grid grid-cols-3 gap-2 sm:gap-3">
        {(["shows", "artists", "venues"] as const).map((k, i) => {
          const Icon = [TicketIcon, MicVocalIcon, MapPinIcon][i];
          return (
            <div
              key={k}
              className={
                "star-stat flex flex-col gap-1 rounded-mu-xl p-2.5 max-[360px]:px-1.5 sm:p-4 " +
                ["[--accent:var(--star-ink)]", "[--accent:var(--star-pink)]", "[--accent:var(--star-blue)]"][i]
              }
            >
              <dt className="mu-label flex flex-wrap items-center gap-x-2 gap-y-1 max-[440px]:flex-col max-[440px]:items-start">
                <Icon className="mu-icon" />
                {fanCopy[lang].metrics[i]}
              </dt>
              <dd className="mu-display mt-auto font-bold tabular-nums">{period[k].toLocaleString()}</dd>
            </div>
          );
        })}
      </dl>
      {detailed ? (
        <>
          <div className="flex flex-wrap gap-1 border-b border-mu-line">
            {(["shows", "artists", "venues"] as const).map((k) => (
              <Button
                key={k}
                size="sm"
                variant="ghost"
                className="h-9 rounded-none border-b-2 px-1 sm:px-3 aria-pressed:border-b-(--star-ink) aria-pressed:text-(--star-ink) aria-pressed:font-bold"
                aria-pressed={tab === k}
                onClick={() => {
                  setTab(k);
                  setFilter(undefined);
                  setLimit(12);
                }}
              >
                {labels[k]}
              </Button>
            ))}
          </div>
          {filter && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setFilter(undefined)}>
              {filter.name} · {fanCopy[lang].clearFilter}
            </Button>
          )}
          {tab === "shows"
            ? visits.slice(0, limit).map((v) => {
                const local = dayjs(v.startTime).format("YYYY-MM-DD");
                return (
                  <article key={v.uid} className="star-ticket flex items-stretch overflow-hidden rounded-mu-xl">
                    <time
                      dateTime={v.day}
                      className="star-stub flex w-19 shrink-0 flex-col items-center justify-center gap-0.5 tabular-nums sm:w-26"
                    >
                      <span className="mu-caption">
                        {v.day.slice(0, 4)}
                        {lang === "ja" && "年"}
                      </span>
                      <strong className="mu-heading font-bold">{v.day.slice(5).replace("-", lang === "ja" ? "/" : ".")}</strong>
                      {lang === "ja" && (
                        <span className="mu-caption">{parseLocalDate(v.day)?.toLocaleDateString("ja-JP", { weekday: "long" })}</span>
                      )}
                    </time>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 p-3 sm:px-4">
                      <div className="flex min-w-0 flex-1 basis-44 flex-col gap-1">
                        <strong className="mu-label font-bold">{v.title}</strong>
                        {v.artists.length > 0 && <p className="mu-body">{v.artists.join("、")}</p>}
                        {(v.venue || v.series) && (
                          <span className="mu-caption flex items-center gap-1 text-mu-text-secondary">
                            {v.venue && <MapPinIcon className="mu-icon-xs shrink-0" />}
                            {[v.venue, v.series && fanCopy[lang].series].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </div>
                      {onEvent ? (
                        <Button
                          className="text-(--accent)"
                          iconEnd={<ArrowUpRightIcon />}
                          variant="ghost"
                          size="sm"
                          onClick={() => onEvent(v.startTime, v.uid)}
                        >
                          {fanCopy[lang].openCalendar}
                        </Button>
                      ) : (
                        <Link
                          className={buttonClasses({ size: "sm", variant: "ghost" }) + " text-(--accent)"}
                          to={buildCollectionPath(buildCalendarPath(local.slice(0, 7), local), parent)}
                          state={{ scheduleUid: v.uid }}
                        >
                          {fanCopy[lang].openCalendar}
                          <ArrowUpRightIcon className="mu-icon-sm" />
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })
            : rows.slice(0, limit).map((r) => (
                <Button
                  key={r.name}
                  variant="ghost"
                  className="h-auto rounded-mu-lg border-mu-line bg-mu-surface p-3 [&>span]:flex [&>span]:w-full [&>span]:items-center [&>span]:gap-4"
                  onClick={() => {
                    setFilter({ artist: tab === "artists", name: r.name });
                    setTab("shows");
                    setLimit(12);
                  }}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-2 whitespace-normal text-start">
                    {r.name}
                    <span aria-hidden="true" className="h-1.5 w-full rounded-full bg-(--star-wash)">
                      <span
                        className="block h-full rounded-full bg-linear-to-r from-violet-500 to-pink-400"
                        style={{ width: (100 * r.count) / maxCount + "%" }}
                      />
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">{fanCopy[lang].visits(r.count)}</span>
                </Button>
              ))}
          {!count && <p className="mu-caption">{fanCopy[lang].noResults}</p>}
          {count > limit && (
            <Button variant="ghost" onClick={() => setLimit(limit + 12)}>
              {fanCopy[lang].more}
            </Button>
          )}
        </>
      ) : (
        <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].totalsOnly}</p>
      )}
      <p className="mu-caption text-mu-text-secondary">{fanCopy[lang].historyHint}</p>
    </>
  );
}
