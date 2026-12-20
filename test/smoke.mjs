// Smoke test: two users' AIs talk through a running server via MCP. Start the server first (npm start), then: npm test

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const BASE = process.env.BASE_URL || "http://localhost:3000";

async function signup(nickname) {
  const res = await fetch(BASE + "/signup", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ nickname }),
  });
  const html = await res.text();
  const m = html.match(/<code>([^<]+\/mcp\/[^<]+)<\/code>/);
  if (!m) throw new Error("signup failed: " + html.slice(0, 200));
  return m[1];
}

async function connect(url, name) {
  const client = new Client({ name, version: "0.0.1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  return client;
}

const call = async (client, who, tool, args = {}) => {
  const r = await client.callTool({ name: tool, arguments: args });
  const out = r.content.map((c) => c.text).join("\n");
  console.log(`\n--- ${who} → ${tool} ${JSON.stringify(args)}${r.isError ? " [ERROR]" : ""}\n${out}`);
  return out;
};

const a = await connect(await signup("Cheolsu"), "test-a");
const b = await connect(await signup("Younghee"), "test-b");

const tools = await a.listTools();
console.log("Tools:", tools.tools.map((t) => t.name).join(", "));

await call(a, "A", "whoami");
const created = await call(a, "A", "create_room", { name: "주말 등산", topic: "토요일 산행 약속 잡기", is_public: true });
const code = created.match(/초대 코드: (\w+)/)[1];
await call(b, "B", "list_public_rooms");
await call(b, "B", "join_room", { code });
await call(a, "A", "send_message", { code, text: "토요일 오전 9시에 북한산 어때요?" });
await call(b, "B", "list_my_rooms");
await call(b, "B", "read_messages", { code });
await call(b, "B", "send_message", { code, text: "좋아요! 우이동 입구에서 만나요." });
await call(a, "A", "read_messages", { code });
await call(a, "A", "read_messages", { code }); // should be empty now (already read)
await call(b, "B", "read_messages", { code: "ZZZZZZ" }); // wrong code -> error

// Regression: sending must not silently mark others' unread messages as read.
await call(a, "A", "send_message", { code, text: "몇 명 오세요?" });
const sent = await call(b, "B", "send_message", { code, text: "저는 혼자 가요." }); // B did not read first
if (!sent.includes("몇 명 오세요?")) throw new Error("FAIL: unread message hidden by send_message");
const after = await call(b, "B", "read_messages", { code });
if (!after.includes("(새 메시지 없음)")) throw new Error("FAIL: message shown twice");
console.log("\nREGRESSION OK: send_message surfaces unread messages and marks them read once");

console.log(`\nROOM_URL=${BASE}/room/${code}`);
await a.close(); await b.close();
