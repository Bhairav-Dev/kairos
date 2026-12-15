"use strict";

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

if (!window.__TAURI__) {
  document.body.prepend(el("div", "card tool-error", "This page only works inside the Kairos app window."));
  throw new Error("not running inside Tauri");
}
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

// ---- settings kept between sessions -------------------------------------
const saved = JSON.parse(localStorage.getItem("kairos.settings") || "{}");
$("endpoint").value = saved.endpoint || "http://127.0.0.1:8099";
$("workspace").value = saved.workspace || "";
$("maxSteps").value = saved.maxSteps || 25;
$("maxTokens").value = saved.maxTokens || 4096;
$("task").value = saved.task || "";
function saveSettings() {
  localStorage.setItem("kairos.settings", JSON.stringify({
    endpoint: $("endpoint").value.trim(), workspace: $("workspace").value.trim(),
    maxSteps: Number($("maxSteps").value), maxTokens: Number($("maxTokens").value), task: $("task").value,
  }));
}

// ---- engine status -------------------------------------------------------
async function checkEngine() {
  try {
    const h = await invoke("engine_health", { endpoint: $("endpoint").value.trim() });
    $("engineDot").className = "dot ok";
    const ctx = h.max_context ? `${Math.round(h.max_context / 1024)}K context` : "";
    $("engineText").textContent = [h.model || "engine", ctx].filter(Boolean).join(" · ");
  } catch (e) {
    $("engineDot").className = "dot off";
    $("engineText").textContent = "Engine offline";
  }
}
checkEngine();
setInterval(checkEngine, 5000);

// ---- run controls --------------------------------------------------------
let running = false;
let freshFiles = new Set();
function setStatus(text, cls) {
  $("status").textContent = text;
  $("status").className = "status " + (cls || "");
}
function setRunning(on) {
  running = on;
  $("run").disabled = on;
  $("stop").disabled = !on;
  if (on) setStatus("Running…", "running");
}

$("run").addEventListener("click", async () => {
  saveSettings();
  freshFiles = new Set();
  $("timeline").replaceChildren();
  try {
    const log = await invoke("start_run", {
      task: $("task").value,
      workspace: $("workspace").value.trim(),
      endpoint: $("endpoint").value.trim(),
      maxSteps: Number($("maxSteps").value) || 25,
      maxTokens: Number($("maxTokens").value) || 4096,
    });
    $("runinfo").textContent = "Log: " + log;
    setRunning(true);
    refreshFiles();
  } catch (e) {
    addCard("tool-error", "Could not start", String(e));
    setStatus("Idle");
  }
});
$("stop").addEventListener("click", async () => {
  await invoke("stop_run");
  setStatus("Stopping after this turn…", "running");
});
$("refresh").addEventListener("click", () => refreshFiles());
$("workspace").addEventListener("change", () => { saveSettings(); refreshFiles(); });
$("task").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !running) $("run").click();
});

// ---- timeline ------------------------------------------------------------
function addCard(kind, title, body, meta) {
  const c = el("div", "card " + kind);
  const t = el("div", "title");
  t.append(el("span", "", title));
  if (meta) t.append(el("span", "meta", meta));
  c.append(t);
  if (body) c.append(el("div", "body", body));
  const tl = $("timeline");
  tl.append(c);
  tl.scrollTop = tl.scrollHeight;
  return c;
}

function prettyArgs(s) {
  try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; }
}

const STATUS_TEXT = {
  done: "Done", stalled: "Stopped: stalled", max_steps: "Stopped: step limit",
  cut_off: "Reply cut off", engine_error: "Engine error", stopped: "Stopped by you",
};

function render(ev) {
  switch (ev.event) {
    case "start":
      addCard("task", "Task", ev.task, `workspace: ${ev.workspace}`);
      break;
    case "model": {
      const tokens = ev.usage && ev.usage.completion_tokens != null ? `${ev.usage.completion_tokens} tokens` : "";
      const c = addCard("model", `Step ${ev.step} · model`, null, [tokens, ev.finish_reason].filter(Boolean).join(" · "));
      if (ev.reasoning) {
        const d = el("details");
        d.append(el("summary", "", `Thinking (${ev.reasoning.length.toLocaleString()} characters)`));
        d.append(el("pre", "", ev.reasoning));
        c.append(d);
      }
      const isFinal = !(ev.tool_calls || []).length && !(ev.rejected || []).length && !ev.unread;
      if (ev.content && isFinal) c.append(el("div", "meta", "Final answer below."));
      else if (ev.content) c.append(el("div", "body", ev.content));
      for (const call of ev.tool_calls || []) {
        const box = el("div", "call");
        box.append(el("b", "", call.function?.name || "?"));
        box.append(el("pre", "", prettyArgs(call.function?.arguments || "")));
        c.append(box);
      }
      for (const r of ev.rejected || []) {
        c.append(el("div", "body", `⚠ Undeclared tool "${r.name}"` + (r.closest_declared ? ` (closest: ${r.closest_declared})` : "")));
      }
      if (ev.unread) c.append(el("div", "body", "⚠ Tool-call text that could not be read"));
      break;
    }
    case "tool": {
      const c = addCard("tool", `✓ ${ev.name}`, null, `step ${ev.step}`);
      const d = el("details");
      d.append(el("summary", "", firstLine(ev.result)));
      d.append(el("pre", "", ev.result));
      c.append(d);
      if (ev.name === "write_file") {
        try { freshFiles.add(JSON.parse(ev.arguments).path.replace(/\\/g, "/").replace(/^\.\//, "")); } catch {}
        refreshFiles();
      }
      break;
    }
    case "tool_error":
      addCard("tool-error", `✗ ${ev.name} failed`, ev.error, `step ${ev.step}`);
      break;
    case "correction":
      addCard("correction", "Kairos corrected the model", ev.note, `step ${ev.step}`);
      break;
    case "stall":
      addCard("stall", "Stopped a loop", `The same call was made ${ev.repeats} times in a row:\n${ev.call}`, `step ${ev.step}`);
      break;
    case "finish": {
      const ok = ev.status === "done";
      const c = addCard("finish " + (ok ? "done" : "bad"), STATUS_TEXT[ev.status] || ev.status, ev.answer,
        `${ev.steps} steps · ${ev.tool_errors} tool errors`);
      c.querySelector(".title span").prepend(el("span", "badge " + (ok ? "green" : "red"), ok ? "✓" : "!"), " ");
      setStatus(STATUS_TEXT[ev.status] || ev.status, ok ? "done" : "bad");
      break;
    }
  }
}

function firstLine(s) {
  const line = (s || "").split("\n")[0];
  return line.length > 90 ? line.slice(0, 90) + "…" : line || "(empty)";
}

listen("kairos-event", (e) => render(e.payload));
listen("kairos-idle", () => { setRunning(false); refreshFiles(); });

// ---- files and preview ---------------------------------------------------
let selected = null;
function fmtSize(n) {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}

async function refreshFiles() {
  const ws = $("workspace").value.trim();
  const box = $("files");
  if (!ws) { box.replaceChildren(el("div", "empty", "No workspace yet.")); return; }
  try {
    const items = await invoke("list_workspace", { workspace: ws });
    box.replaceChildren();
    if (!items.length) box.append(el("div", "empty", "The folder is empty."));
    for (const f of items) {
      const row = el("div", "file" + (f.is_dir ? " dir" : "") + (freshFiles.has(f.path) ? " fresh" : "") + (selected === f.path ? " sel" : ""));
      const name = el("span", "name", (f.is_dir ? "▸ " : "") + f.path.split("/").pop());
      name.style.paddingLeft = f.depth * 14 + "px";
      row.append(name);
      if (!f.is_dir) row.append(el("span", "size", fmtSize(f.size)));
      if (!f.is_dir) row.addEventListener("click", () => openFile(f.path));
      box.append(row);
    }
  } catch (e) {
    box.replaceChildren(el("div", "empty", String(e)));
  }
}

async function openFile(path) {
  selected = path;
  refreshFiles();
  const head = $("previewHead");
  const pane = $("preview");
  try {
    const p = await invoke("read_workspace_file", { workspace: $("workspace").value.trim(), path });
    head.replaceChildren(el("span", "", path), el("span", "", fmtSize(p.size) + (p.truncated ? " · showing the start" : "")));
    pane.replaceChildren();
    if (p.kind === "image") {
      const img = el("img"); img.src = p.data_url; img.alt = path; pane.append(img);
    } else if (p.kind === "html") {
      // Sandboxed: scripts run, but the page gets no access to Kairos or its files.
      const frame = el("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.srcdoc = p.text;
      const src = el("details");
      src.append(el("summary", "", "Source"), el("pre", "", p.text));
      pane.append(frame, src);
    } else if (p.kind === "binary") {
      pane.append(el("div", "empty", "Binary file: no preview."));
    } else {
      pane.append(el("pre", "", p.text));
    }
  } catch (e) {
    head.replaceChildren(el("span", "", path));
    pane.replaceChildren(el("div", "empty", String(e)));
  }
}

refreshFiles();
