import { useEffect, useRef, useState } from "react";
import type { LiveEvent } from "./api";

export type StreamState = "connecting" | "live" | "offline";

/**
 * Subscribes to the server's live event stream (SSE) with a role token and calls `onEvent` for every change
 * that role may see. The browser reconnects on its own and resumes from the last event id.
 */
export function useEvents(token: string | null, onEvent: (e: LiveEvent) => void): StreamState {
  const [state, setState] = useState<StreamState>("connecting");
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!token) return;
    const source = new EventSource(`/api/events/stream?token=${encodeURIComponent(token)}`);
    const kinds = ["transfer.created", "transfer.updated", "alert.created", "alert.updated", "stoplist.added", "demo.reset"];
    const listener = (ev: MessageEvent<string>) => {
      try {
        handler.current(JSON.parse(ev.data) as LiveEvent);
      } catch {
        /* malformed event: ignore */
      }
    };
    kinds.forEach((k) => source.addEventListener(k, listener as EventListener));
    source.onopen = () => setState("live");
    source.onerror = () => setState(source.readyState === EventSource.CLOSED ? "offline" : "connecting");
    return () => {
      kinds.forEach((k) => source.removeEventListener(k, listener as EventListener));
      source.close();
    };
  }, [token]);

  return state;
}
