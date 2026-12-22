#!/usr/bin/env node
/**
 * Serves the iPhone app's pages (ios-web/) at http://localhost:3200 for automated
 * tests, finding files the way the app does (PageRouter in AppViewController.swift).
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../ios-web");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".wasm": "application/wasm", ".txt": "text/plain" };

http
  .createServer((req, res) => {
    const p = path.posix.normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/(.)\/$/, "$1");
    let file = path.join(ROOT, p === "/" ? "index.html" : p);
    if (!file.startsWith(ROOT)) return res.writeHead(403).end();
    if (!path.extname(p) && p !== "/") file = fs.existsSync(`${file}.html`) ? `${file}.html` : path.join(ROOT, "index.html");
    fs.readFile(file, (e, data) => {
      if (e) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(data);
    });
  })
  .listen(3200, "localhost", () => console.log("iPhone app pages on http://localhost:3200"));
