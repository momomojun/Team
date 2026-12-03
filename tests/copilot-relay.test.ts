// 对话框中转：上游的 NDJSON 一行行转出去，一行被拆成几块、最后一行没有换行都要转全（12-03 线上大的回复卡住）
import assert from "node:assert/strict";
import { test } from "node:test";
import { ndjsonRelay } from "../src/lib/copilot/relay";

/** 上游按给定的几块送出字节（模拟一行被拆成几块、最后一行没有换行） */
function upstream(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  );
}

const lines = async (response: Response) => (await response.text()).split("\n").filter(Boolean).map((line) => JSON.parse(line));

test("a reply line split across chunks still comes through (12-03: the chat hung on 18 KB replies)", async () => {
  const reply = JSON.stringify({ type: "reply", text: "x".repeat(20000) });
  const chunks = ['{"type":"progress","step":"write"}\n', reply.slice(0, 7000), reply.slice(7000, 15000), `${reply.slice(15000)}\n`];
  const out = await lines(ndjsonRelay(upstream(chunks), (event) => event));
  assert.deepEqual(out.map((event) => event.type), ["progress", "reply"]);
  assert.equal(out[1].text.length, 20000);
});

test("the last line is relayed even without a trailing newline, and map is applied", async () => {
  const out = await lines(ndjsonRelay(upstream(['{"type":"progress"}\n{"type":"re', 'ply","n":1}']), (event) => ({ ...event, seen: true })));
  assert.deepEqual(out, [
    { type: "progress", seen: true },
    { type: "reply", n: 1, seen: true },
  ]);
});
