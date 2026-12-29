import dayjs from "dayjs";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { Visibility } from "@/types/proto/api/memo_service_pb";

const ja = {
  board: "推し友",
  shortDiary: "記録",
  together: "同行者募集",
  shoot: "撮影仲間募集",
  album: "思い出写真",
  chat: "トーク",
  where: "集合場所",
  when: "集合日時",
  meetingHint: "例：駅の東口改札前",
  placeError: "集合場所を入力してください。",
  timeError: "現在より後、イベント終了前の日時を選んでください。",
  companionText: "一緒に参加しませんか？",
  shootText: "撮影可能な場所で、グッズや記念写真を一緒に撮りませんか？",
  albumHint: "撮影・共有が許可された写真だけを選び、写っている方の同意を確認してください。",
  addPhoto: "写真を選ぶ",
  photoError: "写真を1枚以上選んでください。",
  photoPrompt: "今日の思い出をひとこと…",
  join: "参加する",
  cancel: "参加を取り消す",
  close: "募集を締め切る",
  reopen: "募集を再開",
  closed: "受付終了",
  privacy: "参加するとグループ内にユーザー名が表示されます。",
  newPost: "募集する",
  pick: "イベントを選ぶ",
  empty: "投稿はまだありません。",
  noDates: "対象のイベントがありません。",
  past: "過去90日間のイベント",
  future: "今後90日間のイベント",
  reply: "写真をシェア",
  signupSuffix: "人が参加",
  expired: "時間を過ぎたため募集できません。",
  more: "もっと見る",
  retry: "再読み込み",
  back: "戻る",
  albumTag: "推し友/思い出写真",
  togetherTag: "推し友/同行",
  shootTag: "推し友/撮影",
};
const zh: typeof ja = {
  board: "同好",
  shortDiary: "足迹",
  together: "同行招募",
  shoot: "约拍招募",
  album: "活动返图",
  chat: "讨论",
  where: "集合地点",
  when: "集合时间",
  meetingHint: "例如：车站东口检票处",
  placeError: "请填写集合地点。",
  timeError: "请选择当前时间之后、活动结束之前的时间。",
  companionText: "一起去现场吧！",
  shootText: "想在允许拍摄的地方一起拍周边和纪念照。",
  albumHint: "仅分享获准拍摄和公开的照片，请先征得出镜者同意。",
  addPhoto: "选择照片",
  photoError: "请至少选择一张照片。",
  photoPrompt: "分享今天的回忆…",
  join: "报名参加",
  cancel: "取消报名",
  close: "结束招募",
  reopen: "重新招募",
  closed: "已截止",
  privacy: "报名后群友可以看到你的用户名。",
  newPost: "发起招募",
  pick: "选择活动",
  empty: "暂无帖子。",
  noDates: "没有符合条件的活动。",
  past: "过去 90 天的活动",
  future: "未来 90 天的活动",
  reply: "分享返图",
  signupSuffix: " 人已报名",
  expired: "活动已结束，不能继续招募。",
  more: "加载更多",
  retry: "重试",
  back: "返回",
  albumTag: "同好/返图",
  togetherTag: "同好/同行",
  shootTag: "同好/约拍",
};
const en: typeof ja = {
  board: "Fan meetups",
  shortDiary: "Diary",
  together: "Find companions",
  shoot: "Photo meetup",
  album: "Event photos",
  chat: "Discussion",
  where: "Meeting place",
  when: "Meeting time",
  meetingHint: "e.g. East station exit",
  placeError: "Enter a meeting place.",
  timeError: "Choose a future time before the event ends.",
  companionText: "Would anyone like to go together?",
  shootText: "Let's take souvenir photos together where photography is allowed.",
  albumHint: "Share only permitted photos with consent from everyone pictured.",
  addPhoto: "Choose photos",
  photoError: "Choose at least one photo.",
  photoPrompt: "Share a memory…",
  join: "Join",
  cancel: "Withdraw",
  close: "Close signups",
  reopen: "Reopen",
  closed: "Closed",
  privacy: "Joining shows your username to this group.",
  newPost: "New meetup",
  pick: "Choose an event",
  empty: "No posts yet.",
  noDates: "No eligible events.",
  past: "Events in the last 90 days",
  future: "Events in the next 90 days",
  reply: "Share photos",
  signupSuffix: " joined",
  expired: "The event has ended. Signups are closed.",
  more: "Load more",
  retry: "Retry",
  back: "Back",
  albumTag: "Fans/Photos",
  togetherTag: "Fans/Companions",
  shootTag: "Fans/PhotoMeetup",
};
export const meetupCopy = { ja, zh, en };
export type MeetupKind = "together" | "shoot" | "album";

export const meetupTags = (kind: MeetupKind) => Object.values(meetupCopy).map((labels) => labels[`${kind}Tag`]);

// These dedicated reaction values never overlap with an emoji from the picker.
// The store enforces one record per (memo, user, type).
export const JOIN = "starmeet:rsvp";
export const CLOSE = "starmeet:closed";

export function meetupHeader(tag: string, place: string, time: number) {
  const clean = place.replace(/[`\r\n]/g, " ").trim();
  return "#" + tag + "\n\n📍 `" + clean + "`\n\n🕒 `" + dayjs(time).format("YYYY-MM-DD HH:mm Z") + "`\n\n";
}

export function privateMeetupHeader(tag: string, time: number) {
  return "#" + tag + "\n\n🔒\n\n🕒 `" + dayjs(time).format("YYYY-MM-DD HH:mm Z") + "`\n\n";
}

type Post = Pick<Memo, "content" | "space" | "visibility">;
const byTag = new Map<string, MeetupKind>();
for (const kind of ["together", "shoot", "album"] as const) {
  for (const tag of meetupTags(kind)) byTag.set(tag, kind);
}

// Match only complete headers at the start of a Space post. Keep the exact prefix for task toggles.
export function parseMeetup(memo: Post) {
  if (!memo.space || memo.visibility !== Visibility.SPACE || !memo.content.startsWith("#")) return;
  const header = /^#(?:event|catalog)\/[^\s]+\n\n`([^`\n]+)`\n\n#([^\s]+)(?:\n\n|$)/u.exec(memo.content);
  if (!header) return;
  const kind = byTag.get(header[2]);
  if (!kind) return;
  const title = header[1];
  if (kind === "album") return { kind, title, prefix: header[0] } as const;
  const details = /^(?:🔒|📍 `([^`\n]+)`)\n\n🕒 `(\d{4}-\d\d-\d\d) (\d\d:\d\d) ([+-]\d\d:\d\d)`(?:\n\n|\n|$)/u.exec(
    memo.content.slice(header[0].length),
  );
  if (!details) return;
  const deadline = Date.parse(details[2] + "T" + details[3] + details[4]);
  if (!Number.isFinite(deadline)) return;
  return { kind, title, prefix: header[0] + details[0], place: details[1] || undefined, moderated: !details[1], deadline } as const;
}

export function meetupDeadline(memo: Post) {
  return parseMeetup(memo)?.deadline;
}

export function signupState(memo: Pick<Memo, "creator" | "reactions">) {
  const people = new Set<string>();
  let closed = false;
  for (const reaction of memo.reactions) {
    if (reaction.reactionType === JOIN && reaction.creator) people.add(reaction.creator);
    if (reaction.reactionType === CLOSE && reaction.creator === memo.creator) closed = true;
  }
  return { people, closed };
}
