import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const finish = (unified: "stop" | "tool-calls") => ({ type: "finish", finishReason: { unified, raw: undefined }, logprobs: undefined, usage });
const text = (t: string) => [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: t }, { type: "text-end", id: "t" }, finish("stop")];

/** A model whose first call is `first` chunks and every later call answers `then` in text. */
function scripted(first: object[], then: string) {
  let calls = 0;
  return new MockLanguageModelV4({
    doStream: async () => ({ stream: simulateReadableStream({ chunks: (calls++ === 0 ? first : text(then)) as never }) }),
  });
}

export const textModel = (t: string) => scripted(text(t), t);

/** First call asks to run the `remember` tool; later calls answer "ok". */
export const rememberModel = () =>
  scripted([{ type: "tool-call", toolCallId: "c1", toolName: "remember", input: JSON.stringify({ note: "likes tea" }) }, finish("tool-calls")], "ok");
