import { LlmClient } from "../runtime/llm.js";
import { estimateTokens } from "./util.js";

export class BudgetExceeded extends Error {
  constructor(message) {
    super(message);
    this.name = "BudgetExceeded";
  }
}

export class Meter {
  constructor({ maxUsd = 1, priceInPerM = 0.1, priceOutPerM = 0.4 } = {}) {
    this.maxUsd = maxUsd;
    this.priceInPerM = priceInPerM;
    this.priceOutPerM = priceOutPerM;
    this.reset();
  }

  reset() {
    this.inputTokens = 0;
    this.outputTokens = 0;
    this.calls = 0;
    this.estimatedCalls = 0;
    this.listeners = new Set();
  }

  add(inputTokens, outputTokens, estimated) {
    this.inputTokens += inputTokens;
    this.outputTokens += outputTokens;
    this.calls += 1;
    if (estimated) this.estimatedCalls += 1;
    for (const listener of this.listeners) listener(this.snapshot());
  }

  get costUsd() {
    return (this.inputTokens * this.priceInPerM + this.outputTokens * this.priceOutPerM) / 1_000_000;
  }

  get exceeded() {
    return this.costUsd >= this.maxUsd;
  }

  snapshot() {
    return {
      calls: this.calls,
      estimatedCalls: this.estimatedCalls,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      totalTokens: this.inputTokens + this.outputTokens,
      costUsd: this.costUsd,
      maxUsd: this.maxUsd,
    };
  }
}

export class MeteredLlm extends LlmClient {
  constructor({ meter, ...options }) {
    super(options);
    this.meter = meter;
  }

  async chat(request) {
    if (this.meter.exceeded) {
      throw new BudgetExceeded(`Cost cap of $${this.meter.maxUsd.toFixed(2)} reached.`);
    }
    const promptTokens = estimateTokens(JSON.stringify(request.messages)) + estimateTokens(JSON.stringify(request.tools || []));
    const reply = await super.chat(request);
    const reported = reply.usage && Number.isFinite(reply.usage.prompt_tokens) && Number.isFinite(reply.usage.completion_tokens);
    if (reported) {
      this.meter.add(reply.usage.prompt_tokens, reply.usage.completion_tokens, false);
    } else {
      const produced = estimateTokens(reply.content) + estimateTokens(JSON.stringify(reply.toolCalls || []));
      this.meter.add(promptTokens, produced, true);
    }
    return reply;
  }
}
