# Graphix MCP

Graphix is both a browser chart studio and a chart-rendering service that AI agents can call through the Model Context Protocol (MCP).

## Hosted interface

The MCP endpoint is `https://YOUR-WORKER.workers.dev/mcp`. The REST renderer is `POST https://YOUR-WORKER.workers.dev/api/render`; health is available at `/health`.

## MCP tools

| Tool | Purpose |
| --- | --- |
| `graphix_create_chart` | Send JSON rows and receive a PNG image, SVG markup, or both |
| `graphix_create_chart_from_csv` | Send CSV text and receive a rendered chart |
| `graphix_analyze_data` | Inspect row counts, numeric fields, missing values, ranges, means and sums |
| `graphix_export_csv` | Convert row objects to correctly escaped CSV |
| `graphix_list_chart_types` | Discover chart types and their field requirements |

Chart types: bar, line, area, scatter, pie and donut. Bar, line and area support multiple numeric series. Scatter requires numeric X and Y fields. Pie and donut require one numeric value field.

## Run locally

Requirements: Node.js 22.19+ and npm.

```bash
cd mcp
npm install
npm test
npm run dev
```

Connect MCP Inspector to `http://localhost:8787/mcp`.

## Deploy to Cloudflare Workers

```bash
cd mcp
npx wrangler login
npm install
npm run deploy
```

The first deploy creates a Worker named `graphix-mcp`. It does not replace the existing Graphix website Worker. Set an API token to protect the public endpoints:

```bash
npx wrangler secret put GRAPHIX_API_TOKEN
```

When the secret is configured, send `Authorization: Bearer YOUR_TOKEN` with both MCP and REST requests. Without it, endpoints are public. Keep the token private and rotate it if exposed.

## MCP client setup

Claude Code:

```bash
claude mcp add --transport http graphix https://YOUR-WORKER.workers.dev/mcp
```

For authenticated use, configure the client to send the bearer token as an Authorization header. Other MCP clients that support Streamable HTTP can use the same endpoint.

## REST example

```bash
curl -X POST "https://YOUR-WORKER.workers.dev/api/render" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  --output chart.png \
  -d '{
    "rows": [
      {"month":"Jan","revenue":120},
      {"month":"Feb","revenue":180},
      {"month":"Mar","revenue":155}
    ],
    "chartType":"bar",
    "xField":"month",
    "yField":"revenue",
    "title":"Monthly revenue",
    "outputFormat":"png"
  }'
```

Set `outputFormat` to `svg` to receive SVG instead. PNG is rasterized inside the Worker using resvg WebAssembly; no browser or external chart API is required.

## Input limits and privacy

- Up to 10,000 rows and 40 columns per chart request.
- CSV text is limited to 2 million characters; REST JSON request bodies are limited to 2 MB.
- Output dimensions are clamped to 480–1,600 px wide and 320–1,200 px high.
- No database or object storage is used. Requests are rendered in memory and are not retained by Graphix.
- Do not send credentials, secrets, or sensitive personal data in chart datasets.
- A public unauthenticated endpoint can be abused; configure `GRAPHIX_API_TOKEN` before sharing it widely.

## Development notes

The renderer in `src/renderer.js` is framework-independent and produces SVG. Both the MCP tools and REST endpoint use that same renderer. PNG conversion is isolated in `src/index.js` so the SVG engine remains testable without a Worker runtime.
