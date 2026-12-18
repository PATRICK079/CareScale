import { LocationContext } from "./locations";
import { useContext } from "react";
import { useEffect, useEffectEvent } from "react";
export function useLive(
  token: () => Promise<string | null>,
  refresh: () => void,
  enabled: boolean,
) {
  const location = useContext(LocationContext);
  const authorize = useEffectEvent(token);
  const reload = useEffectEvent(refresh);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let previous = "";
    async function connect() {
      while (!controller.signal.aborted) {
        try {
          const response = await fetch("/api/v1/notifications/stream", {
            headers: {
              ...(location ? { "X-CareScale-Location": location } : {}),
              Authorization: "Bearer " + (await authorize()),
            },
            signal: controller.signal,
          });
          if (response.status === 401 || response.status === 403) {
            reload();
            return;
          }
          if (!response.ok || !response.body) throw Error();
          const reader = response.body
            .pipeThrough(new TextDecoderStream())
            .getReader();
          let pending = "";
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            pending += value;
            const lines = pending.split("\n");
            pending = lines.pop() || "";
            for (const line of lines)
              if (line.startsWith("data:") && line !== previous) {
                reload();
                previous = line;
              }
          }
        } catch {
          if (controller.signal.aborted) return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
    void connect();
    return () => controller.abort();
  }, [enabled, location]);
}
