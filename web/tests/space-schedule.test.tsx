import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { describe as encodeInfo, featured, matches, readFanInfo, sourceURL } from "@/components/CalendarView/fanEvents";
import { Schedule } from "@/components/CalendarView/Schedule";
import { groupOccurrences, useSchedule } from "@/hooks/useSchedule";
import { ScheduleEventSchema } from "@/types/proto/api/space_service_pb";

const rpc = vi.hoisted(() => ({
  listScheduleEvents: vi.fn(),
  getFanPlans: vi.fn(),
  setFanPlan: vi.fn(),
  setScheduleReminder: vi.fn(),
  createScheduleEvent: vi.fn(),
  updateScheduleEvent: vi.fn(),
}));
vi.mock("@/hooks/useFilteredMemoStats", () => ({
  useFilteredMemoStats: () => ({ tags: { "event/small": 1, "event/big": 4, "event/show": 8 } }),
}));
vi.mock("@/connect", () => ({ spaceServiceClient: rpc }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "zh-Hans" } }) }));

function Panel({ admin }: { admin: boolean }) {
  const data = useSchedule("users/alice", "spaces/campus", "2027-03", admin);
  return <Schedule data={data} admin={admin} date="2027-03-02" month="2027-03" />;
}

function setup(admin: boolean, published = false) {
  vi.clearAllMocks();
  rpc.getFanPlans.mockResolvedValue({ artists: [], attendance: {} });
  rpc.setFanPlan.mockResolvedValue({});
  const event = create(ScheduleEventSchema, {
    uid: "exam",
    version: 2,
    title: "期中考试",
    creator: "users/bob",
    state: "PENDING",
    startTime: "2027-03-02T10:00:00Z",
    endTime: "2027-03-02T12:00:00Z",
    weeklyCount: 1,
  });
  rpc.listScheduleEvents.mockImplementation(async ({ submissions }) => ({
    events: submissions
      ? [event]
      : published
        ? [{ ...event, state: "PUBLISHED", occurrenceStarts: [new Date(2027, 2, 2, 10).toISOString()] }]
        : [],
  }));
  rpc.createScheduleEvent.mockResolvedValue(event);
  rpc.updateScheduleEvent.mockResolvedValue({ ...event, state: "PUBLISHED" });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Panel admin={admin} />
    </QueryClientProvider>,
  );
}

describe("Space schedules", () => {
  it("follows a performer before any events have been announced", async () => {
    setup(false);
    fireEvent.click(screen.getByRole("button", { name: "活动发现" }));
    fireEvent.click(screen.getByRole("button", { name: "明星与社团" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "星野" } });
    fireEvent.click(await screen.findByRole("button", { name: /查看或关注/ }));
    fireEvent.click(await screen.findByRole("button", { name: "关注" }));
    await waitFor(() =>
      expect(rpc.setFanPlan).toHaveBeenCalledWith({ parent: "spaces/campus", target: { case: "artist", value: "星野" }, choice: "FOLLOW" }),
    );
    expect(rpc.setScheduleReminder).not.toHaveBeenCalled();
  });
  it("ranks conventions by group posts, excluding concerts and events without discussion", async () => {
    setup(false);
    const events = ["small", "silent", "show", "big"].map((uid, i) =>
      create(ScheduleEventSchema, {
        uid,
        title: uid,
        description: encodeInfo({ kind: uid === "show" ? "concert" : "convention", notes: "" }),
        occurrenceStarts: [new Date(Date.now() + (i + 1) * 86400000).toISOString()],
      }),
    );
    rpc.listScheduleEvents.mockResolvedValue({ events });
    fireEvent.click(screen.getByRole("button", { name: "活动发现" }));
    fireEvent.click(screen.getByRole("button", { name: "热门漫展" }));
    const cards = await screen.findAllByRole("article");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent("big");
    expect(cards[1]).toHaveTextContent("small");
  });
  it("round trips all featured drafts and preserves plain notes and unknown metadata", () => {
    for (const { info } of featured(true)) expect(readFanInfo(encodeInfo(info))).toEqual(info);
    for (const notes of ["原说明\n\n#Comiket", "[Fan event: concert]\nother: artist\n\n"]) {
      expect(encodeInfo(readFanInfo(notes))).toBe(notes);
    }
    expect(matches("Ｃｏｍｉｋｅｔ 109", "comiket")).toBe(true);
    expect(matches("Comiket 109", "C109")).toBe(true);
    expect(matches("水樹奈々", "水树奈奈")).toBe(true);
    expect(sourceURL("javascript:alert(1)")).toBeUndefined();
    expect(sourceURL("https://artist.example@other.example")).toBeUndefined();
  });
  it("prepares a performer draft for moderation without publishing on selection", async () => {
    setup(false);
    fireEvent.click(screen.getByRole("button", { name: "活动精选" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "水樹奈々" } });
    const dates = screen.getAllByRole("button", { name: "填入日程草稿" });
    expect(dates).toHaveLength(2);
    fireEvent.click(dates[0]);
    expect(rpc.createScheduleEvent).not.toHaveBeenCalled();
    expect(screen.getByLabelText("明星、声优或组合")).toHaveValue("水樹奈々");
    fireEvent.click(screen.getByRole("button", { name: "提交审核" }));
    await waitFor(() => expect(rpc.createScheduleEvent).toHaveBeenCalled());
    const draft = rpc.createScheduleEvent.mock.calls[0][0].event;
    expect(draft.startTime).toBe("2027-01-23T08:30:00.000Z");
    expect(readFanInfo(draft.description).artists).toBe("水樹奈々");
  });
  it("keeps convention fields while switching forms and rejects unsafe sources", async () => {
    setup(true);
    fireEvent.click(screen.getByRole("button", { name: "新建日程" }));
    const choose = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.change(screen.getByLabelText("标题"), { target: { value: "摄影会" } });
    choose("漫展 / Cosplay");
    fireEvent.change(screen.getByLabelText("展馆、摊位或摄影区"), { target: { value: "东厅" } });
    choose("普通");
    choose("漫展 / Cosplay");
    expect(screen.getByLabelText("展馆、摊位或摄影区")).toHaveValue("东厅");
    fireEvent.change(screen.getByLabelText("来源链接（HTTPS）"), { target: { value: "http://example.org" } });
    choose("发布");
    expect(await screen.findByText("请使用有效的 HTTPS 链接。")).toBeVisible();
    expect(rpc.createScheduleEvent).not.toHaveBeenCalled();
  });
  it("saves a personal lead time without modifying the event", async () => {
    setup(false, true);
    fireEvent.click(await screen.findByRole("button", { name: /群日程.*\(1\)/ }));
    fireEvent.click(await screen.findByText("设置个人提醒"));
    fireEvent.click(screen.getByRole("button", { name: "1 小时" }));
    fireEvent.click(screen.getByRole("button", { name: "保存提醒" }));
    await waitFor(() =>
      expect(rpc.setScheduleReminder).toHaveBeenCalledWith({ parent: "spaces/campus", uid: "exam", version: 2, minutes: 60 }),
    );
  });
  it("clips cross-month entries at exclusive midnight", () => {
    const start = new Date(2027, 1, 28, 22).toISOString();
    const event = create(ScheduleEventSchema, { startTime: start, endTime: new Date(2027, 2, 2).toISOString(), occurrenceStarts: [start] });
    expect([...groupOccurrences([event], "2027-03").keys()]).toEqual(["2027-03-01"]);
  });
  it("submits a member draft without sending a state", async () => {
    setup(false);
    fireEvent.click(screen.getByRole("button", { name: "提交审核" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(screen.getByLabelText("标题"), { target: { value: "集合" } });
    const form = dialog.querySelector("form");
    expect(form).not.toBeNull();
    if (form) fireEvent.submit(form);
    await waitFor(() => expect(rpc.createScheduleEvent).toHaveBeenCalled());
    expect(rpc.createScheduleEvent.mock.calls[0][0].event).toMatchObject({ title: "集合", weeklyCount: 1 });
    expect(rpc.createScheduleEvent.mock.calls[0][0].event).not.toHaveProperty("state");
    expect(screen.queryByRole("button", { name: "通过并发布" })).toBeNull();
  });
  it("approves the reviewed version in the selected space", async () => {
    setup(true);
    fireEvent.click(await screen.findByRole("button", { name: "投稿审核 (1)" }));
    fireEvent.click(await screen.findByRole("button", { name: "通过并发布" }));
    const rejected = await screen.findByRole("button", { name: "已驳回 (0)" });
    await waitFor(() => expect(rejected).toBeEnabled());
    fireEvent.click(rejected);
    expect(screen.queryByText("期中考试")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "待审核 (1)" }));
    expect(screen.getByText("期中考试")).toBeVisible();
    await waitFor(() =>
      expect(rpc.updateScheduleEvent).toHaveBeenCalledWith(
        expect.objectContaining({ parent: "spaces/campus", action: "APPROVE", uid: "exam", version: 2 }),
      ),
    );
  });
});
