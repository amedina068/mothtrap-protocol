// A small model of the Mothtrap grouping, for the contract suite only.
//
// The real grouping is in crates/ingest-core/src/grouping.rs of the server.
// This model reads the same inputs: the custom fingerprint, else the exception
// types and the module (or file basename) and function of each in-app frame,
// else the message template. It proves that an SDK sends stable values. It
// does not prove the server hash.

import { createHash } from "node:crypto";

const NOT_IN_APP = [/\/vendor\//, /\/node_modules\//, /\/site-packages\//, /\/dist-packages\//];
const CONTENT_HASH = /[-.][0-9a-zA-Z_]{6,}(?=\.(?:m?js|cjs)$)/;

function isInApp(frame) {
  if (typeof frame.in_app === "boolean") return frame.in_app;
  const path = frame.abs_path ?? frame.file ?? "";
  if (path.startsWith("<") || path.startsWith("node:")) return false;
  if (path.startsWith("/usr/lib/") || path.startsWith("/usr/local/lib/")) return false;
  return !NOT_IN_APP.some((pattern) => pattern.test(path));
}

/** The JavaScript module rule of PROTOCOL.md, section 13. */
export function javascriptModule(url) {
  let path;
  try {
    path = new URL(url).pathname;
  } catch {
    path = url.split(/[?#]/)[0];
  }
  path = path.replace(/^\/+/, "");
  const slash = path.lastIndexOf("/");
  const base = path.slice(slash + 1).replace(CONTENT_HASH, "");
  return `${path.slice(0, slash + 1)}${base}`;
}

/** PHP 8.4 closure names read as {closure}, as the server does. */
export function normalizeFunction(name) {
  if (!name) return "?";
  let out = "";
  let index = 0;
  while (index < name.length) {
    if (name.startsWith("{closure:", index)) {
      let depth = 0;
      let end = index;
      for (; end < name.length; end++) {
        if (name[end] === "{") depth++;
        if (name[end] === "}") depth--;
        if (depth === 0) break;
      }
      out += "{closure}";
      index = end + 1;
    } else {
      out += name[index];
      index++;
    }
  }
  return out;
}

function frameParts(frames, platform) {
  return frames.filter(isInApp).map((frame) => {
    let module = frame.module;
    if (!module && platform === "javascript" && (frame.abs_path || frame.file)) {
      module = javascriptModule(frame.abs_path ?? frame.file);
    }
    if (!module) {
      const path = frame.file ?? frame.abs_path ?? "";
      module = path.split(/[\\/]/).pop() ?? "";
    }
    return `${module}:${normalizeFunction(frame.function)}`;
  });
}

function defaultParts(event) {
  const platform = event.platform ?? "other";
  if (Array.isArray(event.exceptions) && event.exceptions.length > 0) {
    return event.exceptions.flatMap((exception) => [
      `type:${exception.type ?? ""}`,
      ...frameParts(exception.frames ?? [], platform),
    ]);
  }
  const message = event.message?.template ?? event.message?.formatted ?? "";
  return [`message:${message}`];
}

function hash(parts) {
  return createHash("sha1").update(parts.join("\n")).digest("hex");
}

export function fingerprintOf(event) {
  if (Array.isArray(event.fingerprint) && event.fingerprint.length > 0) {
    const parts = event.fingerprint.flatMap((part) =>
      part === "{{ default }}" ? defaultParts(event) : [`custom:${part}`],
    );
    return hash(parts);
  }
  return hash(defaultParts(event));
}

export function titleOf(event) {
  const exception = event.exceptions?.[0];
  if (exception) {
    return [exception.type, exception.message].filter(Boolean).join(": ");
  }
  return event.message?.formatted ?? "(no title)";
}
