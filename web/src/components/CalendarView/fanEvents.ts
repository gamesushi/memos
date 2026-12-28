import { type FanLocale, fanCopy } from "@/lib/fan-locale";
// Preserve readable event details for older clients using the original schedule API.
export type Kind = "general" | "concert" | "convention";
export const attributes = ["artists", "doors", "booth", "tickets", "meet", "source"] as const;
export type FanInfo = { kind: Kind; notes: string } & Partial<Record<(typeof attributes)[number], string>>;
export const labels = (lang: FanLocale) => fanCopy[lang].fields;

export function sourceURL(value?: string) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    return;
  }
}

export function describe(info: FanInfo) {
  if (info.kind === "general") return info.notes;
  const lines = ["[Fan event: " + info.kind + "]"];
  for (const key of attributes) {
    const value = info[key]?.trim();
    if (value) lines.push(key + ": " + value.replace(/[\r\n]+/g, " "));
  }
  return lines.join("\n") + "\n\n" + info.notes;
}

export function readFanInfo(description: string): FanInfo {
  const plain: FanInfo = { kind: "general", notes: description };
  const boundary = description.indexOf("\n\n");
  if (boundary < 0) return plain;
  const [header, ...lines] = description.slice(0, boundary).split("\n");
  const kind = header === "[Fan event: concert]" ? "concert" : header === "[Fan event: convention]" ? "convention" : undefined;
  if (!kind) return plain;
  const info: FanInfo = { kind, notes: description.slice(boundary + 2) };
  for (const line of lines) {
    const key = attributes.find((k) => line.startsWith(k + ": "));
    if (!key || info[key] !== undefined) return plain;
    info[key] = line.slice(key.length + 2);
  }
  return info;
}

export type Featured = { officialDay?: string; title: string; location: string; startTime: string; endTime?: string; info: FanInfo };
export function featured(lang: FanLocale): Featured[] {
  const list: Featured[] = [];
  for (const [day, n] of [29, 30, 31].map((d, i) => [d, i + 1])) {
    const date = "2026-12-" + day;
    list.push({
      title: lang === "ja" ? "コミックマーケット109 " + n + "日目" : "Comiket 109 · Day " + n,
      location: "東京ビッグサイト",
      startTime: date + "T10:30:00+09:00",
      endTime: date + "T16:00:00+09:00",
      info: {
        kind: "convention",
        booth: lang === "ja" ? "サークルスペース" : "サークル / Doujin circles",
        source: "https://www.comiket.co.jp/info-a/C109/C109Info.html",
        notes: fanCopy[lang].circleNotes,
      },
    });
  }
  for (const [date, doors, start] of [
    ["14", "18:00", "18:30"],
    ["15", "14:00", "14:30"],
    ["15", "17:30", "18:00"],
  ]) {
    list.push({
      title: "ラブライブ！スクールアイドルミュージカル DREAM LIVE！",
      location: "東京 · IMM THEATER",
      startTime: "2027-01-" + date + "T" + start + ":00+09:00",
      info: {
        kind: "concert",
        artists: "堀内まり菜、宮本佳林、西葉瑞希、浅井七海、安本彩花、南野巴那、杏ジュリア、仲村悠菜、西田有愛、清水理子、里菜、井上音生",
        doors: doors + " JST",
        tickets: "¥7,800",
        source: "https://www.lovelive-anime.jp/musical/live/live_detail.php?p=dreamlive",
        notes: "",
      },
    });
  }
  for (const day of [23, 24]) {
    const date = "2027-01-" + day;
    list.push({
      title: "S.C. NANA NET ファンクラブイベントⅩ" + (lang === "ja" ? " " + (day - 22) + "日目" : " · Day " + (day - 22)),
      location: "京王アリーナTOKYO",
      startTime: date + "T17:30:00+09:00",
      endTime: date + "T20:30:00+09:00",
      info: {
        kind: "concert",
        artists: "水樹奈々",
        doors: "16:00 JST",
        tickets: "S.C. NANA NET · ¥11,000",
        source: "https://www.mizukinana.jp/fanclub/fcevent10/event.html",
        notes: fanCopy[lang].clubNotes,
      },
    });
  }
  return list;
}
export const matches = (text: string, query: string) => normalizeSearch(text).includes(normalizeSearch(query));

export const normalizeSearch = (value: string) =>
  value
    .trim()
    .normalize("NFKC")
    .toLowerCase()
    .replace(/水树奈奈|水樹奈奈|nana mizuki|mizuki nana/g, "水樹奈々")
    .replace(/コミックマーケット|コミケ(?:ット)?|comic market|c(?=109\b)/g, "comiket ")
    .replace(/love live!?/g, "ラブライブ")
    .replace(/\s+/g, " ");
