import { Button, Field, Input, Link } from "@usememos/ui";
import { useState } from "react";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { attributes, type FanInfo, type Featured, featured, type Kind, labels, matches, sourceURL } from "./fanEvents";

export function Categories({
  kind,
  onChange,
  lang,
  filter = false,
}: {
  kind: Kind;
  onChange: (k: Kind) => void;
  lang: FanLocale;
  filter?: boolean;
}) {
  const l = labels(lang);
  return (
    <div className="flex flex-wrap gap-1">
      {(["general", "concert", "convention"] as const).map((k) => (
        <Button
          type="button"
          key={k}
          size="sm"
          aria-pressed={kind === k}
          variant={kind === k ? "primary" : "ghost"}
          onClick={() => onChange(k)}
        >
          {filter && k === "general" ? l.all : l[k]}
        </Button>
      ))}
    </div>
  );
}

export function FanFields({ info, lang, invalid, clear }: { info: FanInfo; lang: FanLocale; invalid?: string; clear: () => void }) {
  const l = labels(lang);
  const [kind, setKind] = useState(info.kind);
  return (
    <>
      <Categories
        kind={kind}
        onChange={(k) => {
          setKind(k);
          clear();
        }}
        lang={lang}
      />
      <input type="hidden" name="kind" value={kind} />
      <fieldset disabled={kind === "general"} hidden={kind === "general"} className="min-w-0 space-y-3">
        {attributes
          .filter((k) => k !== "source")
          .map((k) => (
            <label key={k} className={k === "booth" && kind !== "convention" ? "hidden" : "block"}>
              {kind === "convention" && k === "artists" ? l.guest : l[k]}
              <Input
                name={k}
                disabled={k === "booth" && kind !== "convention"}
                maxLength={k === "artists" ? 500 : 240}
                defaultValue={info[k]}
              />
            </label>
          ))}
        <Field.Root invalid={!!invalid}>
          <Field.Label>{l.source}</Field.Label>
          <Input type="url" name="source" placeholder="https://" maxLength={1000} defaultValue={info.source} onChange={clear} />
          {invalid && <Field.Error match>{invalid}</Field.Error>}
        </Field.Root>
      </fieldset>
    </>
  );
}

export function FanDetails({ info, lang, findArtist }: { info: FanInfo; lang: FanLocale; findArtist?: (name: string) => void }) {
  const l = labels(lang);
  const url = sourceURL(info.source);
  return (
    <>
      {info.kind !== "general" && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-mu-md bg-mu-well/50 p-3 mu-caption">
          <dt className="text-mu-text-secondary">{fanCopy[lang].type}</dt>
          <dd>{l[info.kind]}</dd>
          {attributes.map(
            (k) =>
              info[k] && (
                <div className="contents" key={k}>
                  <dt className="max-w-28 text-mu-text-secondary">{info.kind === "convention" && k === "artists" ? l.guest : l[k]}</dt>
                  <dd className="break-words">
                    {k === "artists" && findArtist ? (
                      <div className="flex flex-wrap gap-1">
                        {Array.from(
                          new Set(
                            info.artists
                              ?.split(/[、,，]/)
                              .map((n) => n.trim())
                              .filter(Boolean),
                          ),
                        ).map((name) => (
                          <Button
                            key={name}
                            size="sm"
                            className="max-w-full"
                            title={fanCopy[lang].artistProfile}
                            onClick={() => findArtist(name)}
                          >
                            <span className="truncate">{name}</span>
                          </Button>
                        ))}
                      </div>
                    ) : k === "source" && url ? (
                      <Link href={url} target="_blank" rel="noopener noreferrer">
                        {new URL(url).hostname} ↗
                      </Link>
                    ) : (
                      info[k]
                    )}
                  </dd>
                </div>
              ),
          )}
        </dl>
      )}
      {info.notes && <p className="whitespace-pre-wrap">{info.notes}</p>}
    </>
  );
}

export function FeaturedEvents({ lang, pick, time }: { lang: FanLocale; pick: (e: Featured) => void; time: (ts: number) => string }) {
  const [q, setQ] = useState("");
  const l = labels(lang);
  const items = featured(lang).filter((e) => matches([e.title, e.location, e.info.artists, e.info.booth].join(" "), q));
  return (
    <>
      <p className="mu-caption text-mu-text-secondary">{l.verify}</p>
      <Input type="search" placeholder={l.search} aria-label={l.search} value={q} onChange={(e) => setQ(e.target.value)} />
      {!items.length && <p>{l.empty}</p>}
      {items.map((item) => (
        <article key={item.startTime} className="flex flex-col gap-2 border-t border-mu-line py-3">
          <p className="mu-caption text-mu-text-secondary">
            {l[item.info.kind]} · {time(Date.parse(item.startTime))}
          </p>
          <strong>{item.title}</strong>
          <p>{item.location}</p>
          <FanDetails info={item.info} lang={lang} />
          <Button onClick={() => pick(item)}>{fanCopy[lang].draft}</Button>
        </article>
      ))}
    </>
  );
}
