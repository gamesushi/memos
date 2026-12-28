import { afterEach, expect, it, vi } from "vitest";
import { registerScheduleBrowser } from "@/hooks/useScheduleNotices";

const setSchedulePush = vi.hoisted(() => vi.fn());
vi.mock("@/connect", () => ({ spaceServiceClient: { setSchedulePush } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("sends only the subscription fields after the user grants permission", async () => {
  const subscribe = vi
    .fn()
    .mockResolvedValue({ endpoint: "https://fcm.googleapis.com/test", toJSON: () => ({ keys: { auth: "auth", p256dh: "key" } }) });
  const permission = vi.fn().mockResolvedValueOnce("denied").mockResolvedValueOnce("granted");
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("PushManager", {});
  vi.stubGlobal("Notification", { requestPermission: permission });
  vi.stubGlobal("navigator", {
    serviceWorker: { getRegistration: async () => ({ active: {}, pushManager: { getSubscription: async () => null, subscribe } }) },
  });
  await expect(registerScheduleBrowser("AQID")).rejects.toThrow("permission denied");
  expect(setSchedulePush).not.toHaveBeenCalled();
  await registerScheduleBrowser("AQID");
  expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([1, 2, 3]) });
  expect(setSchedulePush).toHaveBeenCalledWith({ endpoint: "https://fcm.googleapis.com/test", auth: "auth", p256dh: "key" });
});

it("shows a private prompt and opens only the local inbox", async () => {
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const handlers = new Map<string, (event: unknown) => void>();
  const navigator = { language: "zh-Hans" };
  vi.stubGlobal("__MEMOS_SW_MANIFEST__", { version: "test", precache: [], onDemandAssets: [] });
  vi.stubGlobal("self", {
    location: { origin: "https://app.example" },
    navigator,
    registration: { showNotification },
    clients: { openWindow },
    addEventListener: (type: string, listener: (event: unknown) => void) => handlers.set(type, listener),
  });
  // Load the classic worker script for its event registrations.
  const scripts = import.meta.glob("../src/sw/sw.ts");
  await scripts["../src/sw/sw.ts"]();
  const waitUntil = vi.fn();
  handlers.get("push")?.({ data: { text: () => "Exam room 101" }, waitUntil });
  expect(showNotification).not.toHaveBeenCalled();
  handlers.get("push")?.({ data: { text: () => "schedule-42" }, waitUntil });
  expect(showNotification).toHaveBeenCalledWith("StarMeet", { body: "有新的日程消息，请查看收件箱。", tag: "schedule-42" });
  navigator.language = "ja-JP";
  handlers.get("push")?.({ data: { text: () => "schedule-43" }, waitUntil });
  expect(showNotification).toHaveBeenLastCalledWith("StarMeet", {
    body: "予定のお知らせが届きました。受信トレイをご確認ください。",
    tag: "schedule-43",
  });
  const close = vi.fn();
  handlers.get("notificationclick")?.({ notification: { tag: "schedule-42", close }, waitUntil });
  expect(close).toHaveBeenCalled();
  expect(openWindow).toHaveBeenCalledWith("https://app.example/inbox");
});
