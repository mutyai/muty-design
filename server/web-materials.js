import englishMessages from '../web/locales/en.json' with {type:'json'};
import http from "node:http";
import https from "node:https";
import dns from "node:dns/promises";
import { isIP } from "node:net";
import { createHash } from "node:crypto";
import { createGunzip, createInflate, createBrotliDecompress } from "node:zlib";
import fs from "node:fs/promises";
import path from "node:path";
import ipaddr from "ipaddr.js";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
import { plainText, importLocal } from "./importers.js";
import { dataRoot } from "./paths.js";
import { localExtensions } from "./local-formats.js";

const hash = (value) => createHash("sha256").update(value).digest("hex");
export function normalizeUrl(input) {
  let url;
  try { url = new URL(String(input).trim()); } catch { throw new Error("enter_a_complete_web_url"); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw new Error("web_url_must_not_include_credentials");
  if (url.port && !["80", "443"].includes(url.port)) throw new Error("web_url_requires_standard_port");
  if (url.href.length > 4096) throw new Error("web_url_too_long");
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}
export function publicAddress(address) {
  try {
    const ip = ipaddr.process(address);
    return ip.range() === "unicast";
  } catch { return false; }
}
export async function resolvePublicUrl(input) {
  const url = new URL(normalizeUrl(input));
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.(localhost|local|internal|test|invalid))$/i.test(hostname))
    throw new Error("public_web_url_required");
  const records = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await dns.lookup(hostname, { all: true });
  if (!records.length || records.some(({ address }) => !publicAddress(address)))
    throw new Error("web_url_address_not_public");
  return { url, records };
}
// Resolve and pin every connection (including redirects). Never send cookies or local session headers.
export async function fetchPublic(input, { signal, maxBytes = 20 * 1024 * 1024 } = {}) {
  let current = normalizeUrl(input);
  const deadline = AbortSignal.any([AbortSignal.timeout(25000), ...(signal ? [signal] : [])]);
  for (let redirect = 0; redirect <= 5; redirect++) {
    const { url, records } = await resolvePublicUrl(current);
    const result = await new Promise((resolve, reject) => {
      const request = (url.protocol === "https:" ? https : http).get(url, {
        signal: deadline,
        headers: { "User-Agent": "ContentStudio/0.1 (+local material reader)", Accept: "text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5", "Accept-Encoding": "gzip, deflate, br" },
        lookup(_hostname, options, callback) {
          const eligible = options?.family ? records.filter((r) => r.family === options.family) : records;
          const pinned = eligible[0] || records[0];
          callback(null, options?.all ? [pinned] : pinned.address, pinned.family);
        },
      }, async (response) => {
        try {
          const status = response.statusCode;
          if ([301, 302, 303, 307, 308].includes(status)) {
            response.resume();
            if (!response.headers.location) throw new Error("web_redirect_missing_target");
            resolve({ redirect: new URL(response.headers.location, current).href });
            return;
          }
          if (status < 200 || status >= 300) {
            response.resume();
            throw new Error([401, 403].includes(status) ? "web_page_requires_sign_in_or_denies_access" : `The page returned HTTP ${status}`);
          }
          if (Number(response.headers["content-length"]) > maxBytes) {
            response.destroy(); throw new Error("online_file_exceeds_import_limit");
          }
          const encoding = response.headers["content-encoding"];
          const decoder = encoding === "gzip" ? createGunzip() : encoding === "br" ? createBrotliDecompress() : encoding === "deflate" ? createInflate() : null;
          if (decoder) response.on("error", (error) => decoder.destroy(error));
          const stream = decoder ? response.pipe(decoder) : response;
          const chunks = []; let size = 0;
          for await (const chunk of stream) {
            size += chunk.length;
            if (size > maxBytes) { response.destroy(); stream.destroy(); throw new Error("web_page_exceeds_import_limit"); }
            chunks.push(chunk);
          }
          resolve({ buffer: Buffer.concat(chunks), url: current, headers: response.headers });
        } catch (error) { reject(error); }
      });
      request.on("error", reject);
    });
    if (result.redirect) { current = normalizeUrl(result.redirect); continue; }
    return result;
  }
  throw new Error("web_page_has_too_many_redirects");
}
function decodePage(buffer, contentType = "") {
  const head = buffer.subarray(0, 4096).toString("ascii");
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] || /charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] || "utf-8";
  try { return new TextDecoder(charset).decode(buffer); } catch { return new TextDecoder().decode(buffer); }
}
export function extractWebPage(html, url) {
  const { document } = parseHTML(html);
  const meta = (key) => document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute("content")?.trim() || "";
  const title = meta("og:title") || document.querySelector("title")?.textContent?.trim() || new URL(url).hostname;
  const publishedAt = meta("article:published_time") || meta("date") || document.querySelector("time[datetime]")?.getAttribute("datetime") || null;
  const description = meta("description") || meta("og:description");
  const article = new Readability(document.cloneNode(true), { charThreshold: 120, maxElemsToParse: 50000 }).parse();
  let body = article?.content;
  let status = "read";
  let warning = "";
  if (!body) {
    for (const node of document.querySelectorAll("script,style,nav,header,footer,aside,form,noscript,[hidden],[aria-hidden='true']")) node.remove();
    body = document.querySelector("main,article,[role='main']")?.innerHTML || document.body?.innerHTML || "";
    status = "partial";
    warning = "No standalone article was found. Review the readable page text that was kept.";
  }
  let content = plainText(body);
  if (content.length < 100 || (/just a moment|verify you are human|checking your browser|\u8bbf\u95ee\u9a8c\u8bc1|\u5b89\u5168\u9a8c\u8bc1|\u8bf7\u5b8c\u6210\u9a8c\u8bc1|enable javascript and cookies/i.test(content.slice(0, 1500))))
    throw new Error("web_page_has_no_readable_text");
  if (content.length > 120000) { content = content.slice(0, 120000); status = "partial"; warning = "Only the first 120,000 characters were imported. Add the remaining text or a file if needed."; }
  const bodyText = plainText(html);
  if (/\u9605\u8bfb\u5168\u6587|\u767b\u5f55\u540e[\u53ef\u624d]?[\u4ee5\u80fd]?\u67e5\u770b|\u8ba2\u9605[\u540e\u4ee5]|sign in to (continue|read)|subscribe to (continue|read)/i.test(content.slice(-1000)) || (!article && description && content.length < 300)) {
    status = "partial"; warning = "The page may show only part of the article. Review the imported text and paste the full article if needed.";
  }
  // Gate pages can have a long footer; do not mistake that footer for the requested article.
  if (content.length < 500 && /\u626b\u7801\u767b\u5f55|\u767b\u5f55\u540e\u67e5\u770b|sign in to continue/i.test(bodyText))
    throw new Error("web_page_requires_sign_in");
  return { title: (article?.title || title).slice(0, 240), content, publishedAt: publishedAt?.slice(0, 100) || null, status, warning };
}
function webSources(page, origin) {
  const chunks = page.content.match(/[\s\S]{1,12000}/g) || [];
  return chunks.map((content, index) => ({
    id: hash(`${origin.url}:${origin.method || 'fetch'}:${index}`).slice(0, 20), kind: "web",
    title: `${page.title}${chunks.length > 1 ? ` · Section ${index + 1}` : ""}`, content, question: "", answer: "", category: "Web source", images: [],
    origin: { ...origin, title: page.title, publishedAt: page.publishedAt, readStatus: page.status, section: index + 1, sections: chunks.length, retrievedAt: new Date().toISOString() },
  }));
}
export async function readWebMaterial(input, { fetcher = fetchPublic, signal } = {}) {
  const requestedUrl = normalizeUrl(input);
  const response = await fetcher(requestedUrl, { signal });
  const url = normalizeUrl(response.url);
  const type = (response.headers["content-type"] || "").toLowerCase();
  const extension = path.extname(new URL(url).pathname).toLowerCase();
  const isHtml = /text\/html|application\/xhtml/.test(type) || (!type && /^\s*<!doctype html|^\s*<html/i.test(response.buffer.toString("utf8", 0, 100)));
  const isPdf = type.includes("application/pdf") || response.buffer.subarray(0, 5).toString() === "%PDF-";
  const isImage = type.startsWith("image/");
  const origin = { url, requestedUrl, site: new URL(url).hostname, method: "fetch" };
  if (isHtml) {
    const page = extractWebPage(decodePage(response.buffer, type), url);
    return { sources: webSources(page, origin), warnings: page.warning ? [`${url}: ${page.warning}`] : [] };
  }
  if (isPdf || isImage || (localExtensions.has(extension) && ![".html", ".htm"].includes(extension))) {
    const root = path.join(dataRoot, "import-cache", "web", hash(url), hash(response.buffer).slice(0, 20));
    await fs.mkdir(root, { recursive: true });
    const types = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "image/svg+xml": ".svg", "image/avif": ".avif" };
    const ext = isPdf ? ".pdf" : types[type.split(";")[0]] || extension;
    if (!localExtensions.has(ext)) throw new Error("online_file_format_unsupported");
    let name;
    try { name = decodeURIComponent(path.basename(new URL(url).pathname)); } catch { name = "Online material"; }
    name = (name || "Online material").replace(/[\x00-\x1f/\\]/g, "_").slice(0, 120);
    if (!name.toLowerCase().endsWith(ext)) name += ext;
    const file = path.join(root, name);
    await fs.writeFile(file, response.buffer);
    const imported = await importLocal([file]);
    imported.sources.forEach((source, index) => {
      source.id = hash(`${url}:${index}`).slice(0, 20);
      source.origin = { ...source.origin, ...origin, path: undefined, readStatus: "read", retrievedAt: new Date().toISOString() };
      source.category = "Web source";
    });
    return imported;
  }
  if (type.startsWith("text/plain") || type.startsWith("text/markdown")) {
    const raw = decodePage(response.buffer, type).trim();
    if (!raw) throw new Error("web_page_text_empty");
    const partial = raw.length > 120000;
    return { sources: webSources({ title: new URL(url).pathname.split('/').pop() || origin.site, content: raw.slice(0, 120000), status: partial ? "partial" : "read" }, origin), warnings: partial ? [`${url}: Only the first 120,000 characters were imported.`] : [] };
  }
  throw new Error("web_page_or_file_not_recognized");
}
export async function importWeb(urls, options = {}) {
  if (!Array.isArray(urls) || !urls.length || urls.length > 10) throw new Error("add_one_to_ten_web_urls");
  const sources = [], warnings = [], inputPaths = [];
  const unique = new Set(), seenSources = new Set();
  const inputs = [];
  for (const input of urls) {
    try {
      const url = normalizeUrl(input);
      if (unique.has(url)) continue;
      unique.add(url); inputPaths.push(url); inputs.push(url);
    } catch (error) { warnings.push(`${String(input).slice(0, 200)}: ${englishMessages[error.message] ?? error.message}`); }
  }
  // Bound concurrent reads while allowing several slow or unavailable pages to fail independently.
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, inputs.length) }, async () => {
    while (next < inputs.length) {
      const index = next++;
      try { results[index] = await readWebMaterial(inputs[index], options); }
      catch (error) { if(error.feature)throw error; results[index] = { sources: [], warnings: [`${inputs[index]}: ${error.name === "AbortError" || error.name === "TimeoutError" ? "Reading timed out. Retry or paste the text." : (englishMessages[error.message] ?? error.message)}`] }; }
    }
  }));
  for (const result of results) {
    warnings.push(...result.warnings);
    for (const source of result.sources) {
      if (seenSources.has(source.id)) continue;
      seenSources.add(source.id); sources.push(source);
    }
  }
  if (!sources.length) throw new Error(`Could not read any web pages.${warnings.slice(0, 4).join("; ")}`);
  return { mode: "mixed", sources, warnings, inputPaths, packages: [] };
}
export function importPastedWeb({ url: input, title, text }) {
  const url = normalizeUrl(input);
  if (typeof text !== "string" || text.trim().length < 20 || text.length > 120000) throw new Error("paste_web_text_within_limit");
  const page = { title: String(title || new URL(url).hostname).slice(0, 240), content: text.trim(), status: "pasted" };
  return { mode: "mixed", sources: webSources(page, { url, requestedUrl: url, site: new URL(url).hostname, method: "paste" }), warnings: [], packages: [], inputPaths: [url] };
}
