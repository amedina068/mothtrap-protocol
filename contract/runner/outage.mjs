// What the outage scenarios share (PROTOCOL.md, section 7, "The outage pause").
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

/** The length of the pause in the scenarios. The driver gets it as MOTHTRAP_OUTAGE_PAUSE_MS. */
export const PAUSE_MS = 2000;

/** The time that a pause can be too short in a check, for the clocks of two processes. */
const CLOCK_MS = 50;

/** The capability of a driver whose SDK sends on the app path. */
export const APP_PATH = "app_path";

export const sendsOnAppPath = (driver) => (driver.capabilities ?? []).includes(APP_PATH);

/**
 * The count of requests of one send that fails: 1 on the app path, 1 and 3
 * retries for a background sender.
 */
export const requestsOfOneFailure = (driver) => (sendsOnAppPath(driver) ? 1 : 4);

/**
 * The faults of the first send. With Retry-After: 0, a background sender
 * retries at once, so the scenario is fast. The pause must not become shorter:
 * the longer wait wins.
 */
export const failedSend = (driver) =>
  Array.from({ length: requestsOfOneFailure(driver) }, () => ({ status: 503, code: "cannot_store", retryAfter: 0 }));

/** The message texts of the items of one request. */
export const textsOf = (post) => (post.batch?.items ?? []).map((item) => item.data?.message?.formatted);

/** Each request of the list has exactly this message text. */
export function assertTexts(posts, text) {
  for (const post of posts) {
    const texts = textsOf(post);
    assert.ok(texts.length === 1 && texts[0] === text, `each request has only the message "${text}", got "${texts.join(", ")}"`);
  }
}

/** The requests have these message texts, in this order. */
export function assertSent(posts, expected, rule) {
  const sent = posts.flatMap(textsOf);
  assert.ok(isDeepStrictEqual(sent, expected), `${rule}: expected "${expected.join(", ")}", got "${sent.join(", ")}"`);
}

/** The server gave these statuses, in this order. */
export function assertStatuses(posts, expected, rule) {
  const statuses = posts.map((post) => post.status);
  assert.ok(isDeepStrictEqual(statuses, expected), `${rule}: expected ${expected.join(", ")}, got ${statuses.join(", ")}`);
}

/** The time that the app waited for the captures and the flush: 2 seconds, and a margin for a slow computer. */
export function assertAppTime(ctx) {
  const { app_ms: ms } = ctx.output;
  assert.ok(typeof ms === "number" && ms <= 2250, `one flush has one limit of 2 seconds for all its requests, but the app waited ${ms} ms`);
}

/** No request has an item that the app captured during a pause. */
export function assertNoPausedItem(ctx) {
  const paused = ctx.posts.flatMap(textsOf).filter((text) => text?.startsWith("outage paused"));
  assert.equal(paused.length, 0, `the SDK drops the items of the pause, and never sends them, got "${paused.join(", ")}"`);
}

/**
 * One answer that is not from Mothtrap starts a pause with no retry. After the
 * pause, the server is back and accepts the 3 messages.
 */
export function assertPauseThenRecovery(ctx, status) {
  assert.equal(ctx.output.ok, true, "the app works during an outage");
  assertNoPausedItem(ctx);
  assertSent(
    ctx.posts,
    ["outage first", "outage back 1", "outage back 2", "outage back 3"],
    `the answer ${status} gets no retry and starts a pause, and the SDK sends again after the pause`,
  );
  assertStatuses(ctx.posts, [status, 202, 202, 202], "the server is back after the pause");
  assertAfterPause(ctx.posts[0], ctx.posts[1]);
}

/** The request comes after the full pause that the request before it started. */
export function assertAfterPause(before, after, pauseMs = PAUSE_MS) {
  const gap = after.received_ms - before.received_ms;
  assert.ok(gap >= pauseMs - CLOCK_MS, `the next request came after ${gap} ms, but the pause is ${pauseMs} ms`);
}
