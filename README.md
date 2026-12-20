# redirectrace

Paste a URL. Watch every redirect hop it takes — status code and milliseconds for each — drawn as a race path to the finish.

**Live:** https://redirectrace.onrender.com

A URL rarely goes straight where it points. Short links bounce through trackers, `http` upgrades to `https`, old paths forward to new ones — and every bounce is latency your visitors pay before the page even starts loading. redirectrace makes the chain visible: each hop, its status code, and how long it took.

## Try it

Paste any URL and hit **Race it**. Good test cases:

- `http://github.com` — watch the `http` → `https` upgrade hop
- `https://httpbin.org/redirect/3` — a three-bounce chain
- A short link — see where it actually goes before you click it

## What it shows

- Every hop in order, with its HTTP status (301, 302, 200, 404…)
- Milliseconds per hop, with a timing bar scaled to the slowest one
- A summary: total hops, total time, final status, redirect count
- Plain-English verdicts for the edge cases: direct landing, redirect loop, too many hops, error page, unreachable host

## How it works

One Bun process serves the page and a single API endpoint. The server fetches the URL with manual redirect handling, following each `Location` header itself and timing every hop. Response bodies are never downloaded — headers carry everything a hop needs. No accounts, no database, no history; stateless by design.

## API

`GET /api/trace?url=<url>` returns JSON:

```json
{
  "ok": true,
  "hops": [
    { "url": "http://github.com", "status": 301, "statusText": "Moved Permanently", "ms": 84 },
    { "url": "https://github.com/", "status": 200, "statusText": "OK", "ms": 147 }
  ],
  "finalUrl": "https://github.com/",
  "hopCount": 2,
  "totalMs": 231,
  "outcome": "landed",
  "redirectCount": 1
}
```

Outcomes: `landed` (reached a non-redirect status), `loop` (a URL repeated — it would bounce forever), `too-many` (still redirecting after 10 hops). Unreachable hosts and private/local addresses return `ok: false` with a plain-English error.

## Run it yourself

```bash
bun server.ts
# → http://localhost:3000
```

Requires [Bun](https://bun.sh). No dependencies to install.

## Limits, stated plainly

- Follows at most 10 hops, 8 seconds per hop.
- Reads response headers only — bodies are never downloaded.
- Won't fetch private, loopback, or link-local addresses.
- Timings are server-side (from the server's region to the target), not your browser's. They show the shape of the chain, not your personal latency.

## The series

redirectrace is one of a set of tiny utilities — small tools, one job each:

- [metapreview](https://metapreview.onrender.com) — see how a link looks when shared, and which tags are missing
- [jsontype](https://jsontype.onrender.com) — JSON in, TypeScript types out
- redirectrace — where a URL actually goes before it lands

More at [ziola.dev](https://ziola.dev).
