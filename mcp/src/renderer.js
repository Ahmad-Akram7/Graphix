const PALETTES = {
  light: ["#315fbd", "#0f8b83", "#c46a38", "#8064b5", "#b34f67", "#6b7d36"],
  dark: ["#8eb2ff", "#65c7bc", "#e7a16f", "#b7a0e8", "#e58fa4", "#b6c982"]
};
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
}[c]));
const finite = (value) => value !== null && value !== "" && Number.isFinite(Number(value));
const fmt = (value) => new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function validateRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error("rows must be a non-empty array of objects.");
  if (rows.length > 10000) throw new Error("A chart request is limited to 10,000 rows.");
  if (!rows.every((row) => row && typeof row === "object" && !Array.isArray(row))) {
    throw new Error("Every row must be a JSON object.");
  }
  if (rows.some((row) => Object.values(row).some((value) => value !== null && !["string", "number", "boolean"].includes(typeof value)))) {
    throw new Error("Cell values must be strings, numbers, booleans, or null.");
  }
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (!columns.length || columns.length > 40) throw new Error("Datasets must contain between 1 and 40 columns.");
  return columns;
}

export function parseCsv(input) {
  if (typeof input !== "string" || input.length > 2_000_000) throw new Error("CSV input must be text under 2 MB.");
  const records = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"' && quoted && input[i + 1] === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v.trim() !== "")) records.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  if (cell.length || row.length) { row.push(cell); records.push(row); }
  if (records.length < 2) throw new Error("CSV needs a header and at least one data row.");
  const headers = records.shift().map((name, i) => name.trim() || `Column ${i + 1}`);
  if (new Set(headers).size !== headers.length) throw new Error("CSV column names must be unique.");
  const rows = records.map((record) => Object.fromEntries(headers.map((name, i) => [name, (record[i] ?? "").trim()])));
  return rows.filter((record) => Object.values(record).some((value) => value !== ""));
}

export function analyzeRows(rows) {
  const columns = validateRows(rows);
  const fields = columns.map((name) => {
    const values = rows.map((row) => row[name]).filter(finite).map(Number);
    if (!values.length) return { name, type: "text", nonEmpty: rows.filter((row) => row[name] != null && row[name] !== "").length };
    const sum = values.reduce((a, b) => a + b, 0);
    return {
      name, type: "number", count: values.length, missing: rows.length - values.length,
      min: Math.min(...values), max: Math.max(...values),
      mean: Number((sum / values.length).toFixed(4)),
      sum: Number(sum.toFixed(4))
    };
  });
  return { rowCount: rows.length, columnCount: columns.length, fields };
}

function svgText(x, y, text, attrs = {}) {
  const attributes = Object.entries(attrs).map(([key, value]) => ` ${key}="${esc(value)}"`).join("");
  return `<text x="${x}" y="${y}"${attributes}>${esc(text)}</text>`;
}
function svgNode(tag, attrs = "", inner = "") { return `<${tag}${attrs ? " " + attrs : ""}>${inner}</${tag}>`; }

export function renderChartSvg({
  rows, chartType = "bar", xField, yField, yFields, title = "Graphix chart",
  width = 960, height = 560, theme = "light", sort = "none", showValues = false
}) {
  const columns = validateRows(rows);
  if (!columns.includes(xField)) throw new Error(`Unknown xField: ${xField}`);
  const series = Array.isArray(yFields) && yFields.length ? yFields : [yField];
  if (series.some((field) => !columns.includes(field))) throw new Error("Every yField must match a dataset column.");
  if (series.some((field) => !rows.some((row) => finite(row[field])))) throw new Error("Each value field must contain numeric data.");
  if (!["bar", "line", "area", "scatter", "pie", "donut"].includes(chartType)) throw new Error("Unsupported chartType.");
  width = clamp(Number(width) || 960, 480, 1600);
  height = clamp(Number(height) || 560, 320, 1200);
  const dark = theme === "dark";
  const palette = PALETTES[dark ? "dark" : "light"];
  const bg = dark ? "#15191f" : "#ffffff";
  const ink = dark ? "#edf0f4" : "#202833";
  const muted = dark ? "#a0a8b3" : "#657080";
  const grid = dark ? "#343b45" : "#e7ebf0";
  const plot = { left: 82, right: width - 34, top: 116, bottom: height - 82 };
  const plotW = plot.right - plot.left, plotH = plot.bottom - plot.top;
  let data = rows.map((row, index) => ({ row, label: String(row[xField] ?? `Row ${index + 1}`), index }));
  if (sort === "asc" || sort === "desc") data.sort((a, b) => (Number(a.row[series[0]]) - Number(b.row[series[0]])) * (sort === "asc" ? 1 : -1));
  if (data.length > 300) data = data.slice(0, 300);
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">`);
  parts.push(`<rect width="${width}" height="${height}" fill="${bg}"/>`);
  parts.push(svgText(34, 48, title.slice(0, 120), { fill: ink, "font-family": "Inter,Arial,sans-serif", "font-size": 24, "font-weight": 600 }));
  parts.push(svgText(34, 75, `${chartType} chart · ${data.length} records`, { fill: muted, "font-family": "Inter,Arial,sans-serif", "font-size": 12 }));
  const font = 'font-family="Inter,Arial,sans-serif"';
  if (chartType === "pie" || chartType === "donut") {
    if (series.length !== 1) throw new Error("Pie and donut charts support one value field.");
    let items = data.map((d) => ({ label: d.label, value: Math.max(0, Number(d.row[series[0]]) || 0) }));
    if (items.length > 10) {
      const rest = items.slice(9).reduce((sum, item) => sum + item.value, 0);
      items = [...items.slice(0, 9), { label: "Other", value: rest }];
    }
    const total = items.reduce((sum, item) => sum + item.value, 0);
    if (total <= 0) throw new Error("Pie and donut charts need a positive total.");
    const cx = width * 0.37, cy = plot.top + plotH / 2, radius = Math.min(plotH * 0.43, width * 0.2);
    let angle = -Math.PI / 2;
    items.forEach((item, index) => {
      const next = angle + item.value / total * Math.PI * 2;
      const x1 = cx + radius * Math.cos(angle), y1 = cy + radius * Math.sin(angle);
      const x2 = cx + radius * Math.cos(next), y2 = cy + radius * Math.sin(next);
      const large = next - angle > Math.PI ? 1 : 0;
      const inner = chartType === "donut" ? radius * 0.58 : 0;
      if (item.value === total) {
        parts.push(`<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${palette[index % palette.length]}"/>`);
        if (inner) parts.push(`<circle cx="${cx}" cy="${cy}" r="${inner}" fill="${bg}"/>`);
      } else {
        const path = inner
          ? `M ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} L ${cx + inner * Math.cos(next)} ${cy + inner * Math.sin(next)} A ${inner} ${inner} 0 ${large} 0 ${cx + inner * Math.cos(angle)} ${cy + inner * Math.sin(angle)} Z`
          : `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} Z`;
        parts.push(svgNode("path", `d="${path}" fill="${palette[index % palette.length]}" stroke="${bg}" stroke-width="2"`));
      }
      const ly = plot.top + 18 + index * 27;
      parts.push(`<rect x="${width * 0.68}" y="${ly - 10}" width="9" height="9" rx="2" fill="${palette[index % palette.length]}"/>`);
      parts.push(svgText(width * 0.68 + 18, ly, `${item.label.slice(0, 22)} · ${(item.value / total * 100).toFixed(1)}%`, { fill: ink, "font-size": 12, ...{ "font-family": "Inter,Arial,sans-serif" } }));
      angle = next;
    });
    if (chartType === "donut") {
      parts.push(svgText(cx, cy + 5, fmt(total), { fill: ink, "font-size": 20, "font-weight": 600, "text-anchor": "middle", "font-family": "Inter,Arial,sans-serif" }));
    }
  } else if (chartType === "scatter") {
    if (series.length !== 1) throw new Error("Scatter charts support one Y field.");
    const points = data.filter((d) => finite(d.row[xField]) && finite(d.row[series[0]]));
    if (!points.length) throw new Error("Scatter charts require numeric X and Y fields.");
    const xs = points.map((d) => Number(d.row[xField])), ys = points.map((d) => Number(d.row[series[0]]));
    const xmin = Math.min(...xs), xmax = Math.max(...xs), ymin = Math.min(0, ...ys), ymax = Math.max(1, ...ys);
    for (let tick = 0; tick <= 4; tick++) {
      const yy = plot.bottom - tick / 4 * plotH, value = ymin + tick / 4 * (ymax - ymin || 1);
      parts.push(`<line x1="${plot.left}" y1="${yy}" x2="${plot.right}" y2="${yy}" stroke="${grid}"/>`);
      parts.push(svgText(plot.left - 12, yy + 4, fmt(value), { fill: muted, "font-size": 11, "text-anchor": "end", "font-family": "Inter,Arial,sans-serif" }));
    }
    points.forEach((d, i) => {
      const cx = plot.left + (Number(d.row[xField]) - xmin) / (xmax - xmin || 1) * plotW;
      const cy = plot.bottom - (Number(d.row[series[0]]) - ymin) / (ymax - ymin || 1) * plotH;
      parts.push(`<circle cx="${cx}" cy="${cy}" r="5" fill="${palette[i % palette.length]}" opacity=".88"><title>${esc(d.label)}: ${esc(d.row[series[0]])}</title></circle>`);
    });
  } else {
    const values = data.flatMap((d) => series.map((field) => finite(d.row[field]) ? Number(d.row[field]) : null).filter((v) => v !== null));
    if (!values.length) throw new Error("No numeric values available for the selected fields.");
    const min = Math.min(0, ...values), max = Math.max(1, ...values), range = max - min || 1;
    const y = (value) => plot.bottom - (value - min) / range * plotH;
    for (let tick = 0; tick <= 4; tick++) {
      const yy = plot.bottom - tick / 4 * plotH;
      parts.push(`<line x1="${plot.left}" y1="${yy}" x2="${plot.right}" y2="${yy}" stroke="${grid}"/>`);
      parts.push(svgText(plot.left - 12, yy + 4, fmt(min + tick / 4 * range), { fill: muted, "font-size": 11, "text-anchor": "end", "font-family": "Inter,Arial,sans-serif" }));
    }
    const slot = plotW / Math.max(data.length, 1), groupW = slot * 0.72, barW = groupW / series.length;
    series.forEach((field, si) => {
      const points = data.map((d, i) => ({ d, i, value: finite(d.row[field]) ? Number(d.row[field]) : null })).filter((p) => p.value !== null);
      const coords = points.map((p) => ({ x: plot.left + (p.i + 0.5) * slot, y: y(p.value), value: p.value, label: p.d.label }));
      if (chartType === "bar") {
        points.forEach((p) => {
          const x = plot.left + p.i * slot + (slot - groupW) / 2 + si * barW;
          const zeroY = y(0), valueY = y(p.value);
          const top = Math.min(zeroY, valueY), h = Math.abs(zeroY - valueY);
          parts.push(`<rect x="${x + 1}" y="${top}" width="${Math.max(1, barW - 3)}" height="${Math.max(1, h)}" rx="3" fill="${palette[si % palette.length]}"><title>${esc(p.d.label)} · ${esc(field)}: ${p.value}</title></rect>`);
          if (showValues && data.length < 35) parts.push(svgText(x + barW / 2, top - 8, fmt(p.value), { fill: muted, "font-size": 10, "text-anchor": "middle", "font-family": "Inter,Arial,sans-serif" }));
        });
      } else {
        if (chartType === "area" && coords.length) {
          const baseline = y(0);
          const area = `M ${coords[0].x} ${baseline} ` + coords.map((p) => `L ${p.x} ${p.y}`).join(" ") + ` L ${coords.at(-1).x} ${baseline} Z`;
          parts.push(svgNode("path", `d="${area}" fill="${palette[si % palette.length]}" opacity=".13"`));
        }
        parts.push(svgNode("polyline", `points="${coords.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${palette[si % palette.length]}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`));
        coords.forEach((p) => parts.push(`<circle cx="${p.x}" cy="${p.y}" r="4" fill="${palette[si % palette.length]}"><title>${esc(p.label)} · ${esc(field)}: ${p.value}</title></circle>`));
      }
    });
    const stride = Math.max(1, Math.ceil(data.length / 10));
    data.forEach((d, i) => {
      if (i % stride === 0 || i === data.length - 1) {
        const label = d.label.length > 14 ? d.label.slice(0, 13) + "…" : d.label;
        parts.push(svgText(plot.left + (i + 0.5) * slot, plot.bottom + 27, label, { fill: muted, "font-size": 10, "text-anchor": "middle", "font-family": "Inter,Arial,sans-serif" }));
      }
    });
    series.forEach((field, i) => {
      const lx = plot.left + i * 150;
      parts.push(`<rect x="${lx}" y="${height - 28}" width="9" height="9" rx="2" fill="${palette[i % palette.length]}"/>`);
      parts.push(svgText(lx + 16, height - 20, field.slice(0, 24), { fill: muted, "font-size": 11, "font-family": "Inter,Arial,sans-serif" }));
    });
  }
  parts.push("</svg>");
  return parts.join("");
}

export function csvToString(rows) {
  const columns = validateRows(rows);
  const quote = (value) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  return [columns.map(quote).join(","), ...rows.map((row) => columns.map((key) => quote(row[key])).join(","))].join("\r\n");
}