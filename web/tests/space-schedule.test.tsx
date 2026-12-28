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
  listScheduleFeeds: vi.fn(),
  listScheduleCatalog: vi.fn(),
  setScheduleFeed: vi.fn(),
  getFanProfile: vi.fn(),
  setFanProfileSharing: vi.fn(),
  getFanPlans: vi.fn(),
  setFanPlan: vi.fn(),
  setScheduleReminder: vi.fn(),
  createScheduleEvent: vi.fn(),
  updateScheduleEvent: vi.fn(),
}));
const thread = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useMemoQueries", () => ({ useInfiniteMemos: thread }));
vi.mock("@/hooks/useOutbox", () => ({ useOutboxItems: () => [] }));
vi.mock("@/components/MemoEditor", () => ({
  MemoEditor: ({ draft, discussion }: { draft: { space: string; scope: string }; discussion: { title: string; tag: string } }) => (
    <div data-testid="composer">{[draft.space, draft.scope, discussion.tag, discussion.title].join("|")}</div>
  ),
}));
vi.mock("@/components/MemoView", () => ({ default: ({ memo }: { memo: { content: string } }) => <div>{memo.content}</div> }));
vi.mock("@/contexts/NewMemoContext", () => ({ NewMemoProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/hooks/useFilteredMemoStats", () => ({
  useFilteredMemoStats: () => ({ tags: { "event/small": 1, "event/big": 4, "event/show": 8 } }),
}));
vi.mock("@/connect", () => ({ spaceServiceClient: rpc }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));
const i18n = vi.hoisted(() => ({ language: "zh-Hans" }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n }) }));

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
  const artist = { key: "eventernote:28", name: "水樹奈々", eventCount: 1 };
  const venue = { key: "place:12", name: "Festival Hall", eventCount: 1 };
  const show = {
    key: "eventernote:/events/2",
    source: "eventernote:28",
    sourceLabel: "Eventernote · 水樹奈々",
    syncedAt: "2027-03-01T01:00:00Z",
    artists: [artist],
    venue,
    item: {
      title: "Spring tour",
      venue: venue.name,
      artists: artist.name,
      doors: "16:00 JST",
      kind: "concert",
      url: "https://www.eventernote.com/events/2",
      startTime: "2027-03-02T10:00:00Z",
      endTime: "2027-03-02T12:00:00Z",
      status: "AVAILABLE",
      notes: "Community",
    },
  };
  const library = () =>
    rpc.listScheduleCatalog.mockImplementation(async ({ view }) => ({
      events: view === "EVENTS" ? [show] : [],
      profiles: view === "EVENTS" ? [] : [view === "ARTISTS" ? artist : venue],
      total: 1,
      nextOffset: 0,
    }));
  it("navigates the dashboard, performer and venue histories and opens space-only threads without publishing", async () => {
    setup(false);
    thread.mockReturnValue({ data: { pages: [{ memos: [{ name: "memos/hello", content: "一起去看演出" }] }] } });
    const star = { ...artist, discussionTag: "catalog/artist/abc" };
    const hall = { ...venue, discussionTag: "catalog/venue/def" };
    const concert = { ...show, discussionTag: "catalog/show/123", item: { ...show.item, date: "2027-03-02" } };
    rpc.listScheduleCatalog.mockImplementation(async ({ view, artistKey, venueKey }) => {
      if (view === "STATS")
        return {
          stats: {
            eventCount: 8,
            artistCount: 3,
            venueCount: 2,
            upcomingCount: 1,
            firstDay: "2026-04-01",
            lastDay: "2027-03-02",
            years: [
              { year: "2027", eventCount: 1 },
              { year: "2026", eventCount: 7 },
            ],
            topArtists: artistKey ? [{ ...star, name: "Guest", key: "eventernote:7" }] : [star],
            topVenues: venueKey ? [] : [hall],
          },
        };
      return { events: [concert], total: 1, profiles: [], nextOffset: 0 };
    });
    fireEvent.click(screen.getByRole("button", { name: "共享资料库" }));
    fireEvent.click(screen.getByRole("button", { name: "统计看板" }));
    expect(await screen.findByText("已收录演出")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /水樹奈々.*1 场/ }));
    expect(await screen.findByText("常同台的艺人")).toBeVisible();
    const discuss = async (tag: string, title: string) => {
      fireEvent.click(screen.getByRole("button", { name: "群内讨论" }));
      expect(await screen.findByTestId("composer")).toHaveTextContent(["spaces/campus", tag, tag, title].join("|"));
      expect(thread).toHaveBeenLastCalledWith(
        expect.objectContaining({ filter: expect.stringContaining('space == "spaces/campus"') }),
        expect.anything(),
      );
      const filter = thread.mock.lastCall?.[0].filter;
      expect(filter).toContain('visibility in ["SPACE"]');
      expect(filter).toContain('tag in ["' + tag + '"]');
      expect(screen.getByText("一起去看演出")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "收起群内讨论" }));
    };
    await discuss(star.discussionTag, star.name);
    fireEvent.click(screen.getByRole("button", { name: /2027.*1 场/ }));
    expect(await screen.findByText("2027 · 年度演出")).toBeVisible();
    await waitFor(() =>
      expect(rpc.listScheduleCatalog).toHaveBeenCalledWith(
        expect.objectContaining({ view: "TIMELINE", period: "2027", artistKey: star.key }),
        expect.anything(),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Festival Hall.*1 场/ }));
    expect(await screen.findByText("场馆详情")).toBeVisible();
    await discuss(hall.discussionTag, hall.name);
    fireEvent.click(screen.getByRole("button", { name: "场次详情" }));
    fireEvent.click(screen.getByRole("button", { name: /2027-03-02 · 同日演出/ }));
    fireEvent.click(await screen.findByRole("button", { name: "场次详情" }));
    await discuss(concert.discussionTag, concert.item.title);
    expect(rpc.listScheduleCatalog).toHaveBeenCalledWith(
      expect.objectContaining({ view: "TIMELINE", period: "2027-03-02", venueKey: "", artistKey: "" }),
      expect.anything(),
    );
    expect(rpc.createScheduleEvent).not.toHaveBeenCalled();
    expect(rpc.setScheduleFeed).not.toHaveBeenCalled();
  });
  it("opens shared artist and venue schedules and lets members prepare a submission without publishing", async () => {
    setup(false);
    library();
    fireEvent.click(screen.getByRole("button", { name: "共享资料库" }));
    await screen.findByText("Spring tour");
    fireEvent.click(screen.getByRole("button", { name: "明星与组合" }));
    fireEvent.click(await screen.findByRole("button", { name: artist.name }));
    await screen.findByText("Spring tour");
    expect(rpc.listScheduleCatalog).toHaveBeenLastCalledWith(
      expect.objectContaining({ parent: "spaces/campus", artistKey: artist.key }),
      expect.anything(),
    );
    fireEvent.click(screen.getByRole("button", { name: "个人关注" }));
    await waitFor(() => expect(rpc.setFanPlan).toHaveBeenCalledWith(expect.objectContaining({ choice: "FOLLOW" })));
    fireEvent.click(screen.getByRole("button", { name: venue.name }));
    await screen.findByText("Spring tour");
    expect(rpc.listScheduleCatalog).toHaveBeenLastCalledWith(
      expect.objectContaining({ venueKey: venue.key, artistKey: "" }),
      expect.anything(),
    );
    fireEvent.click(screen.getByRole("button", { name: "场次详情" }));
    expect(screen.queryByRole("button", { name: /本群订阅/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "填写投稿" }));
    expect(screen.getByLabelText("标题")).toHaveValue("Spring tour");
    expect(screen.getByDisplayValue(venue.name)).toBeVisible();
    expect(screen.getByLabelText("明星、声优或组合")).toHaveValue(artist.name);
    expect(rpc.createScheduleEvent).not.toHaveBeenCalled();
    expect(rpc.setScheduleFeed).not.toHaveBeenCalled();
  });
  it("discovers recent shows and lets admins subscribe to an artist without entering an ID", async () => {
    setup(true);
    rpc.listScheduleCatalog.mockResolvedValue({
      events: [{ ...show, source: "eventernote:latest", sourceLabel: "Eventernote" }],
      profiles: [],
      total: 1,
      nextOffset: 0,
      discovery: [
        { source: "eventernote:latest", status: "OK", syncedAt: "2027-03-02T01:00:00Z" },
        { source: "eventernote:week", status: "BLOCKED", nextCheck: "2027-03-03T01:00:00Z" },
      ],
    });
    rpc.listScheduleFeeds.mockResolvedValue({ feeds: [] });
    rpc.setScheduleFeed.mockResolvedValue({});
    fireEvent.click(screen.getByRole("button", { name: "共享资料库" }));
    fireEvent.click(screen.getByRole("button", { name: "最新收录" }));
    expect(await screen.findByText(/未来七天轮询 · 访问受限/)).toBeVisible();
    expect(rpc.listScheduleCatalog).toHaveBeenLastCalledWith(expect.objectContaining({ view: "LATEST" }), expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "场次详情" }));
    expect(screen.queryByRole("button", { name: /本群订阅/ })).toBeNull();
    expect(screen.getByRole("button", { name: "创建单场草稿" })).toBeVisible();
    expect(rpc.setScheduleFeed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: artist.name }));
    fireEvent.click(await screen.findByRole("button", { name: "本群订阅并自动发布该艺人场次" }));
    await waitFor(() =>
      expect(rpc.setScheduleFeed).toHaveBeenCalledWith({ parent: "spaces/campus", source: "eventernote:28", enabled: true }),
    );
    expect(rpc.createScheduleEvent).not.toHaveBeenCalled();
  });
  it("searches historical credits and shows the resume position without publishing old shows", async () => {
    setup(true);
    rpc.listScheduleCatalog.mockImplementation(async ({ view }) => ({
      events: view === "HISTORY" ? [{ ...show, source: "eventernote:archive", item: { ...show.item, status: "ARCHIVED" } }] : [],
      profiles: view === "ALL_ARTISTS" ? [artist] : [],
      total: 1,
      nextOffset: 0,
      archive: {
        status: "OK",
        historyDay: "2025-12-28",
        historyPage: 3,
        upcomingDay: "2027-01-03",
        upcomingPage: 1,
        pendingRetries: 1,
        pagesRead: 22,
      },
    }));
    fireEvent.click(screen.getByRole("button", { name: "共享资料库" }));
    fireEvent.click(screen.getByRole("button", { name: "历史档案" }));
    expect(await screen.findByText(/2025-12-28 · 第 3 页/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "场次详情" }));
    expect(screen.queryByRole("button", { name: "创建单场草稿" })).toBeNull();
    expect(screen.queryByRole("button", { name: /本群订阅/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "全部艺人" }));
    fireEvent.click(await screen.findByRole("button", { name: artist.name }));
    await screen.findByText("Spring tour");
    expect(rpc.listScheduleCatalog).toHaveBeenLastCalledWith(
      expect.objectContaining({ view: "HISTORY", artistKey: artist.key }),
      expect.anything(),
    );
    fireEvent.click(screen.getByRole("button", { name: "今日及以后" }));
    await waitFor(() =>
      expect(rpc.listScheduleCatalog).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: "FORWARD", artistKey: artist.key }),
        expect.anything(),
      ),
    );
    expect(rpc.setScheduleFeed).not.toHaveBeenCalled();
  });
  it("subscribes only the current group to the selected public source", async () => {
    setup(true);
    library();
    rpc.setScheduleFeed.mockResolvedValue({});
    fireEvent.click(screen.getByRole("button", { name: "共享资料库" }));
    fireEvent.click(await screen.findByRole("button", { name: "场次详情" }));
    fireEvent.click(screen.getByRole("button", { name: /本群订阅/ }));
    await waitFor(() => expect(rpc.setScheduleFeed).toHaveBeenCalledWith({ parent: "spaces/campus", source: show.source, enabled: true }));
    expect(rpc.createScheduleEvent).not.toHaveBeenCalled();
  });
  it("allows admins to subscribe to approved sources only", async () => {
    setup(true);
    rpc.listScheduleFeeds.mockResolvedValue({ feeds: [{ source: "comiket", enabled: false, status: "OFF", items: [] }] });
    rpc.setScheduleFeed.mockResolvedValue({});
    fireEvent.click(screen.getByRole("button", { name: "自动更新" }));
    fireEvent.click(await screen.findByRole("button", { name: "开启自动发布" }));
    await waitFor(() => expect(rpc.setScheduleFeed).toHaveBeenCalledWith({ parent: "spaces/campus", source: "comiket", enabled: true }));
  });
  it("only sends the numeric Eventernote artist key and rejects unrelated URLs", async () => {
    setup(true);
    rpc.listScheduleFeeds.mockResolvedValue({
      feeds: [{ source: "eventernote:28", artist: "水樹奈々", enabled: true, status: "OK", items: [] }],
    });
    rpc.setScheduleFeed.mockResolvedValue({});
    fireEvent.click(screen.getByRole("button", { name: "自动更新" }));
    const field = await screen.findByLabelText("Eventernote 艺人主页或 ID");
    const button = screen.getByRole("button", { name: /订阅并自动发布/ });
    fireEvent.change(field, { target: { value: "https://www.eventernote.com.example.org/actors/28" } });
    fireEvent.click(button);
    expect(await screen.findByText(/请粘贴 Eventernote/)).toBeVisible();
    fireEvent.change(field, { target: { value: "28" } });
    fireEvent.click(button);
    expect(await screen.findByText(/已订阅该艺人/)).toBeVisible();
    expect(rpc.setScheduleFeed).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "https://www.eventernote.com/actors/水瀬いのり/2890?ref=home" } });
    fireEvent.click(button);
    await waitFor(() =>
      expect(rpc.setScheduleFeed).toHaveBeenCalledWith({ parent: "spaces/campus", source: "eventernote:2890", enabled: true }),
    );
  });
  it("keeps the lineup, venue and known start when drafting an incomplete Eventernote listing", async () => {
    setup(false);
    rpc.listScheduleFeeds.mockResolvedValue({
      feeds: [
        {
          source: "eventernote:28",
          artist: "水樹奈々",
          enabled: true,
          status: "OK",
          items: [
            {
              title: "Concert",
              date: "2027-01-23",
              url: "https://www.eventernote.com/events/123",
              status: "DATE_ONLY",
              artists: "Nova、Luna",
              venue: "Hall A",
              startTime: "2027-01-23T08:30:00Z",
              doors: "16:00 JST",
            },
          ],
        },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "自动更新" }));
    expect(await screen.findByText("Hall A")).toBeVisible();
    expect(screen.queryByLabelText("Eventernote 艺人主页或 ID")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "核对并补充时间" }));
    expect(screen.getByLabelText("开始时间")).not.toHaveValue("");
    expect(screen.getByLabelText("结束时间")).toHaveValue("");
    expect(screen.getByLabelText("明星、声优或组合")).toHaveValue("Nova、Luna");
    expect(screen.getByDisplayValue("Hall A")).toBeVisible();
  });
  it("opens a synced event in the group instead of leaving for the external source", async () => {
    setup(false, true);
    rpc.listScheduleFeeds.mockResolvedValue({
      feeds: [
        {
          source: "eventernote:28",
          artist: "水樹奈々",
          enabled: true,
          status: "OK",
          items: [{ title: "Concert", date: "2027-03-02", uid: "exam", status: "SYNCED", startTime: "2027-03-02T10:00:00Z" }],
        },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "自动更新" }));
    fireEvent.click(await screen.findByRole("button", { name: "查看群日程与讨论" }));
    expect(await screen.findByText("期中考试")).toBeVisible();
  });
  it("leaves missing times empty for member submissions and never grants source controls", async () => {
    setup(false);
    rpc.listScheduleFeeds.mockResolvedValue({
      feeds: [
        {
          source: "nana",
          enabled: true,
          status: "ERROR",
          items: [{ date: "2027-01-23", title: "Meetup", status: "DATE_ONLY", url: "https://www.mizukinana.jp/schedule/" }],
        },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "自动更新" }));
    expect(await screen.findByText(/更新失败/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "暂停更新" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "核对并补充时间" }));
    expect(screen.getByLabelText("标题")).toHaveValue("Meetup");
    expect(screen.getByLabelText("开始时间")).toHaveValue("");
    expect(screen.getByLabelText("结束时间")).toHaveValue("");
    expect(screen.getByLabelText("明星、声优或组合")).toHaveValue("水樹奈々");
    expect(rpc.createScheduleEvent).not.toHaveBeenCalled();
  });
  it("recommends shows privately and loads related space posts across topic types", async () => {
    setup(false);
    const tag = "catalog/show/ef";
    rpc.listScheduleCatalog.mockResolvedValue({
      events: [{ ...show, discussionTag: tag, matchReason: "FOLLOW", matchName: artist.name }],
      topics: [
        { tag, title: show.item.title },
        { tag: "event/local", title: "Local" },
      ],
    });
    thread.mockReturnValue({ data: { pages: [{ memos: [{ name: "memos/one", content: "南门集合", tags: [tag] }] }] } });
    fireEvent.click(screen.getByRole("button", { name: "活动发现" }));
    expect(await screen.findByText("你关注的艺人 · 水樹奈々")).toBeVisible();
    expect(rpc.listScheduleCatalog).toHaveBeenCalledWith({ parent: "spaces/campus", view: "RECOMMENDED" }, expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "讨论动态" }));
    expect(await screen.findByText("南门集合")).toBeVisible();
    const request = thread.mock.lastCall?.[0];
    expect(request.filter).toContain('space == "spaces/campus"');
    expect(request.filter).toContain('visibility in ["SPACE"]');
    expect(request.filter).toContain('tag in ["catalog/show/ef","event/local"]');
    expect(request.orderBy).toBe("create_time desc");
    fireEvent.click(screen.getByRole("button", { name: "群内讨论" }));
    expect(await screen.findByTestId("composer")).toHaveTextContent("spaces/campus|catalog/show/ef");
    expect(rpc.createScheduleEvent).not.toHaveBeenCalled();
    expect(rpc.setFanPlan).not.toHaveBeenCalled();
  });
  it("filters personal history, saves explicit sharing and shows a peer summary without identifiers", async () => {
    setup(false);
    const first = {
      uid: "gig",
      title: "First stage",
      venue: "Garden",
      artists: ["Nova"],
      day: "2024-12-31",
      startTime: "2024-12-31T04:00:00Z",
    };
    const other = {
      ...first,
      uid: "other",
      title: "Second stage",
      venue: "Arena",
      artists: ["Sun"],
      day: "2025-02-03",
      startTime: "2025-02-03T12:00:00Z",
    };
    const totals = {
      year: "",
      shows: 2,
      artists: 2,
      venues: 2,
      performances: [
        { name: "Nova", count: 1 },
        { name: "Sun", count: 1 },
      ],
      checkins: [
        { name: "Garden", count: 1 },
        { name: "Arena", count: 1 },
      ],
    };
    let visibility = "PRIVATE";
    const peer = { user: "users/bob", nickname: "Bobby" };
    rpc.getFanProfile.mockImplementation(async ({ user }) =>
      user
        ? { member: peer, visibility: "SUMMARY", periods: [{ ...totals, performances: [], checkins: [] }], visits: [], sharedMembers: [] }
        : {
            member: { user: "users/alice" },
            visibility,
            periods: [totals, { ...totals, year: "2024", shows: 1, artists: 1, venues: 1 }],
            visits: [other, first],
            sharedMembers: [peer],
          },
    );
    rpc.setFanProfileSharing.mockImplementation(async (r) => {
      visibility = r.visibility;
      return {};
    });
    fireEvent.click(screen.getByRole("button", { name: "我的追星足迹" }));
    expect(await screen.findByText("本群展示 · 仅自己")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "2024 · 1" }));
    expect(screen.getByText(first.title)).toBeVisible();
    expect(screen.queryByText(other.title)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /全部年份/ }));
    fireEvent.click(screen.getByRole("button", { name: "艺人见面次数" }));
    fireEvent.click(screen.getByRole("button", { name: /Nova.*1 次/ }));
    expect(screen.queryByText(other.title)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "场馆打卡" }));
    fireEvent.click(screen.getByRole("button", { name: /Arena.*1 次/ }));
    expect(screen.getByText(other.title)).toBeVisible();
    expect(screen.queryByText(first.title)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "设置可见范围" }));
    fireEvent.click(screen.getByRole("button", { name: "仅统计" }));
    expect(rpc.setFanProfileSharing).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "保存展示设置" }));
    expect(await screen.findByText("本群展示 · 仅统计")).toBeVisible();
    expect(rpc.setFanProfileSharing).toHaveBeenCalledWith({ parent: "spaces/campus", visibility: "SUMMARY" });
    fireEvent.click(screen.getByRole("button", { name: "群友足迹" }));
    fireEvent.click(screen.getByRole("button", { name: /Bobby/ }));
    expect(await screen.findByText("这位群友只分享了统计数字。")).toBeVisible();
    expect(screen.queryByText(first.title)).toBeNull();
    expect(screen.queryByText(other.title)).toBeNull();
    expect(screen.queryByRole("button", { name: "设置可见范围" })).toBeNull();
    expect(rpc.getFanProfile).toHaveBeenLastCalledWith({ parent: "spaces/campus", user: "users/bob" }, expect.anything());
  });

  it("records a past visit only on explicit confirmation", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(new Date(2027, 4, 1).getTime());
    try {
      setup(false, true);
      fireEvent.click(await screen.findByRole("button", { name: /群日程.*\(1\)/ }));
      const attended = await screen.findByRole("button", { name: "标记参加过" });
      await waitFor(() => expect(attended).toBeEnabled());
      expect(rpc.setFanPlan).not.toHaveBeenCalled();
      fireEvent.click(attended);
      await waitFor(() =>
        expect(rpc.setFanPlan).toHaveBeenCalledWith({
          parent: "spaces/campus",
          choice: "ATTENDED",
          target: { case: "eventUid", value: "exam" },
        }),
      );
    } finally {
      clock.mockRestore();
    }
  });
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
    for (const lang of ["ja", "zh", "en"] as const) {
      for (const { info } of featured(lang)) expect(readFanInfo(encodeInfo(info))).toEqual(info);
    }
    for (const notes of ["原说明\n\n#Comiket", "[Fan event: concert]\nother: artist\n\n"]) {
      expect(encodeInfo(readFanInfo(notes))).toBe(notes);
    }
    expect(matches("Ｃｏｍｉｋｅｔ 109", "comiket")).toBe(true);
    expect(matches("Comiket 109", "C109")).toBe(true);
    expect(matches("水樹奈々", "水树奈奈")).toBe(true);
    expect(sourceURL("javascript:alert(1)")).toBeUndefined();
    expect(sourceURL("https://artist.example@other.example")).toBeUndefined();
  });
  it("uses Japanese for the event picker and recognises Japanese Comiket searches", () => {
    i18n.language = "ja-JP";
    try {
      setup(false);
      expect(screen.getByRole("button", { name: "推し活記録" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "ピックアップ" }));
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "コミケ109" } });
      expect(screen.getAllByRole("button", { name: "下書きに反映" })).toHaveLength(3);
      expect(screen.getByText("コミックマーケット109 1日目")).toBeVisible();
    } finally {
      i18n.language = "zh-Hans";
    }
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
