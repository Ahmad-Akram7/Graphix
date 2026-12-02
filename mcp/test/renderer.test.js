import test from "node:test";
import assert from "node:assert/strict";
import { analyzeRows, csvToString, parseCsv, renderChartSvg } from "../src/renderer.js";

const rows = [
  { Month: "Jan", Sales: 10, Profit: 3 },
  { Month: "Feb", Sales: 18, Profit: 7 },
  { Month: "Mar", Sales: 14, Profit: 5 }
];

test("renders valid SVG for supported chart families", () => {
  for (const chartType of ["bar", "line", "area", "pie", "donut"]) {
    const svg = renderChartSvg({ rows, chartType, xField: "Month", yField: "Sales" });
    assert.match(svg, /^<svg/);
    assert.ok(svg.endsWith("</svg>"));
    if (["pie", "donut"].includes(chartType)) {
      assert.match(svg, /Jan/);
    } else {
      assert.match(svg, /Sales/);
    }
  }
});
test("scatter requires numeric X and Y and renders points", () => {
  const svg = renderChartSvg({ rows: rows.map((r, i) => ({ ...r, Index: i + 1 })), chartType: "scatter", xField: "Index", yField: "Sales" });
  assert.match(svg, /<circle/);
});
test("supports multiple numeric series for line and bar charts", () => {
  const svg = renderChartSvg({ rows, chartType: "bar", xField: "Month", yFields: ["Sales", "Profit"] });
  assert.match(svg, /Profit/);
});
test("escapes data and titles before embedding them in SVG", () => {
  const svg = renderChartSvg({ rows: [{ label: "<script>", value: 2 }], xField: "label", yField: "value", title: "<unsafe>" });
  assert.doesNotMatch(svg, /<script>/);
  assert.match(svg, /&lt;unsafe&gt;/);
});
test("parses quoted CSV, escaped quotes and CRLF", () => {
  const parsed = parseCsv('Name,Value\r\n"North, West",12\r\n"He said ""yes""",14\r\n');
  assert.equal(parsed[0].Name, "North, West");
  assert.equal(parsed[1].Name, 'He said "yes"');
});
test("round-trips values through CSV export", () => {
  const csv = csvToString([{ Name: "A, B", Note: 'said "yes"' }]);
  const parsed = parseCsv(csv);
  assert.equal(parsed[0].Name, "A, B");
  assert.equal(parsed[0].Note, 'said "yes"');
});
test("analyzes numeric and text fields", () => {
  const summary = analyzeRows(rows);
  assert.equal(summary.rowCount, 3);
  assert.equal(summary.fields.find((f) => f.name === "Sales").sum, 42);
  assert.equal(summary.fields.find((f) => f.name === "Month").type, "text");
});

test("rejects pie charts with no positive values", () => {
  assert.throws(() => renderChartSvg({
    rows: [{ label: "A", value: 0 }, { label: "B", value: -1 }],
    chartType: "pie", xField: "label", yField: "value"
  }), /positive total/);
});
test("requires numeric X values for scatter charts", () => {
  assert.throws(() => renderChartSvg({
    rows: [{ category: "A", value: 2 }],
    chartType: "scatter", xField: "category", yField: "value"
  }), /numeric X and Y/);
});
