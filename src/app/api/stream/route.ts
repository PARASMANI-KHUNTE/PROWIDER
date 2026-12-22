import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      let lastVersion = -1;
      let lastHeartbeat = Date.now();
      const startedAt = Date.now();

      const close = () => {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      };

      req.signal.addEventListener("abort", close);

      const send = (chunk: string) => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            close();
          }
        }
      };

      const check = async () => {
        try {
          const state = await db.appState.findUnique({ where: { id: 1 } });
          const version = state?.version ?? 0;
          if (lastVersion === -1) {
            lastVersion = version;
            send(`event: open\ndata: ${JSON.stringify({ version })}\n\n`);
          } else if (version !== lastVersion) {
            lastVersion = version;
            send(`event: change\ndata: ${JSON.stringify({ version })}\n\n`);
          }
        } catch {
          // ignore transient db errors on poll
        }
      };

      await check();

      const interval = setInterval(async () => {
        if (closed || Date.now() - startedAt > 55_000) {
          clearInterval(interval);
          close();
          return;
        }
        await check();
        if (Date.now() - lastHeartbeat >= 15_000) {
          lastHeartbeat = Date.now();
          send(`: heartbeat\n\n`);
        }
      }, 2_000);

      req.signal.addEventListener("abort", () => clearInterval(interval));
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
