import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";
import {
  CLOSE,
  JOIN,
  meetupCopy,
  meetupDeadline,
  meetupHeader,
  meetupTags,
  parseMeetup,
  privateMeetupHeader,
  signupState,
} from "@/lib/fan-meetups";
import { ReactionSchema, Visibility } from "@/types/proto/api/memo_service_pb";

describe("fan meetups", () => {
  const meeting = Date.parse("2027-02-14T08:30:00Z");
  const invitation = (tag: string) => ({
    content: "#event/live1\n\n`東京公演`\n\n" + meetupHeader(tag, "北口\n` #other", meeting) + "またね",
    space: "spaces/lives",
    visibility: Visibility.SPACE,
  });
  it("keeps the private location out of moderated posts and distinguishes legacy invitations", () => {
    const tag = meetupCopy.ja.togetherTag;
    const post = invitation(tag);
    expect(parseMeetup(post)?.moderated).toBe(false);
    post.content = "#event/live1\n\n`東京公演`\n\n" + privateMeetupHeader(tag, meeting) + "またね";
    expect(parseMeetup(post)).toMatchObject({ moderated: true, deadline: meeting, place: undefined });
    expect(post.content).not.toContain("北口");
    expect(parseMeetup({ ...post, visibility: Visibility.PUBLIC })).toBeUndefined();
  });
  it("round trips local meeting times and keeps place text inert across languages", () => {
    for (const tag of [...meetupTags("together"), ...meetupTags("shoot")]) {
      const post = invitation(tag);
      expect(meetupDeadline(post)).toBe(meeting);
      const card = parseMeetup(post);
      expect(card?.title).toBe("東京公演");
      expect(post.content.slice(card?.prefix.length)).toBe("またね");
      expect(post.content).not.toContain("北口\n");
    }
    expect(
      meetupDeadline({
        ...invitation(meetupCopy.ja.togetherTag),
        content: "#event/live\n\n`大阪`\n\n#推し友/同行\n\n📍 `駅`\n\n🕒 `2027-02-14 17:30 +09:00`",
      }),
    ).toBe(meeting);
  });
  it("does not turn photo posts, chat, quotes, or non-space posts into invitations", () => {
    const post = invitation(meetupCopy.ja.shootTag);
    for (const sample of [
      invitation(meetupCopy.ja.albumTag),
      { ...post, visibility: Visibility.PUBLIC },
      { ...post, space: "" },
      { ...post, content: "引用\n" + post.content },
      { ...post, content: "#event/live1\n\n#同行者募集" },
    ])
      expect(meetupDeadline(sample)).toBeUndefined();
  });
  it("counts distinct explicit participants and only respects closure by the host", () => {
    const react = (creator: string, reactionType: string) => create(ReactionSchema, { creator, reactionType });
    const memo = {
      creator: "users/host",
      reactions: [react("users/a", JOIN), react("users/a", JOIN), react("users/b", JOIN), react("users/c", "♥️"), react("users/a", CLOSE)],
    };
    expect(signupState(memo)).toEqual({ people: new Set(["users/a", "users/b"]), closed: false });
    memo.reactions.push(react("users/host", CLOSE));
    expect(signupState(memo).closed).toBe(true);
  });
});
