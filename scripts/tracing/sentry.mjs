import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import * as Sentry from "@sentry/node";

const PLACEHOLDER_DSN = "https://offline@offline.invalid/1";

function scrubber(root, secrets) {
  const replacements = [[root, "."], [homedir(), "~"], ...secrets.filter(Boolean).map((secret) => [secret, "[redacted]"])];
  const clean = (text) => replacements.reduce((value, [from, to]) => value.split(JSON.stringify(from).slice(1, -1)).join(to), text);
  return (payload) => JSON.parse(clean(JSON.stringify(payload)));
}

function countingTransport(delivery) {
  return (options) => {
    const transport = Sentry.makeNodeTransport(options);
    const send = async (envelope) => {
      try {
        const response = await transport.send(envelope);
        if (response?.statusCode >= 200 && response.statusCode < 300) delivery.accepted += 1;
        else delivery.refused.push(response?.statusCode ? `HTTP ${response.statusCode}` : "dropped by the SDK");
        return response;
      } catch (error) {
        delivery.refused.push(error?.code || error?.name || "network error");
        throw error;
      }
    };
    return { send, flush: (timeout) => transport.flush(timeout) };
  };
}

function captureTransport(directory) {
  let count = 0;
  mkdirSync(directory, { recursive: true });
  return (options) =>
    Sentry.createTransport(options, async (request) => {
      count += 1;
      writeFileSync(path.join(directory, `envelope-${String(count).padStart(5, "0")}.txt`), request.body);
      return { statusCode: 200 };
    });
}

const DSN_SHAPE = /^https?:\/\/[^@/\s]+@[^/:\s]+(:\d+)?\/([^\s]*\/)?\d+$/;

export function initSentry({ dsn, captureDir, root, secrets = [], delivery = { accepted: 0, refused: [] } }) {
  if (dsn && !DSN_SHAPE.test(dsn)) throw new Error("SENTRY_DSN is not a valid DSN. Its value is not printed.");
  const scrub = scrubber(root, [dsn, ...secrets]);
  Sentry.init({
    dsn: dsn || PLACEHOLDER_DSN,
    transport: dsn ? countingTransport(delivery) : captureTransport(captureDir),
    tracesSampleRate: 1,
    defaultIntegrations: false,
    serverName: "wind-tunnel",
    environment: "wind-tunnel",
    dataCollection: { userInfo: false },
    beforeSend: scrub,
    beforeSendSpan: scrub,
  });
  return Sentry;
}
