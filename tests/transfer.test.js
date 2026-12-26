import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import net from "node:net";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { createRelay } from "../tools/relay.mjs";
import { connector } from "../server/connector.js";

const openssl = spawnSync("openssl", ["version"]).status === 0;

function serverAddress(server) {
  return server.address().port;
}

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return serverAddress(server);
}

// A real end-to-end TLS connection passes through this TCP proxy. The first
// upload and the first download lose their connection after the transfer has
// started, which exercises retries without weakening certificate validation.
function cutConnections(relayPort) {
  let uploadCut = false;
  let downloadCut = false;
  let connections = 0;
  const server = net.createServer((client) => {
    connections++;
    const upstream = net.connect(relayPort, "127.0.0.1");
    let sent = 0;
    let received = 0;
    client.on("data", (chunk) => {
      sent += chunk.length;
      if (!uploadCut && sent > 2 * 1024 ** 2) {
        uploadCut = true;
        client.destroy();
        upstream.destroy();
        return;
      }
      if (!upstream.write(chunk)) client.pause();
    });
    upstream.on("drain", () => client.resume());
    upstream.on("data", (chunk) => {
      received += chunk.length;
      if (!downloadCut && received > 2 * 1024 ** 2) {
        downloadCut = true;
        client.destroy();
        upstream.destroy();
        return;
      }
      if (!client.write(chunk)) upstream.pause();
    });
    client.on("drain", () => upstream.resume());
    for (const socket of [client, upstream]) {
      socket.on("error", () => {});
      socket.on("close", () => {
        client.destroy();
        upstream.destroy();
      });
    }
  });
  return { server, connections: () => connections };
}

async function bridge(client, route) {
  const server = http.createServer((req, res) => {
    client.send(req, res, route).catch(() => res.destroy());
  });
  const port = await listen(server);
  return { server, url: "http://127.0.0.1:" + port + route };
}

async function close(server) {
  if (!server?.listening) return;
  await new Promise((resolve) => server.close(resolve));
}

test(
  "connector retries interrupted TLS uploads and resumes downloads without duplicating bytes",
  { skip: !openssl, timeout: 30000 },
  async (t) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "sos-transfer-test-"));
    const config = path.join(root, "openssl.cnf");
    writeFileSync(
      config,
      [
        "[req]",
        "distinguished_name=subject",
        "x509_extensions=extensions",
        "prompt=no",
        "[subject]",
        "CN=127.0.0.1",
        "[extensions]",
        "subjectAltName=IP:127.0.0.1",
        "basicConstraints=critical,CA:TRUE",
        "keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign",
      ].join("\n"),
    );
    const keyFile = path.join(root, "key.pem");
    const certFile = path.join(root, "cert.pem");
    const made = spawnSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        keyFile,
        "-out",
        certFile,
        "-days",
        "2",
        "-config",
        config,
      ],
      { stdio: "ignore" },
    );
    if (made.status !== 0) {
      rmSync(root, { recursive: true, force: true });
      t.skip("本地 OpenSSL 无法生成测试证书");
      return;
    }
    const token = randomBytes(24).toString("hex");
    const relay = createRelay(token, 60000, {
      tls: { cert: readFileSync(certFile), key: readFileSync(keyFile) },
      maxRecipients: 1,
    });
    const relayPort = await listen(relay);
    const cut = cutConnections(relayPort);
    const proxyPort = await listen(cut.server);
    const origin = "https://127.0.0.1:" + proxyPort;
    const homes = [path.join(root, "sender"), path.join(root, "receiver")];
    const servers = [relay, cut.server];
    t.after(async () => {
      for (const server of servers.reverse()) await close(server);
      rmSync(root, { recursive: true, force: true });
    });
    for (const [index, home] of homes.entries()) {
      mkdirSync(path.join(home, "relay"), { recursive: true });
      writeFileSync(path.join(home, "relay", "origin"), origin);
      writeFileSync(
        path.join(home, "relay", "cert.pem"),
        readFileSync(certFile),
      );
      if (index === 0)
        writeFileSync(path.join(home, "relay", "upload.key"), token + "\n");
    }
    const sender = connector(homes[0]);
    const receiver = connector(homes[1]);
    assert.equal(sender.info.send, true);
    assert.equal(receiver.info.send, false);
    const up = await bridge(sender, "/api/relay");
    servers.push(up.server);
    const payload = randomBytes(2 * 4 * 1024 ** 2 + 123457);
    payload.write("SOS2", 0, "ascii");
    const sent = await fetch(up.url, {
      method: "POST",
      headers: { "X-Study": "1", "Content-Length": payload.length },
      body: payload,
    });
    assert.equal(sent.status, 201);
    const id = await sent.text();
    assert.match(id, /^[\w-]{16}$/);
    assert.equal(
      (await fetch(up.url, { method: "POST", body: payload })).status,
      403,
    );

    const downRoute = "/api/relay/" + id + "/take";
    const down = await bridge(receiver, downRoute);
    servers.push(down.server);
    const taken = await fetch(down.url, {
      method: "POST",
      headers: { "X-Study": "1" },
    });
    assert.equal(taken.status, 200);
    assert.equal(Number(taken.headers.get("content-length")), payload.length);
    const bytes = Buffer.from(await taken.arrayBuffer());
    assert(bytes.equals(payload));
    assert.equal(cut.connections() >= 3, true, "应发生断线重连");
    const again = await fetch(down.url, {
      method: "POST",
      headers: { "X-Study": "1" },
    });
    assert.equal(again.status, 404);
  },
);

test("portable relay is ready to receive without any local credentials", (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), "sos-receiver-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bundled = path.resolve("tools/portable/relay-public");
  const client = connector(home, bundled);
  assert.equal(client.info.send, false);
  assert.equal(
    client.info.origin,
    readFileSync(path.join(bundled, "origin"), "utf8").trim(),
  );
  assert.equal(
    client.info.clientVersion,
    JSON.parse(readFileSync("package.json", "utf8")).version,
  );
  assert.match(
    readFileSync(path.join(bundled, "cert.pem"), "utf8"),
    /^-----BEGIN CERTIFICATE-----/,
  );
});
