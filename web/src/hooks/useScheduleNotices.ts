import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceServiceClient } from "@/connect";

export const noticeKey = ["schedule-notices"] as const;

const base64UrlBytes = (text: string) => {
  const raw = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export async function registerScheduleBrowser(publicKey: string) {
  if (!publicKey || !window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    throw new Error("Push unavailable");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notification permission denied");
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) throw new Error("No active service worker");
  const key = base64UrlBytes(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    const current = new Uint8Array(subscription.options.applicationServerKey ?? new ArrayBuffer(0));
    if (key.length !== current.length || key.some((byte, i) => current[i] !== byte)) {
      await subscription.unsubscribe();
      subscription = null;
    }
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { keys } = subscription.toJSON();
  if (!keys?.auth || !keys.p256dh) throw new Error("No subscription keys");
  await spaceServiceClient.setSchedulePush({ endpoint: subscription.endpoint, auth: keys.auth, p256dh: keys.p256dh });
}

export function useScheduleNotices(viewer?: string) {
  const client = useQueryClient();
  const queryKey = [...noticeKey, viewer] as const;
  const query = useQuery({
    queryKey,
    enabled: !!viewer,
    gcTime: 0,
    staleTime: 15000,
    refetchInterval: 30000,
    retry: false,
    queryFn: ({ signal }) => spaceServiceClient.listScheduleNotices({}, { signal }),
  });
  const refresh = () => client.invalidateQueries({ queryKey });
  const read = useMutation({
    mutationFn: async (ids: string[]) => {
      for (let i = 0; i < ids.length; i += 1000) await spaceServiceClient.readScheduleNotices({ ids: ids.slice(i, i + 1000) });
    },
    onSettled: refresh,
  });
  const push = useMutation({
    mutationFn: async (enabled: boolean) => {
      if (enabled) await registerScheduleBrowser(query.data?.pushPublicKey ?? "");
      else await spaceServiceClient.setSchedulePush({});
    },
    onSettled: refresh,
  });
  const notices = query.isError ? [] : (query.data?.notices ?? []);
  return {
    notices,
    unread: notices.filter((n) => !n.read),
    read,
    push,
    configured: !!query.data?.pushPublicKey,
    enabled: !!query.data?.pushEnabled,
    error: query.isError,
    loading: query.isPending,
    refresh,
  };
}
