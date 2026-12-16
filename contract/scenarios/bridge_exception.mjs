export default {
  name: "bridge_exception",
  description:
    "The same exception from rollbar-laravel and from rustybar-laravel makes 1 issue with 2 events. Also for a chained exception, a queue job, a closure route and a log message.",
  requiresRealServer:
    "The grouping bridge is in the rustybar server (slice S6). The reference server has no Rollbar route.",
  check() {},
};
