// Preserve readable event details for older clients using the original schedule API.
export type Kind = "general" | "concert" | "convention";
export const attributes = ["artists", "doors", "booth", "tickets", "meet", "source"] as const;
export type FanInfo = { kind: Kind; notes: string } & Partial<Record<(typeof attributes)[number], string>>;
export const labels = (zh: boolean) =>
  zh
    ? {
        general: "普通",
        concert: "演出 / 见面会",
        convention: "漫展 / Cosplay",
        artists: "明星、声优或组合",
        doors: "入场时间（场馆当地）",
        booth: "展馆、摊位或摄影区",
        tickets: "票价、入场资格或购票时间",
        meet: "群友集合时间与地点",
        source: "来源链接（HTTPS）",
        catalog: "活动精选",
        browse: "找活动",
        search: "搜索明星、活动、场馆、摊位",
        discuss: "群内讨论",
        prompt: "约伴、交流入场攻略或分享返图…",
        audience: "仅本群成员可见。帖子也会出现在群动态中。",
        long: "活动资料和说明合计不能超过 8,000 字。",
        invalid: "请使用有效的 HTTPS 链接。",
        verify: "以下为手动整理的场次。请先核对来源，再发布或提交审核。时间已换算为本地时间。",
        empty: "没有匹配的活动",
        endHint: "请填写预计结束时间，主办方未公布散场时间。",
        loading: "加载讨论失败",
        more: "更多讨论",
        guest: "嘉宾、社团或作品",
        time: "时间",
        all: "全部",
      }
    : {
        general: "General",
        concert: "Concert / fan event",
        convention: "Convention / cosplay",
        artists: "Performers or groups",
        doors: "Doors (venue time)",
        booth: "Hall, booth or photo area",
        tickets: "Tickets, admission or sale dates",
        meet: "Group meeting time and place",
        source: "Source (HTTPS)",
        catalog: "Featured events",
        browse: "Find events",
        search: "Search artists, events, venues or booths",
        discuss: "Group discussion",
        prompt: "Find companions, share tips or post photos…",
        audience: "Space members only. Posts also appear on the space timeline.",
        long: "Event information and notes must fit within 8,000 characters.",
        invalid: "Enter a valid HTTPS URL.",
        verify: "Hand-picked dates in your local time. Check the source before publishing or submitting.",
        empty: "No matching events",
        endHint: "Enter an estimated end time. The organizer has not announced one.",
        loading: "Could not load discussion",
        more: "More discussions",
        guest: "Guests, circles or series",
        time: "Time",
        all: "All",
      };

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
export function featured(zh: boolean): Featured[] {
  const list: Featured[] = [];
  for (const [day, n] of [29, 30, 31].map((d, i) => [d, i + 1])) {
    const date = "2026-12-" + day;
    list.push({
      title: "Comiket 109 · Day " + n,
      location: "東京ビッグサイト",
      startTime: date + "T10:30:00+09:00",
      endTime: date + "T16:00:00+09:00",
      info: {
        kind: "convention",
        booth: "サークル / Doujin circles",
        source: "https://www.comiket.co.jp/info-a/C109/C109Info.html",
        notes: zh
          ? "同人社团展区。入场时段依票种而定，Cosplay 请核对更衣室登记要求。"
          : "Circle area. Check admission by ticket type and changing room registration for cosplay.",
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
      title: "S.C. NANA NET ファンクラブイベントⅩ · Day " + (day - 22),
      location: "京王アリーナTOKYO",
      startTime: date + "T17:30:00+09:00",
      endTime: date + "T20:30:00+09:00",
      info: {
        kind: "concert",
        artists: "水樹奈々",
        doors: "16:00 JST",
        tickets: "S.C. NANA NET · ¥11,000",
        source: "https://www.mizukinana.jp/fanclub/fcevent10/event.html",
        notes: zh
          ? "会员活动，需核验身份。结束时间参考 Eventernote，非官方确认。"
          : "Fan club members only. ID required. End time estimated from Eventernote.",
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
    .replace(/コミケ(?:ット)?|comic market|c(?=109\b)/g, "comiket ")
    .replace(/love live!?/g, "ラブライブ")
    .replace(/\s+/g, " ");
