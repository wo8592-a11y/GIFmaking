const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};

http.createServer((req, res) => {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
  } catch {
    res.writeHead(400).end("잘못된 주소입니다.");
    return;
  }
  if (pathname === "/") pathname = "/index.html";
  const filename = path.resolve(root, "." + pathname);
  if (!filename.startsWith(root + path.sep) && filename !== path.join(root, "index.html")) {
    res.writeHead(403).end("접근할 수 없습니다.");
    return;
  }
  fs.readFile(filename, (error, data) => {
    if (error) {
      res.writeHead(error.code === "ENOENT" ? 404 : 500).end("파일을 열 수 없습니다.");
      return;
    }
    res.setHeader("Content-Type", types[path.extname(filename).toLowerCase()] || "application/octet-stream");
    res.writeHead(200).end(data);
  });
}).listen(8765, "127.0.0.1", () => {
  console.log("GIF editor ready at http://127.0.0.1:8765");
});
