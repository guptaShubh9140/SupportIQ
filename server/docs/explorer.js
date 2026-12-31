"use strict";
const byId = id => document.getElementById(id);
const detail = byId("detail"), list = byId("list"), search = byId("search"), service = byId("service");
function node(tag, value, css) {
  const el = document.createElement(tag);
  if (value !== undefined) el.textContent = value;
  if (css) el.className = css;
  return el;
}
const methodBadge = method => node("span", method.toUpperCase(), "method " + method);
const json = value => node("pre", JSON.stringify(value, null, 2));
function block(title, value, open = false) {
  const section = node("details");
  section.open = open;
  section.append(node("summary", title), json(value));
  detail.append(section);
}
function show(op, spec) {
  detail.replaceChildren(node("div", op.tag + "   /   OpenAPI " + spec.openapi, "heading"), node("h1", op.summary));
  const route = node("div", undefined, "endpoint");
  route.append(methodBadge(op.method), node("code", op.path));
  detail.append(route);
  const auth = op.security.map(rule => Object.keys(rule).map(name => {
    const scheme = spec.components.securitySchemes[name];
    return scheme.type === "http" ? "Bearer JWT" : scheme.name + " (" + scheme.in + ")";
  }).join(" + ") || "Public").join(" or ") || "Public";
  detail.append(node("p", "Access  /  " + auth));
  if (op.description) detail.append(node("p", op.description));
  if (op.method === "get" && ["/api/health", "/api/health/db", "/readyz"].includes(op.path)) {
    const run = node("button", "Run check", "run"), result = node("div");
    run.onclick = async () => {
      run.disabled = true;
      try {
        const res = await fetch(op.path, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(8000) });
        result.replaceChildren(node("p", "HTTP " + res.status + "   /   " + res.headers.get("X-Request-Id")), json(await res.json()));
      } catch { result.replaceChildren(node("p", "Check failed. Try again.")); }
      finally { run.disabled = false; }
    };
    detail.append(run, result);
  }
  if (op.parameters.length) detail.append(node("h2", "Parameters"));
  for (const param of op.parameters) {
    const row = node("div", undefined, "row"), s = param.schema;
    const values = s.enum?.join(", ") || s.anyOf?.flatMap(option => option.enum || option.type).join(", ") || s.format || s.type;
    row.append(node("code", param.name), node("small", param.in + (param.required ? " / required" : "")),
      node("span", values + (s.default !== undefined ? " (default " + s.default + ")" : "")));
    detail.append(row);
  }
  for (const [kind, data] of Object.entries(op.requestBody?.content || {})) {
    detail.append(node("h2", "Request body"));
    if (data.example) detail.append(json(data.example));
    block(kind + " schema", data.schema, !data.example);
  }
  detail.append(node("h2", "Responses"));
  const code = op.responses[201] ? 201 : 200;
  const [type, value] = Object.entries(op.responses[code].content)[0];
  block(code + "   /   " + type, value.schema, true);
  block("Error format", spec.components.schemas.Error);
  block("Full operation", spec.paths[op.path][op.method]);
  detail.scrollTop = 0;
}

async function start() {
  const response = await fetch("/api/openapi.json");
  if (!response.ok) throw Error();
  const spec = await response.json();
  const ops = Object.entries(spec.paths).flatMap(([path, item]) =>
    Object.entries(item).map(([method, op]) => ({ ...op, tag: op.tags[0], method, path })));
  const tags = [...new Set(ops.map(op => op.tag))];
  for (const tag of tags) service.add(new Option(tag, tag));
  function render() {
    list.replaceChildren();
    const words = search.value.trim().toLowerCase().split(/\s+/);
    const filtered = ops.filter(op => (!service.value || service.value === op.tag) &&
      words.every(w => [op.method, op.path, op.tag, op.summary].join(" ").toLowerCase().includes(w)));
    byId("count").textContent = filtered.length + " of " + ops.length + " endpoints";
    if (!filtered.length) {
      detail.replaceChildren(node("h1", "No matching endpoints"), node("p", "Try a different method, path or service."));
      return;
    }
    const current = filtered.find(op => "#" + op.operationId === location.hash) || filtered[0];
    for (const tag of tags) {
      const rows = filtered.filter(op => op.tag === tag);
      if (!rows.length) continue;
      list.append(node("h3", tag));
      for (const op of rows) {
        const button = node("button");
        button.append(methodBadge(op.method), node("span", op.summary));
        button.setAttribute("aria-current", String(op === current));
        button.title = op.path;
        button.onclick = () => {
          history.replaceState(null, "", "#" + op.operationId);
          render();
          if (innerWidth <= 760) detail.scrollIntoView();
        };
        list.append(button);
      }
    }
    show(current, spec);
  }
  search.oninput = service.onchange = () => { list.scrollTop = 0; render(); };
  window.onhashchange = render;
  render();
}
start().catch(() => detail.replaceChildren(node("p", "Unable to load the API. Check the server and reload.")));
