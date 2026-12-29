import type { FanLocale } from "@/lib/fan-locale";

const ja = {
  title: "推し活のお知らせ",
  all: "すべて",
  events: "公演",
  friends: "推し友",
  photos: "写真",
  empty: "お知らせはありません",
  more: "もっと見る",
  settings: "公演の通知設定",
  REQUEST: "参加申請が届きました",
  APPROVED: "参加が承認されました",
  DECLINED: "今回は見送りになりました",
  MEETUP: "まもなく集合です",
  PHOTO: "思い出写真が届きました",
};
const zh: typeof ja = {
  title: "追星动态",
  all: "全部",
  events: "演出",
  friends: "同好",
  photos: "返图",
  empty: "暂无动态",
  more: "加载更多",
  settings: "演出通知设置",
  REQUEST: "收到报名申请",
  APPROVED: "报名已通过",
  DECLINED: "报名未通过",
  MEETUP: "即将集合",
  PHOTO: "群友分享了返图",
};
const en: typeof ja = {
  title: "Fan updates",
  all: "All",
  events: "Events",
  friends: "Meetups",
  photos: "Photos",
  empty: "No updates",
  more: "Load more",
  settings: "Event notifications",
  REQUEST: "New meetup request",
  APPROVED: "Request approved",
  DECLINED: "Request declined",
  MEETUP: "Meeting soon",
  PHOTO: "New event photos",
};
export const activityCopy: Record<FanLocale, typeof ja> = { ja, zh, en };
export const activityTabs = ["all", "events", "friends", "photos"] as const;
export type ActivityTab = (typeof activityTabs)[number];
export function activityTab(kind: string): ActivityTab {
  switch (kind) {
    case "PHOTO":
      return "photos";
    case "REQUEST":
    case "APPROVED":
    case "DECLINED":
    case "MEETUP":
      return "friends";
    default:
      return "events";
  }
}
