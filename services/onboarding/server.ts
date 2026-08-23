// Loopback HTTP front for the setup interview.
//
// Electron main is the only client. Nothing here touches Paperclip: the graph
// emits a package and main performs the import, which is what keeps the setup
// agent out of the company it creates.

// Imports are evaluated in order, so `.env` is on process.env before any
// module that reads a key is constructed.
import "./env.js";

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { busFor, disposeBus } from "./bus.js";
import { buildGraph, type OnboardingGraph } from "./graph.js";
import { OPENING_QUESTION } from "./nodes/interview.js";
import { canCreateEarly } from "./slots.js";
import type { OnboardEvent } from "./types.js";

const HOST = "127.0.0.1";
const PORT = Number(process.env.ONBOARDING_PORT ?? 8788);

let graph: OnboardingGraph | null = null;
function getGraph(): OnboardingGraph {
  if (!graph) graph = buildGraph();
  return graph;
}

interface Thread {
  id: string;
  turns: number;
  createdAt: number;
}

const threads = new Map<string, Thread>();

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function configFor(threadId: string) {
  return { configurable: { thread_id: threadId }, recursionLimit: 25 };
}

async function stateOf(threadId: string) {
  const snapshot = await getGraph().getState(configFor(threadId));
  return snapshot.values as {
    slots?: Record<string, unknown>;
    pkg?: unknown;
    turns?: number;
  };
}

/**
 * Run one turn and stream events as they happen. The graph writes to the
 * thread's bus; we forward everything until the run settles.
 */
async function streamTurn(
  res: ServerResponse,
  thread: Thread,
  input: Record<string, unknown>,
): Promise<void> {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });

  const bus = busFor(thread.id);
  const send = (event: OnboardEvent) => {
    if (res.writableEnded) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  const unsubscribe = bus.subscribe(send);

  try {
    await getGraph().invoke(input, configFor(thread.id));
  } catch (error) {
    console.error("[onboarding] turn failed:", error);
    send({
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  } finally {
    send({ type: "done" });
    unsubscribe();
    if (!res.writableEnded) res.end();
  }
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://${HOST}:${PORT}`);
  const parts = url.pathname.split("/").filter(Boolean);

  if (req.method === "GET" && url.pathname === "/health") {
    return json(res, 200, { ok: true, threads: threads.size });
  }

  // POST /threads - start an interview and return the opening question.
  if (req.method === "POST" && url.pathname === "/threads") {
    const id = randomUUID();
    const thread: Thread = { id, turns: 0, createdAt: Date.now() };
    threads.set(id, thread);

    await getGraph().updateState(configFor(id), {
      threadId: id,
      messages: [new AIMessage(OPENING_QUESTION)],
    });

    return json(res, 200, {
      threadId: id,
      message: OPENING_QUESTION,
      canCreate: false,
    });
  }

  if (parts[0] === "threads" && parts[1]) {
    const thread = threads.get(parts[1]);
    if (!thread) return json(res, 404, { error: "Unknown thread." });

    // POST /threads/:id/turns - operator reply, SSE stream of progress.
    if (req.method === "POST" && parts[2] === "turns") {
      const body = await readBody(req);
      const text = String(body.text ?? "").trim();
      const forceCompile = Boolean(body.forceCompile);
      if (!text && !forceCompile) return json(res, 400, { error: "Empty reply." });

      thread.turns += 1;
      const messages = text ? [new HumanMessage(text)] : [];
      return streamTurn(res, thread, {
        threadId: thread.id,
        turns: thread.turns,
        forceCompile,
        messages,
      });
    }

    // POST /threads/:id/compile - jump straight to the package.
    if (req.method === "POST" && parts[2] === "compile") {
      return streamTurn(res, thread, {
        threadId: thread.id,
        turns: thread.turns,
        forceCompile: true,
        messages: [],
      });
    }

    if (req.method === "GET" && parts[2] === "preview") {
      const values = await stateOf(thread.id);
      return json(res, 200, {
        slots: values.slots ?? {},
        pkg: values.pkg ?? null,
        canCreate: canCreateEarly((values.slots ?? {}) as never),
      });
    }

    // DELETE /threads/:id - abort or post-apply wipe. No durable identity survives.
    if (req.method === "DELETE") {
      threads.delete(thread.id);
      disposeBus(thread.id);
      return json(res, 200, { ok: true });
    }
  }

  json(res, 404, { error: "Not found." });
}

const server = createServer((req, res) => {
  // Loopback only. This service must never be reachable off the machine.
  const remote = req.socket.remoteAddress ?? "";
  if (!remote.includes("127.0.0.1") && remote !== "::1") {
    res.writeHead(403).end();
    return;
  }
  handle(req, res).catch((error) => {
    console.error("[onboarding] unhandled:", error);
    if (!res.headersSent) json(res, 500, { error: "Internal error." });
    else res.end();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[onboarding] setup service listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
