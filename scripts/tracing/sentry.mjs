import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import * as Sentry from "@sentry/node";

const PLACEHOLDER_DSN = "https://offline@offline.invalid/1";

function scrubber(root) {
  const clean = (text) => text.split(root).join(".").split(homedir()).join("~");
  return (event) => JSON.parse(clean(JSON.stringify(event)));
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

export function initSentry({ dsn, captureDir, root }) {
  if (dsn && !DSN_SHAPE.test(dsn)) throw new Error("SENTRY_DSN is not a valid DSN. Its value is not printed.");
  Sentry.init({
    dsn: dsn || PLACEHOLDER_DSN,
    ...(dsn ? {} : { transport: captureTransport(captureDir) }),
    tracesSampleRate: 1,
    defaultIntegrations: false,
    serverName: "wind-tunnel",
    environment: "wind-tunnel",
    beforeSend: scrubber(root),
  });
  return Sentry;
}
