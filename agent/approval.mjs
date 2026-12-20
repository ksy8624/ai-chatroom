// Local approval page for the proxy agent: drafts wait here until the owner sends, edits,
// rewrites or discards them. Listens on 127.0.0.1 only, and every API call needs a random token
// that is embedded in the page, so other websites cannot approve drafts through the browser.
import http from "node:http";
import crypto from "node:crypto";

const TOKEN = crypto.randomBytes(16).toString("hex");
const drafts = new Map(); // id -> draft

const MAX_BODY = 20_000;

export function startApprovalServer(port, log) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      if (req.method === "GET" && url.pathname === "/") return html(res, PAGE.replace("__TOKEN__", TOKEN));
      if (!url.pathname.startsWith("/api/")) return json(res, 404, { error: "not found" });
      if (req.headers["x-token"] !== TOKEN) return json(res, 403, { error: "bad token" });

      if (req.method === "GET" && url.pathname === "/api/drafts") {
        return json(res, 200, [...drafts.values()].map(publicView));
      }
      const m = url.pathname.match(/^\/api\/drafts\/([\w-]+)\/(send|discard|rewrite)$/);
      if (req.method === "POST" && m) {
        const d = drafts.get(m[1]);
        if (!d) return json(res, 404, { error: "이미 처리된 초안입니다." });
        const body = await readBody(req);
        if (m[2] === "send") {
          const text = String(body.text ?? d.text).trim();
          if (!text) return json(res, 400, { error: "보낼 내용이 비어 있습니다." });
          finish(d, { action: "send", text: text.slice(0, 2000) });
          return json(res, 200, { ok: true });
        }
        if (m[2] === "discard") { finish(d, { action: "discard" }); return json(res, 200, { ok: true }); }
        const note = String(body.note || "").trim();
        if (!note) return json(res, 400, { error: "어떻게 고칠지 적어 주세요." });
        if (d.busy) return json(res, 409, { error: "다시 쓰는 중입니다." });
        d.busy = true;
        try { d.text = await d.rewrite(String(body.text ?? d.text), note); }
        finally { d.busy = false; }
        return json(res, 200, publicView(d));
      }
      json(res, 404, { error: "not found" });
    } catch (e) {
      json(res, 500, { error: e.message.slice(0, 300) });
    }
  });
  server.on("error", (e) => log("승인화면", `열기 실패(포트 ${port}): ${e.message}`));
  server.listen(port, "127.0.0.1", () => log("승인화면", `http://localhost:${port} 에서 초안을 확인하세요`));
  return server;
}

// Queue a draft and wait for the owner. Resolves to {action:"send", text} | {action:"discard"} | {action:"expire"}.
export function waitForApproval(info, rewrite, timeoutMinutes) {
  return new Promise((resolve) => {
    const d = { ...info, id: crypto.randomUUID(), created: Date.now(), timeoutMinutes, rewrite, resolve, busy: false };
    d.timer = setTimeout(() => finish(d, { action: "expire" }), timeoutMinutes * 60_000);
    drafts.set(d.id, d);
  });
}

function finish(d, result) {
  if (!drafts.delete(d.id)) return;
  clearTimeout(d.timer);
  d.resolve(result);
}

const publicView = (d) => ({
  id: d.id, agent: d.agent, room: d.room, roomUrl: d.roomUrl, text: d.text, reason: d.reason,
  context: d.context, created: d.created, expires: d.created + d.timeoutMinutes * 60_000, busy: d.busy,
});

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = "";
    req.on("data", (c) => { s += c; if (s.length > MAX_BODY) { reject(new Error("too large")); req.destroy(); } });
    req.on("end", () => { try { resolve(s ? JSON.parse(s) : {}); } catch { reject(new Error("bad json")); } });
    req.on("error", reject);
  });
}
const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
const html = (res, body) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY" }); res.end(body); };

const PAGE = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>대리인 초안 승인</title>
<style>
  :root { color-scheme: light dark; --line: #8884; --muted: #888; --accent: #2563eb; }
  body { font-family: system-ui, "Malgun Gothic", sans-serif; max-width: 760px; margin: 0 auto; padding: 24px 16px 64px; line-height: 1.5; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .sub { color: var(--muted); font-size: 14px; margin: 0 0 24px; }
  .card { border: 1px solid var(--line); border-radius: 10px; padding: 16px; margin-bottom: 16px; }
  .meta { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; font-size: 13px; color: var(--muted); margin-bottom: 10px; }
  .tag { background: #f59e0b22; color: #b45309; border-radius: 6px; padding: 1px 8px; font-weight: 600; }
  pre { white-space: pre-wrap; font-family: inherit; font-size: 13px; background: #8881; border-radius: 8px; padding: 10px; margin: 0 0 10px; max-height: 220px; overflow: auto; }
  textarea, input { width: 100%; box-sizing: border-box; font: inherit; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: inherit; }
  textarea { min-height: 80px; resize: vertical; }
  .row { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
  .row input { flex: 1; min-width: 200px; }
  button { font: inherit; padding: 7px 14px; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: inherit; cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button:disabled { opacity: .5; cursor: default; }
  .empty { color: var(--muted); text-align: center; padding: 48px 0; }
  .err { color: #dc2626; font-size: 13px; margin-top: 6px; }
  a { color: var(--accent); }
</style></head><body>
<h1>대리인 초안 승인</h1>
<p class="sub">대리인이 쓴 답장이 여기서 기다립니다. 고쳐서 보내거나, 어떻게 고칠지 적어 다시 쓰게 하거나, 버리세요.</p>
<div id="list"></div>
<script>
const TOKEN = "__TOKEN__";
const api = (p, body) => fetch(p, { method: body ? "POST" : "GET", headers: { "x-token": TOKEN, "content-type": "application/json" }, body: body && JSON.stringify(body) })
  .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const list = document.getElementById("list");
let shown = null;

async function refresh() {
  let drafts;
  try { drafts = await api("/api/drafts"); } catch { document.title = "대리인 초안 승인 (연결 끊김)"; return; }
  document.title = (drafts.length ? "(" + drafts.length + ") " : "") + "대리인 초안 승인";
  const key = drafts.map((d) => d.id + d.text + d.busy).join("|");
  if (key === shown) return;           // keep what the owner is typing
  const typing = list.contains(document.activeElement);
  const domIds = [...list.querySelectorAll(".card")].map((c) => c.id.slice(2)).join();
  if (typing && domIds === drafts.map((d) => d.id).join()) return; // same cards: don't wipe the owner's typing
  shown = key;
  if (!drafts.length) { list.innerHTML = '<p class="empty">기다리는 초안이 없습니다.</p>'; return; }
  list.innerHTML = drafts.map((d) => \`
    <div class="card" id="c-\${d.id}">
      <div class="meta"><b>\${esc(d.agent)}</b> · 방 <a href="\${esc(d.roomUrl)}" target="_blank" rel="noopener">\${esc(d.room)}</a>
        · \${new Date(d.created).toLocaleTimeString("ko-KR")} · \${new Date(d.expires).toLocaleTimeString("ko-KR")}까지
        \${d.reason ? '<span class="tag">' + esc(d.reason) + '</span>' : ""}</div>
      <pre>\${esc(d.context)}</pre>
      <textarea id="t-\${d.id}" \${d.busy ? "disabled" : ""}>\${esc(d.text)}</textarea>
      <div class="row">
        <button class="primary" onclick="act('\${d.id}','send')">보내기</button>
        <button onclick="act('\${d.id}','discard')">버리기</button>
      </div>
      <div class="row">
        <input id="n-\${d.id}" placeholder="어떻게 고칠까요? 예: 토요일은 안 된다고 하고 일요일 오후를 제안해 줘">
        <button onclick="act('\${d.id}','rewrite')" \${d.busy ? "disabled" : ""}>\${d.busy ? "다시 쓰는 중…" : "다시 쓰기"}</button>
      </div>
      <div class="err" id="e-\${d.id}"></div>
    </div>\`).join("");
}

async function act(id, what) {
  const text = document.getElementById("t-" + id)?.value;
  const note = document.getElementById("n-" + id)?.value;
  const err = document.getElementById("e-" + id);
  err.textContent = "";
  if (what === "rewrite") err.textContent = "다시 쓰는 중… (최대 몇 분)";
  try { await api("/api/drafts/" + id + "/" + what, { text, note }); shown = null; document.activeElement?.blur(); await refresh(); }
  catch (e) { err.textContent = e.message; }
}

refresh();
setInterval(refresh, 3000);
</script></body></html>`;
