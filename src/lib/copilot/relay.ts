/**
 * 把上游的 NDJSON（一行一个 JSON）一行行转出去，每一行先过一遍 map（对话框的中转用它把最后一行换成浏览器要的样子）。
 *
 * 一次 pull 至少交出一行才返回（12-03）：回复那一行超过约 16 KB（两座公园、6 天的行程带着整个 trip）时会被拆成几块送到，
 * 原来读到半行就返回、什么都没交出去，ReadableStream 不会再来 pull，浏览器一直停在“在写说明”（线上 Copilot 7 秒就回了）。
 * 最后一行后面没有换行也照样交出去
 */
export function ndjsonRelay(upstream: Response, map: (event: Record<string, unknown>) => unknown): Response {
  const reader = upstream.body!.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  const emit = (controller: ReadableStreamDefaultController<Uint8Array>, line: string) =>
    controller.enqueue(encoder.encode(`${JSON.stringify(map(JSON.parse(line) as Record<string, unknown>))}\n`));
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          if (buffer.trim()) emit(controller, buffer);
          buffer = "";
          controller.close();
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        let sent = false;
        for (const line of lines) {
          if (!line.trim()) continue;
          emit(controller, line);
          sent = true;
        }
        if (sent) return;
      }
    },
    cancel() {
      void reader.cancel();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
}
