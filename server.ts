// redirectrace — paste a URL, watch every redirect hop race to the finish.
// One tool: server fetches with manual redirect following, times each hop.

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const HOP_TIMEOUT_MS = 8000;
const MAX_HOPS = 10;

type Hop = {
  url: string;
  status: number | null;
  statusText: string;
  ms: number;
  note?: string;
};

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/api/trace") {
      return handleTrace(url.searchParams.get("url")?.trim() ?? "");
    }

    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    // prevent path traversal
    if (pathname.includes("..")) return new Response("Not found", { status: 404 });
    const file = Bun.file(`public${pathname}`);
    if (await file.exists()) return new Response(file);
    return new Response("Not found", { status: 404 });
  },
});

console.log(`redirectrace listening on http://localhost:${server.port}`);

async function handleTrace(target: string): Promise<Response> {
  if (!target) return json({ ok: false, error: "Paste a URL first." }, 400);

  let current: URL;
  try {
    current = new URL(target.includes("://") ? target : `https://${target}`);
    if (!/^https?:$/.test(current.protocol)) throw new Error("bad protocol");
  } catch {
    return json({ ok: false, error: "That doesn't look like an http(s) URL." }, 400);
  }

  const hops: Hop[] = [];
  const seen = new Set<string>();
  let outcome: "landed" | "loop" | "too-many" | "error" = "landed";
  let error: string | undefined;

  for (let i = 0; i < MAX_HOPS; i++) {
    if (seen.has(current.toString())) {
      outcome = "loop";
      hops.push({
        url: current.toString(),
        status: null,
        statusText: "",
        ms: 0,
        note: "Redirect loop — this URL already appeared in the chain.",
      });
      break;
    }
    seen.add(current.toString());

    if (isBlockedHost(current.hostname)) {
      outcome = "error";
      error = "Stopped: a hop points at a local or private address, which redirectrace won't follow.";
      break;
    }

    const started = performance.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), HOP_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(current.toString(), {
        signal: ctrl.signal,
        redirect: "manual",
        headers: {
          "user-agent": "redirectrace/1.0 (+https://www.ziola.dev) - redirect tracer",
          accept: "text/html,application/xhtml+xml,*/*",
        },
      });
    } catch (e) {
      clearTimeout(timer);
      const msg = e instanceof Error ? e.message : String(e);
      outcome = "error";
      error = /aborted|abort/i.test(msg)
        ? `Timed out waiting on ${current.hostname} (8s per hop). It might be slow or blocking bots.`
        : `Couldn't reach ${current.hostname} (${friendlyFetchError(msg)}). Check the address and try again.`;
      break;
    } finally {
      clearTimeout(timer);
    }
    const ms = Math.round(performance.now() - started);

    // Don't download the body — headers carry everything a hop needs.
    try {
      await res.body?.cancel();
    } catch {
      // already consumed / gone; nothing to do
    }

    const location = res.headers.get("location");
    const isRedirect = res.status >= 300 && res.status < 400 && res.status !== 304;

    if (isRedirect) {
      if (!location) {
        hops.push({
          url: current.toString(),
          status: res.status,
          statusText: res.statusText,
          ms,
          note: `HTTP ${res.status} but no Location header — the chain ends here.`,
        });
        break;
      }
      hops.push({ url: current.toString(), status: res.status, statusText: res.statusText, ms });
      try {
        current = new URL(location, current);
        if (!/^https?:$/.test(current.protocol)) throw new Error("bad protocol");
      } catch {
        outcome = "error";
        error = `The redirect points somewhere redirectrace can't follow: ${location}`;
        break;
      }
      continue;
    }

    // Non-redirect status: this is the landing.
    hops.push({
      url: current.toString(),
      status: res.status,
      statusText: res.statusText,
      ms,
      note: res.status >= 400 ? `Landed on an error page (HTTP ${res.status}).` : undefined,
    });
    break;
  }

  if (hops.length === MAX_HOPS && outcome === "landed") {
    // Loop ended exactly at the cap without landing — check whether the last
    // hop was a redirect; if so, we ran out of road, not out of chain.
    const last = hops[hops.length - 1];
    if (last.status !== null && last.status >= 300 && last.status < 400 && last.status !== 304) {
      outcome = "too-many";
    }
  }

  const totalMs = hops.reduce((sum, h) => sum + h.ms, 0);
  const finalUrl = hops.length ? hops[hops.length - 1].url : current.toString();

  if (outcome === "error") {
    return json({ ok: false, hops, finalUrl, hopCount: hops.length, totalMs, outcome, error }, 502);
  }
  return json({
    ok: true,
    hops,
    finalUrl,
    hopCount: hops.length,
    totalMs,
    outcome,
    redirectCount: Math.max(0, hops.length - 1),
  });
}

// Bun's fetch errors carry long, technical tails ("pass `verbose: true`…");
// strip those so the UI stays plain-English.
function friendlyFetchError(msg: string): string {
  if (/ENOTFOUND|getaddrinfo|name resolution|DNS/i.test(msg)) return "that hostname doesn't resolve";
  if (/ECONNREFUSED/i.test(msg)) return "the connection was refused";
  if (/ECONNRESET|socket/i.test(msg)) return "the connection dropped";
  if (/certificate|SSL|TLS/i.test(msg)) return "the TLS certificate couldn't be verified";
  return "the host didn't answer";
}

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (h === "localhost" || h === "::1" || h === "0.0.0.0") return true;
  if (/^127\./.test(h) || /^0\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  return false;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}
