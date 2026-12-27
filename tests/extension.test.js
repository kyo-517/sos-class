import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { extensionInfo, extensionPairing } from "../server/extension.js";
import { paired } from "../server/semester.js";

const id = "a".repeat(32);
const other = "b".repeat(32);
const request = (extension = id) => ({
  url: "/api/extension/confirm",
  method: "POST",
  headers: { origin: "chrome-extension://" + extension },
});
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sos-extension-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return { home, pair: extensionPairing(home) };
}

test("pairing verifies the chosen origin, endpoint and one-time token before persisting", (t) => {
  const { home, pair } = fixture(t);
  const info = extensionInfo(home);
  assert.equal(info.paired, null);
  assert.ok(fs.existsSync(path.join(info.folder, "pair.js")));
  assert.throws(() => pair.begin({ id: "bad", previous: null }));
  const { token } = pair.begin({ id, previous: null });
  assert.equal(pair.accepts({ ...request(), method: "GET" }), false);
  assert.equal(
    pair.accepts({ ...request(), url: "/api/course-bridge" }),
    false,
  );
  assert.throws(() => pair.confirm(request(other), token));
  assert.throws(() => pair.confirm(request(), "invalid"));
  assert.equal(paired(home, request()), false);
  pair.confirm(request(), token);
  assert.equal(paired(home, request()), true);
  assert.equal(paired(home, request(other)), false);
  assert.throws(() => pair.confirm(request(), token));
  assert.equal(extensionInfo(home).paired, id);
});

test("pairing preserves existing settings until explicit replacement and rejects expired or stale requests", (t) => {
  const { home, pair } = fixture(t);
  fs.writeFileSync(path.join(home, "extension.json"), JSON.stringify({ id }));
  assert.throws(() => pair.begin({ id: other, previous: null }));
  const change = () => pair.begin({ id: other, previous: id });
  const first = change();
  const second = change();
  assert.throws(() => pair.confirm(request(other), first.token));
  const now = Date.now();
  const time = t.mock.method(Date, "now", () => now + 31000);
  assert.throws(() => pair.confirm(request(other), second.token));
  time.mock.restore();
  assert.equal(extensionInfo(home).paired, id);
  pair.confirm(request(other), change().token);
  assert.equal(paired(home, request()), false);
  assert.equal(paired(home, request(other)), true);
});

test("the worker accepts pairing only from the top-level local workbench", async () => {
  let receive;
  const calls = [];
  const context = vm.createContext({
    URL,
    chrome: {
      action: { onClicked: { addListener() {} } },
      runtime: {
        onMessage: {
          addListener(fn) {
            receive = fn;
          },
        },
      },
    },
    async fetch(url, options) {
      calls.push({ url, body: JSON.parse(options.body) });
      return { ok: true, json: async () => ({ ok: true }) };
    },
  });
  vm.runInContext(fs.readFileSync("extension/action.js", "utf8"), context);
  const msg = { action: "pairExtension", token: "test", id: other };
  const url = "http://127.0.0.1:4317/#replay";
  for (const sender of [
    { url, frameId: 1 },
    { url: "https://look.tongji.edu.cn/livingroom", frameId: 0 },
    { url: "http://127.0.0.1:4318/", frameId: 0 },
  ])
    assert.equal(receive(msg, sender, assert.fail), false);
  const reply = await new Promise((resolve) =>
    receive(msg, { url, frameId: 0 }, resolve),
  );
  assert.equal(reply.ok, true);
  assert.deepEqual(calls, [
    {
      url: "http://127.0.0.1:4317/api/extension/confirm",
      body: { token: "test" },
    },
  ]);
});
