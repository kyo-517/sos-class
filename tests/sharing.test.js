import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { Readable, Writable } from "node:stream";
import {
  mkdtempSync,
  writeFileSync,
  readdirSync,
  readFileSync,
  rmSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomBytes } from "node:crypto";
import { empty } from "../src/core.ts";
import {
  candidates,
  selectPack,
  seal,
  unseal,
  studyData,
  validate,
} from "../src/share.ts";
import { inventory, issue, deliver, receive } from "../server/packages.js";
import { createRelay } from "../tools/relay.mjs";
import { parse } from "../server/agent.js";

const docs = [
  {
    id: "card",
    name: "复习题",
    ext: "quiz",
    pages: [
      {
        question: "谁在等待？",
        answer: "进程",
        title: "进程",
        text: "raw-source",
      },
    ],
  },
  {
    id: "hidden",
    ext: "quiz",
    name: "私密",
    pages: [{ title: "hidden", question: "hidden", answer: "hidden" }],
  },
];
const state = {
  ...empty,
  exam: { roles: { hidden: "仅阅读" }, notes: "private-scope" },
  marks: { "card:0": { note: "private-note", wrong: 4 } },
  chat: [{ text: "private-chat" }],
};
const input = candidates(docs, state, {
  p: { label: "进程", desc: "执行中的程序", links: [["q"]] },
  q: { label: "线程", desc: "调度单位" },
});
const pack = selectPack(input, "我的课", new Set(input.rows.map((r) => r.id)));
test("only explicit study fields and selected links survive sharing", async () => {
  assert.equal(pack.cards.length, 3);
  assert.deepEqual(pack.links, [[1, 2]]);
  assert.doesNotMatch(JSON.stringify(pack), /raw-source|wrong|hidden|private/);
  assert.equal(selectPack(input, "课", new Set(["g:p"])).links.length, 0);
  assert.throws(() => validate({ ...pack, links: [[1, 10]] }));
  assert.throws(() => validate({ ...pack, marks: {} }));
  assert.throws(() => validate({ ...pack, name: "https://example.com" }));
  const { state: copy, text } = studyData(pack, "copy");
  assert.deepEqual(copy.links, [["copy:1", "copy:2"]]);
  assert.deepEqual(copy.progress, {});
  assert.equal((await parse(Buffer.from(text), "md")).length, 3);
});
test("offline package refuses the wrong key and changed ciphertext", async () => {
  const a = await seal(pack),
    b = await seal(pack);
  assert.notEqual(a.code, b.code);
  assert.deepEqual(await unseal(a.file, a.code), pack);
  await assert.rejects(unseal(a.file, b.code));
  const bytes = new Uint8Array(await a.file.arrayBuffer());
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(unseal(new Blob([bytes]), a.code));
});
test("single-recipient relay needs upload auth, omits the key, and consumes a ticket once", async (t) => {
  const token = randomBytes(24).toString("hex");
  const server = createRelay(token, 86400000, { maxRecipients: 1 }).listen(
    0,
    "127.0.0.1",
  );
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/v1/packs";
  const { file, code } = await seal(pack);
  const headers = { "X-SOS-Class": "1" };
  assert.equal(
    (await fetch(url, { method: "POST", headers, body: file })).status,
    403,
  );
  const send = await fetch(url, {
    method: "POST",
    headers: { ...headers, Authorization: "Bearer " + token },
    body: file,
  });
  assert.equal(send.status, 201);
  const id = await send.text();
  assert.match(id, /^[\w-]{16}$/);
  const take = () =>
    fetch(url + "/" + id + "/take", { method: "POST", headers });
  const result = await Promise.all([take(), take()]);
  assert.deepEqual(result.map((r) => r.status).sort(), [200, 404]);
  assert.deepEqual(
    await unseal(await result.find((r) => r.ok).blob(), code),
    pack,
  );
});
test("full package streams multiple records, previews without writes and rolls back on corruption", async (t) => {
  const home = realpathSync(
    mkdtempSync(path.join(os.tmpdir(), "sos-class-test-")),
  );
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, "lecture.mp4");
  const data = randomBytes(4194330);
  writeFileSync(file, data);
  const caption = path.join(home, "lecture.vtt");
  writeFileSync(caption, "WEBVTT\n\n00:00:00.000 --> 00:00:12.000\n进程和线程");
  if (process.platform !== "win32")
    symlinkSync(file, path.join(home, "alias.mp4"));
  const rows = inventory(
    home,
    { id: "demo", root: home },
    [{ file: caption, ext: "vtt", id: "cap", name: "lecture", pages: [] }],
    empty,
  );
  assert.equal(rows.length, 2);
  const { ticket, code, size } = issue(
    rows,
    rows.map((x) => x.id),
    pack,
  );
  const buffers = [];
  const sink = new Writable({
    write(data, _, done) {
      buffers.push(data);
      done();
    },
  });
  sink.setHeader = () => {};
  await deliver(ticket, sink);
  await assert.rejects(deliver(ticket, sink));
  const bytes = Buffer.concat(buffers);
  assert.equal(bytes.length, size);
  function request(check) {
    const req = Readable.from([bytes.slice(0, 17), bytes.slice(17)]);
    req.headers = {
      "x-package-key": code,
      "x-package-check": check,
      "content-length": String(size),
    };
    return req;
  }
  const before = readdirSync(home);
  const preview = await receive(request(), home, true);
  assert.deepEqual(readdirSync(home), before);
  assert.deepEqual(preview.pack, pack);
  bytes[size - 1] ^= 1;
  await assert.rejects(receive(request(preview.check), home, false));
  assert(!readdirSync(home).some((x) => x.length === 36));
  bytes[size - 1] ^= 1;
  const result = await receive(request(preview.check), home, false);
  const dir = path.join(home, "replays", result.space.id);
  assert.deepEqual(
    readFileSync(
      path.join(
        dir,
        readdirSync(dir).find((n) => n.endsWith(".mp4")),
      ),
    ),
    data,
  );
  const lesson = JSON.parse(
    readFileSync(
      path.join(
        dir,
        readdirSync(dir).find((n) => n.endsWith(".json")),
      ),
    ),
  );
  assert.equal(lesson.details.cues[0].text, "进程和线程");
  assert.equal(
    readdirSync(path.join(home, result.space.id)).some((name) =>
      /\.(vtt|srt)$/i.test(name),
    ),
    false,
    "原始字幕不应留在课程目录并被再次扫描成逐条闪卡",
  );
  assert(
    readdirSync(path.join(home, "subtitles", result.space.id)).some((name) =>
      name.endsWith(".vtt"),
    ),
  );
  const base = readdirSync(dir)
    .find((name) => name.endsWith(".lesson.json"))
    .slice(0, -".lesson.json".length);
  const reshare = inventory(
    home,
    result.space,
    [
      {
        id: "lesson",
        name: lesson.title,
        ext: "lesson",
        course: "课堂回放",
        base,
        mediaExt: lesson.mediaExt,
        pages: [],
      },
    ],
    empty,
  );
  assert.deepEqual(
    reshare.map((row) => row.kind).sort(),
    ["回放", "完整字幕"].sort(),
    "导入后的课程再次分享时仍应带回复放和字幕",
  );
  assert.deepEqual(result.state.chat, []);
});

test("chunk retries and resumed downloads stay bound to one recipient", async (t) => {
  const token = randomBytes(24).toString("hex");
  const server = createRelay(token, 86400000, { maxRecipients: 1 }).listen(
    0,
    "127.0.0.1",
  );
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/v1/packs";
  const headers = { "X-SOS-Class": "1" };
  const bytes = Buffer.concat([Buffer.from("SOS2"), randomBytes(4194400)]);
  const session = randomBytes(24).toString("hex");
  const put = (start) =>
    fetch(url + "/append", {
      method: "POST",
      headers: {
        ...headers,
        Authorization: "Bearer " + token,
        "X-Upload": session,
        "X-Offset": String(start),
        "X-Size": String(bytes.length),
      },
      body: bytes.subarray(start, start + 4194304),
    });
  assert.equal((await put(0)).status, 204);
  assert.equal((await put(0)).status, 204);
  const id = await (await put(4194304)).text();
  assert.match(id, /^[\w-]{16}$/);
  assert.equal(await (await put(4194304)).text(), id);
  const claim = randomBytes(24).toString("hex");
  const get = (offset, key = claim) =>
    fetch(url + "/" + id + "/take", {
      method: "POST",
      headers: { ...headers, "X-Claim": key, "X-Offset": String(offset) },
    });
  await (await get(0)).body.cancel();
  assert.equal((await get(0, session)).status, 404);
  assert.deepEqual(
    Buffer.from(await (await get(4200)).arrayBuffer()),
    bytes.subarray(4200),
  );
  assert.equal((await get(bytes.length)).status, 204);
  assert.equal((await get(0)).status, 404);
});

test("default relay allows ten independently bound recipients and refuses the eleventh", async (t) => {
  const token = randomBytes(24).toString("hex");
  const server = createRelay(token).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/v1/packs";
  const headers = { "X-SOS-Class": "1" };
  const { file, code } = await seal(pack);
  const sent = await fetch(url, {
    method: "POST",
    headers: { ...headers, Authorization: "Bearer " + token },
    body: file,
  });
  assert.equal(sent.status, 201);
  const id = await sent.text();
  const take = (claim, offset = 0) =>
    fetch(url + "/" + id + "/take", {
      method: "POST",
      headers: {
        ...headers,
        "X-Claim": claim,
        "X-Offset": String(offset),
      },
    });
  const claims = Array.from({ length: 10 }, () =>
    randomBytes(24).toString("hex"),
  );
  for (const claim of claims) {
    const result = await take(claim);
    assert.equal(result.status, 200);
    assert.deepEqual(await unseal(await result.blob(), code), pack);
  }
  assert.equal((await take(randomBytes(24).toString("hex"))).status, 404);
  for (const claim of claims) {
    const acknowledged = await take(claim, file.size);
    assert.equal(acknowledged.status, 204);
  }
  assert.equal((await take(claims[0])).status, 404);
});

test("管理员固定的密文可不限人数领取、跨重启续传和撤销", async (t) => {
  const pinnedDir = mkdtempSync(path.join(os.tmpdir(), "pinned-"));
  t.after(() => rmSync(pinnedDir, { recursive: true, force: true }));
  const id = randomBytes(12).toString("base64url");
  const file = path.join(pinnedDir, id);
  const bytes = Buffer.concat([Buffer.from("SOS2"), randomBytes(100)]);
  writeFileSync(file, bytes);
  const token = randomBytes(24).toString("hex");
  for (let round = 0; round < 2; round++) {
    const server = createRelay(token, 0, { pinnedDir }).listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const url = `http://127.0.0.1:${server.address().port}/v1/packs/${id}/take`;
      const take = (headers = {}) =>
        fetch(url, {
          method: "POST",
          headers: { "X-SOS-Class": "1", ...headers },
        });
      for (let i = 0; i < 12; i++) {
        const claim = { "X-Claim": randomBytes(24).toString("hex") };
        const r = await take({ ...claim, "X-Offset": String(round) });
        assert.equal(r.status, 200);
        assert.deepEqual(
          Buffer.from(await r.arrayBuffer()),
          bytes.subarray(round),
        );
        assert.equal(
          (await take({ ...claim, "X-Offset": String(bytes.length) })).status,
          204,
        );
      }
      assert.deepEqual(Buffer.from(await (await take()).arrayBuffer()), bytes);
      if (round) {
        rmSync(file);
        assert.equal((await take()).status, 404);
        symlinkSync(import.meta.filename, file);
        assert.equal((await take()).status, 404);
      }
    } finally {
      server.close();
    }
  }
});
