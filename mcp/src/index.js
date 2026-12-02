import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { analyzeRows, csvToString, parseCsv, renderChartSvg, validateRows } from "./renderer.js";
import { Resvg, initWasm } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm?module";

let wasmReady;
async function renderPng(svg) {
  wasmReady ??= initWasm(resvgWasm);
  await wasmReady;
  const rendered = new Resvg(svg, { fitTo: { mode: "original" }, background: "#ffffff" });
  return rendered.render().asPng();
}
function base64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
function chartOptions(input) {
  return {
    rows: input.rows,
    chartType: input.chartType,
    xField: input.xField,
    yField: input.yField,
    yFields: input.yFields,
    title: input.title,
    width: input.width,
    height: input.height,
    theme: input.theme,
    sort: input.sort,
    showValues: input.showValues
  };
}
async function createChartResult(input) {
  const svg = renderChartSvg(chartOptions(input));
  const output = input.outputFormat ?? "both";
  const content = [{ type: "text", text: `Rendered ${input.chartType} chart “${input.title ?? "Graphix chart"}” from ${input.rows.length} rows. Dimensions: ${input.width ?? 960}×${input.height ?? 560}. Fields: ${[input.xField, ...(input.yFields ?? [input.yField])].filter(Boolean).join(", ")}.` }];
  if (output === "svg" || output === "both") content.push({ type: "text", text: svg });
  if (output === "png" || output === "both") {
    const png = await renderPng(svg);
    content.push({ type: "image", data: base64(png), mimeType: "image/png" });
  }
  return { content };
}
const rowSchema = z.array(z.record(z.string(), z.unknown())).min(1).max(10000);
const chartSchema = {
  rows: rowSchema.describe("Array of row objects; every object uses the same column names"),
  chartType: z.enum(["bar", "line", "area", "scatter", "pie", "donut"]).default("bar"),
  xField: z.string().min(1),
  yField: z.string().min(1).optional(),
  yFields: z.array(z.string().min(1)).max(6).optional(),
  title: z.string().max(120).optional(),
  width: z.number().int().min(480).max(1600).default(960),
  height: z.number().int().min(320).max(1200).default(560),
  theme: z.enum(["light", "dark"]).default("light"),
  sort: z.enum(["none", "asc", "desc"]).default("none"),
  showValues: z.boolean().default(false),
  outputFormat: z.enum(["png", "svg", "both"]).default("both")
};
function createServer() {
  const server = new McpServer({ name: "graphix", version: "1.0.0" });
  server.registerTool("graphix_create_chart", {
    title: "Create chart",
    description: "Render structured tabular data as a chart. Returns a real PNG image and/or SVG markup. Supports bar, line, area, scatter, pie and donut charts, multi-series bar/line/area charts, light/dark themes, sorting and configurable dimensions. Scatter requires numeric X and Y fields.",
    inputSchema: chartSchema
  }, async (input) => {
    try { validateRows(input.rows); return await createChartResult(input); }
    catch (error) { return { isError: true, content: [{ type: "text", text: error.message }] }; }
  });
  server.registerTool("graphix_create_chart_from_csv", {
    title: "Create chart from CSV",
    description: "Parse CSV text and render it as a PNG/SVG chart. CSV must have a header row. Use the same chart options as graphix_create_chart.",
    inputSchema: {
      csv: z.string().min(1).max(2_000_000),
      chartType: chartSchema.chartType,
      xField: z.string().min(1),
      yField: z.string().min(1).optional(),
      yFields: chartSchema.yFields,
      title: chartSchema.title,
      width: chartSchema.width,
      height: chartSchema.height,
      theme: chartSchema.theme,
      sort: chartSchema.sort,
      showValues: chartSchema.showValues,
      outputFormat: chartSchema.outputFormat
    }
  }, async ({ csv, ...options }) => {
    try { return await createChartResult({ ...options, rows: parseCsv(csv) }); }
    catch (error) { return { isError: true, content: [{ type: "text", text: error.message }] }; }
  });
  server.registerTool("graphix_analyze_data", {
    title: "Analyze dataset",
    description: "Return row/column counts and per-field numeric statistics or text-field counts before charting.",
    inputSchema: { rows: rowSchema }
  }, async ({ rows }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(analyzeRows(rows), null, 2) }] }; }
    catch (error) { return { isError: true, content: [{ type: "text", text: error.message }] }; }
  });
  server.registerTool("graphix_export_csv", {
    title: "Export CSV",
    description: "Convert an array of row objects back into downloadable CSV text with correct quoting.",
    inputSchema: { rows: rowSchema }
  }, async ({ rows }) => {
    try { return { content: [{ type: "text", text: csvToString(rows) }] }; }
    catch (error) { return { isError: true, content: [{ type: "text", text: error.message }] }; }
  });
  server.registerTool("graphix_list_chart_types", {
    title: "List chart types",
    description: "Describe supported chart types and the fields each chart requires.",
    inputSchema: {}
  }, async () => ({
    content: [{ type: "text", text: JSON.stringify([
      { type: "bar", use: "Compare values across categories", fields: "categorical X + one or more numeric Y fields" },
      { type: "line", use: "Show change across ordered categories or time", fields: "X + one or more numeric Y fields" },
      { type: "area", use: "Show magnitude and trend over an ordered X axis", fields: "X + one or more numeric Y fields" },
      { type: "scatter", use: "Inspect the relationship between two numeric variables", fields: "numeric X + one numeric Y field" },
      { type: "pie", use: "Show parts of a whole", fields: "category X + one numeric Y field" },
      { type: "donut", use: "Show parts of a whole with a total in the centre", fields: "category X + one numeric Y field" }
    ], null, 2) }]
  }));
  return server;
}
const mcpHandler = createMcpHandler(createServer, { route: "/mcp" });

function authorized(request, env) {
  if (!env.GRAPHIX_API_TOKEN) return true;
  return request.headers.get("authorization") === `Bearer ${env.GRAPHIX_API_TOKEN}`;
}
function corsHeaders(origin) {
  return {
    "access-control-allow-origin": origin || "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-max-age": "86400",
    "vary": "Origin"
  };
}
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ service: "graphix-mcp", status: "ok", version: "1.0.0" });
    if (url.pathname === "/api/render") {
      if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders(request.headers.get("origin")) });
      if (request.method !== "POST") return Response.json({ error: "Use POST /api/render" }, { status: 405 });
      if (!authorized(request, env)) return Response.json({ error: "Unauthorized" }, { status: 401 });
      try {
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 2_000_000) {
          return Response.json({ error: "Request body exceeds 2 MB" }, { status: 413 });
        }
        const input = JSON.parse(raw);
        const svg = renderChartSvg(input);
        const format = input.outputFormat || "png";
        const headers = { ...corsHeaders(request.headers.get("origin")), "cache-control": "no-store" };
        if (format === "svg") return new Response(svg, { headers: { ...headers, "content-type": "image/svg+xml; charset=utf-8" } });
        const png = await renderPng(svg);
        return new Response(png, { headers: { ...headers, "content-type": "image/png", "content-disposition": 'inline; filename="graphix-chart.png"' } });
      } catch (error) {
        return Response.json({ error: error.message || "Unable to render chart" }, { status: 400, headers: corsHeaders(request.headers.get("origin")) });
      }
    }
    if (url.pathname === "/mcp") {
      if (request.method === "OPTIONS") return mcpHandler(request, env, ctx);
      if (!authorized(request, env)) return Response.json({ error: "Unauthorized" }, { status: 401 });
      return mcpHandler(request, env, ctx);
    }
    return Response.json({ service: "Graphix MCP", endpoints: { mcp: "/mcp", render: "POST /api/render", health: "/health" } });
  }
};