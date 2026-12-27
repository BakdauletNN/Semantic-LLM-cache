// Простые SVG-графики без внешних библиотек.
// Всё строится через createElementNS, поэтому данные пользователя никогда не попадают в HTML как разметка.

const SVG = "http://www.w3.org/2000/svg";
const COLORS = { spent: "#6366f1", saved: "#10b981", llm: "#6366f1", cache: "#10b981", partial: "#f59e0b", unknown: "#9ca3af" };
const number = new Intl.NumberFormat("en-US");

function el(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  for (const child of children) node.append(child);
  return node;
}

function text(x, y, content, attrs = {}) {
  const node = el("text", { x, y, "font-size": 11, fill: "#667085", ...attrs });
  node.textContent = content;
  return node;
}

function niceMax(value) {
  if (value <= 0) return 1;
  const power = Math.pow(10, Math.floor(Math.log10(value)));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * power >= value) return step * power;
  return 10 * power;
}

function legend(items) {
  const box = document.createElement("div");
  box.className = "legend";
  for (const { color, label } of items) {
    const item = document.createElement("span");
    const swatch = document.createElement("i");
    swatch.style.background = color;
    item.append(swatch, label);
    box.append(item);
  }
  return box;
}

function emptyMessage(message) {
  const p = document.createElement("p");
  p.className = "chart-empty";
  p.textContent = message;
  return p;
}

function attachTooltip(node, tooltip, label) {
  const move = (event) => {
    tooltip.style.left = Math.min(event.clientX + 14, window.innerWidth - 220) + "px";
    tooltip.style.top = event.clientY + 14 + "px";
  };
  node.addEventListener("mouseenter", (event) => { tooltip.textContent = label; tooltip.hidden = false; move(event); });
  node.addEventListener("mousemove", move);
  node.addEventListener("mouseleave", () => { tooltip.hidden = true; });
}

function axes(svg, { left, top, width, height, max }) {
  for (let i = 0; i <= 4; i++) {
    const y = top + height - (height * i) / 4;
    svg.append(el("line", { x1: left, x2: left + width, y1: y, y2: y, stroke: "#eef0f4" }));
    svg.append(text(left - 8, y + 4, number.format(Math.round((max * i) / 4)), { "text-anchor": "end" }));
  }
}

/** Столбцы: на каждый запрос два слоя — потрачено и сэкономлено. */
export function renderBars(container, rows, tooltip) {
  container.replaceChildren();
  const data = rows.slice(-60);
  const peak = Math.max(0, ...data.map((r) => r.tokensUsed + r.tokensSaved));
  if (data.length === 0 || peak === 0) {
    container.append(emptyMessage("No token data yet. Counts stay at 0 until the AI service reports real usage."));
    return;
  }

  const W = 720, H = 260, left = 56, top = 12, right = 12, bottom = 28;
  const width = W - left - right, height = H - top - bottom;
  const max = niceMax(peak);
  const slot = width / data.length;
  const barWidth = Math.max(3, Math.min(26, slot * 0.7));
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Tokens spent and saved per request" });
  axes(svg, { left, top, width, height, max });

  const labelEvery = Math.ceil(data.length / 12);
  data.forEach((row, i) => {
    const x = left + slot * i + (slot - barWidth) / 2;
    const used = (row.tokensUsed / max) * height;
    const saved = (row.tokensSaved / max) * height;
    const group = el("g", { style: "cursor:default" });
    group.append(el("rect", { x: left + slot * i, y: top, width: slot, height, fill: "transparent" }));
    if (used > 0) group.append(el("rect", { x, y: top + height - used, width: barWidth, height: used, fill: COLORS.spent, rx: 2 }));
    if (saved > 0) group.append(el("rect", { x, y: top + height - used - saved, width: barWidth, height: saved, fill: COLORS.saved, rx: 2 }));
    attachTooltip(group, tooltip,
      `#${rows.length - data.length + i + 1}  ${row.chatTitle}\nsource: ${row.source ?? "unknown"}\nspent: ${number.format(row.tokensUsed)}   saved: ${number.format(row.tokensSaved)}`);
    svg.append(group);
    if (i % labelEvery === 0) svg.append(text(x + barWidth / 2, H - 8, String(rows.length - data.length + i + 1), { "text-anchor": "middle" }));
  });

  container.append(svg, legend([
    { color: COLORS.spent, label: "Tokens spent (LLM)" },
    { color: COLORS.saved, label: "Tokens saved (cache)" },
  ]));
}

/** Две линии нарастающим итогом: сколько потратили и сколько сэкономили. */
export function renderLines(container, rows) {
  container.replaceChildren();
  let spent = 0, saved = 0;
  const points = rows.map((r) => ({ spent: (spent += r.tokensUsed), saved: (saved += r.tokensSaved) }));
  if (points.length === 0 || spent + saved === 0) {
    container.append(emptyMessage("Nothing to plot yet."));
    return;
  }

  const W = 360, H = 240, left = 56, top = 12, right = 14, bottom = 28;
  const width = W - left - right, height = H - top - bottom;
  const max = niceMax(Math.max(spent, saved));
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Cumulative tokens spent and saved" });
  axes(svg, { left, top, width, height, max });

  const x = (i) => left + (points.length === 1 ? width / 2 : (width * i) / (points.length - 1));
  const y = (v) => top + height - (v / max) * height;
  for (const [key, color] of [["spent", COLORS.spent], ["saved", COLORS.saved]]) {
    const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(" ");
    svg.append(el("path", { d: path, fill: "none", stroke: color, "stroke-width": 2.5, "stroke-linejoin": "round" }));
    const last = points[points.length - 1];
    svg.append(el("circle", { cx: x(points.length - 1), cy: y(last[key]), r: 3.5, fill: color }));
  }
  svg.append(text(left, H - 8, "1"), text(W - right, H - 8, String(points.length), { "text-anchor": "end" }));

  container.append(svg, legend([
    { color: COLORS.spent, label: `Spent: ${number.format(spent)}` },
    { color: COLORS.saved, label: `Saved: ${number.format(saved)}` },
  ]));
}

/** Кольцо: сколько ответов пришло из LLM, из кэша и «частично». */
export function renderDonut(container, bySource) {
  container.replaceChildren();
  const entries = Object.entries(bySource).filter(([, count]) => count > 0);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (total === 0) {
    container.append(emptyMessage("Nothing to plot yet."));
    return;
  }

  const R = 70, C = 2 * Math.PI * R;
  const svg = el("svg", { viewBox: "0 0 360 200", role: "img", "aria-label": "Answers by source" });
  const g = el("g", { transform: "translate(110 100) rotate(-90)" });
  g.append(el("circle", { r: R, fill: "none", stroke: "#eef0f4", "stroke-width": 26 }));
  let offset = 0;
  for (const [source, count] of entries) {
    const length = (count / total) * C;
    g.append(el("circle", {
      r: R, fill: "none", stroke: COLORS[source] || COLORS.unknown, "stroke-width": 26,
      "stroke-dasharray": `${length} ${C - length}`, "stroke-dashoffset": -offset,
    }));
    offset += length;
  }
  svg.append(g,
    text(110, 104, String(total), { "text-anchor": "middle", "font-size": 24, "font-weight": 700, fill: "#1b1f2a" }),
    text(110, 122, "answers", { "text-anchor": "middle" }));

  entries.forEach(([source, count], i) => {
    const y = 70 + i * 26;
    svg.append(el("rect", { x: 220, y: y - 10, width: 12, height: 12, rx: 3, fill: COLORS[source] || COLORS.unknown }));
    svg.append(text(240, y, `${source}: ${count} (${Math.round((count / total) * 100)}%)`, { "font-size": 13, fill: "#1b1f2a" }));
  });
  container.append(svg);
}
