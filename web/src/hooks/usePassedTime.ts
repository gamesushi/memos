import { useEffect, useState } from "react";

/** Re-render when the scheduled instant arrives, including deadlines beyond a timer's range. */
export function usePassedTime(time?: number) {
  const [, tick] = useState(0);
  const remaining = time === undefined ? undefined : time - Date.now();
  useEffect(() => {
    if (remaining === undefined || !Number.isFinite(remaining) || remaining <= 0) return;
    const timer = window.setTimeout(() => tick((n) => n + 1), Math.min(remaining, 2147483647));
    return () => window.clearTimeout(timer);
  }, [remaining]);
  return remaining !== undefined && remaining <= 0;
}
