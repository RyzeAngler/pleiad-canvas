/** Named SSE events share the browser's reconnect and Last-Event-ID handling. */
export function connectEvents(
  url: string,
  handlers: Record<string, (data: unknown) => void>,
  options: { onOpen?: () => void; onError?: () => void; onInvalid?: (error: unknown) => void; onResync?: () => void } = {},
) {
  const source = new EventSource(`/api/v1${url}`);
  source.onopen = () => options.onOpen?.();
  source.onerror = () => options.onError?.();
  for (const [name, handle] of Object.entries(handlers)) {
    source.addEventListener(name, (event) => {
      try { handle(JSON.parse((event as MessageEvent<string>).data)); }
      catch (error) { options.onInvalid?.(error); }
    });
  }
  source.addEventListener("resync", () => options.onResync?.());
  return () => source.close();
}
