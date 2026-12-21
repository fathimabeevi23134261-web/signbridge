// Serves SignBridge to phones on the same Wi-Fi over HTTPS.
//
// Phones only allow the camera and microphone on secure (https) pages, so
// this script:
//   1. makes a self-signed certificate for this computer's LAN addresses
//      (with OpenSSL, which ships with Git for Windows), once;
//   2. starts Next.js on 127.0.0.1 (production build by default, --dev for dev);
//   3. runs a small HTTPS proxy on 0.0.0.0:3443 in front of it.
//
// Usage: npm run phone          (after npm run build)
//        npm run phone -- --dev (hot reload)
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { networkInterfaces } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const dev = process.argv.includes("--dev");
const PUBLIC_PORT = Number(process.env.PHONE_PORT || 3443);
const INTERNAL_PORT = Number(process.env.INTERNAL_PORT || 3100);
const certDir = join(root, "certificates");
const keyPath = join(certDir, "signbridge-key.pem");
const certPath = join(certDir, "signbridge-cert.pem");
const hostsPath = join(certDir, "signbridge-hosts.txt");

const lanIps = Object.values(networkInterfaces())
  .flat()
  .filter((n) => n && n.family === "IPv4" && !n.internal)
  .map((n) => n.address);

function findOpenssl() {
  const candidates = ["openssl", "C:/Program Files/Git/usr/bin/openssl.exe", "C:/Program Files/Git/mingw64/bin/openssl.exe", "C:/Program Files (x86)/Git/usr/bin/openssl.exe"];
  for (const c of candidates) {
    try {
      execFileSync(c, ["version"], { stdio: "ignore" });
      return c;
    } catch {}
  }
  return null;
}

function ensureCert() {
  const hosts = ["localhost", "127.0.0.1", ...lanIps].join(",");
  if (existsSync(keyPath) && existsSync(certPath) && existsSync(hostsPath) && readFileSync(hostsPath, "utf8") === hosts) return;
  const openssl = findOpenssl();
  if (!openssl) {
    console.error("[phone] OpenSSL not found. Install Git for Windows (it includes OpenSSL) and try again.");
    process.exit(1);
  }
  mkdirSync(certDir, { recursive: true });
  const san = ["DNS:localhost", "IP:127.0.0.1", ...lanIps.map((ip) => `IP:${ip}`)].join(",");
  execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "825", "-keyout", keyPath, "-out", certPath, "-subj", "/CN=SignBridge local", "-addext", `subjectAltName=${san}`], {
    stdio: "ignore",
  });
  writeFileSync(hostsPath, hosts);
  console.log("[phone] Created a self-signed certificate in certificates/");
}

if (!dev && !existsSync(join(root, ".next", "BUILD_ID"))) {
  console.error('[phone] No production build found. Run "npm run build" first, or use "npm run phone -- --dev".');
  process.exit(1);
}
ensureCert();

const next = spawn(process.execPath, [join(root, "scripts", "next.mjs"), dev ? "dev" : "start", "--hostname", "127.0.0.1", "-p", String(INTERNAL_PORT)], { stdio: "inherit", cwd: root });
next.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => next.kill(sig));

const server = https.createServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (req, res) => {
  const upstream = http.request(
    {
      host: "127.0.0.1",
      port: INTERNAL_PORT,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, "x-forwarded-for": req.socket.remoteAddress ?? "", "x-forwarded-proto": "https", "x-forwarded-host": req.headers.host ?? "" },
    },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain" });
    res.end("SignBridge is starting. Reload in a few seconds.");
  });
  req.pipe(upstream);
});

// WebSocket upgrades (dev hot reload)
server.on("upgrade", (req, socket, head) => {
  const up = http.request({ host: "127.0.0.1", port: INTERNAL_PORT, path: req.url, method: req.method, headers: req.headers });
  up.on("upgrade", (upRes, upSocket, upHead) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(upRes.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n`);
    if (upHead?.length) socket.write(upHead);
    if (head?.length) upSocket.write(head);
    upSocket.pipe(socket).pipe(upSocket);
  });
  up.on("error", () => socket.destroy());
  up.end();
});

server.listen(PUBLIC_PORT, "0.0.0.0", () => {
  console.log("\n[phone] Open one of these on your phone (same Wi-Fi):");
  for (const ip of lanIps) console.log(`        https://${ip}:${PUBLIC_PORT}`);
  console.log(`        (this computer: https://localhost:${PUBLIC_PORT})`);
  console.log("[phone] The certificate is self-signed: tap Advanced > Proceed once on the warning page.");
  console.log("[phone] If the phone cannot connect, allow Node.js through the Windows firewall (Private networks).\n");
});
