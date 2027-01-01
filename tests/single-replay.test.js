import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const script = new vm.Script(fs.readFileSync("extension/extract.js", "utf8"));
const origin = "https://look.tongji.edu.cn";
const media = origin + "/lecture.mp4?signature=example";

async function reader(fetch, options = {}) {
  const player = {
    currentSrc: media,
    textTracks: [],
    isConnected: true,
    ...options,
  };
  const buttons = [],
    downloads = [],
    status = {},
    close = {};
  const shadow = {
    querySelector(selector) {
      if (selector === "p") return status;
      if (selector === "#close") return close;
      return {
        append: (button) => buttons.push(button),
        childElementCount: buttons.length,
      };
    },
  };
  const document = {
    title: "示例课",
    body: { append() {} },
    querySelectorAll: () => [player],
    querySelector: () => null,
    getElementById: () => null,
    createElement: (tag) =>
      tag === "a"
        ? {
            click() {
              downloads.push([this.download, this.href]);
            },
          }
        : { style: {}, attachShadow: () => shadow, remove() {} },
  };
  class TestURL extends URL {
    static createObjectURL(blob) {
      return blob;
    }
  }
  const context = {
    URL: TestURL,
    Blob,
    AbortController,
    AbortSignal,
    fetch,
    document,
    location: new URL(origin + "/livingroom"),
    performance: { getEntriesByType: () => [] },
    setTimeout(fn, ms) {
      if (ms < 60000) queueMicrotask(fn);
    },
    clearTimeout() {},
  };
  await script.runInNewContext(context);
  const save = buttons.find((b) => b.textContent === "保存本节媒体");
  return { save, close, status, player, downloads };
}

function part(start, end, total, data, tag = "v1") {
  return new Response(Uint8Array.from(data), {
    status: 206,
    headers: {
      "Content-Type": "video/mp4",
      "Content-Range": `bytes ${start}-${end}/${total}`,
      ETag: tag,
    },
  });
}

test("single replay retries only failed or short ranges and assembles exactly one file", async () => {
  const ranges = [];
  const r = await reader(async (url, opts) => {
    assert.equal(url.href, media);
    assert.equal(opts.mode, "same-origin");
    assert.equal(opts.cache, "no-store");
    ranges.push(opts.headers.Range);
    if (ranges.length === 1) return part(0, 2, 6, [1, 2, 3]);
    if (ranges.length === 2) throw TypeError("Failed to fetch");
    if (ranges.length === 3) return part(3, 5, 6, [4]);
    return part(3, 5, 6, [4, 5, 6]);
  });
  await r.save.onclick();
  assert.deepEqual(ranges, [
    "bytes=0-4194303",
    "bytes=3-5",
    "bytes=3-5",
    "bytes=3-5",
  ]);
  assert.equal(r.downloads.length, 1);
  const [[name, file]] = r.downloads;
  assert.equal(name, "示例课.mp4");
  assert.deepEqual([...(await file.bytes())], [1, 2, 3, 4, 5, 6]);
  assert.equal(r.save.disabled, false);
});

test("a complete 200 response works on servers that ignore Range", async () => {
  const r = await reader(
    async () => new Response(new Blob(["data"], { type: "audio/mpeg" })),
    { currentSrc: origin + "/file.mp3" },
  );
  await r.save.onclick();
  assert.equal(r.downloads[0][0], "示例课.mp3");
  assert.equal(await r.downloads[0][1].text(), "data");
});

test("wrong offsets, changed files, an unexpected full response and login pages never get saved", async () => {
  for (const next of [
    part(0, 1, 4, [1, 2]),
    part(2, 3, 5, [3, 4]),
    part(2, 3, 4, [3, 4], "v2"),
    new Response(new Uint8Array(4)),
    new Response("<html>login</html>"),
    new Response(null, { status: 403 }),
  ]) {
    let calls = 0;
    const r = await reader(async () =>
      ++calls === 1 ? part(0, 1, 4, [1, 2]) : next,
    );
    await r.save.onclick();
    assert.equal(calls, 2);
    assert.equal(r.downloads.length, 0);
    assert.match(r.status.textContent, /刷新/);
  }
});

test("connection failures have bounded retries and a readable error without the signed URL", async () => {
  let calls = 0;
  const r = await reader(async () => {
    if (++calls === 1) return new Response(null, { status: 503 });
    throw TypeError("Failed to fetch " + media);
  });
  await r.save.onclick();
  assert.equal(calls, 4);
  assert.equal(r.downloads.length, 0);
  assert.match(r.status.textContent, /已重试 3 次/);
  assert.doesNotMatch(r.status.textContent, /signature|Failed/);
  assert.equal(r.save.disabled, false);
});

test("closing, switching lessons or attaching protected media cancels the final save", async () => {
  for (const change of [
    (r) => r.close.onclick(),
    (r) => (r.player.currentSrc = origin + "/other.mp4"),
    (r) => (r.player.mediaKeys = {}),
  ]) {
    let calls = 0;
    const r = await reader(async () => {
      calls++;
      change(r);
      return part(0, 1, 2, [1, 2]);
    });
    await r.save.onclick();
    assert.equal(calls, 1);
    assert.equal(r.downloads.length, 0);
  }
  assert.equal((await reader(assert.fail, { mediaKeys: {} })).save, undefined);
  assert.equal(
    (
      await reader(assert.fail, {
        currentSrc: "https://other.example/test.mp4",
      })
    ).save,
    undefined,
  );
});
