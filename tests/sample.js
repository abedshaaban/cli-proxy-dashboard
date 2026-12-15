const values = [
  35, 62, 51, 39, 62, 34, 57, 78, 46, 62, 51, 61, 88, 78, 57, 72, 112, 82, 64,
  74,
];
const buckets = values.map((success, i) => ({
  time: new Date(Date.UTC(2026, 11, 15, 9, 0 + i * 10))
    .toISOString()
    .slice(11, 16),
  success,
  failed: 0,
}));
const total = values.reduce((a, b) => a + b, 0);
function sample(name, priority, short, long, reset, weekly, active) {
  const signals = {
    "Anthropic-Ratelimit-Unified-Status": active ? "allowed" : "rejected",
  };
  for (const [key, used, hours] of [
    ["5h", short, reset],
    ["7d", long, weekly],
  ]) {
    signals["Anthropic-Ratelimit-Unified-" + key + "-Reset"] = String(
      (Date.now() + hours * 3600000) / 1000,
    );
    signals["Anthropic-Ratelimit-Unified-" + key + "-Utilization"] = String(
      used / 100,
    );
  }
  return {
    name,
    email: name + "@example.com",
    provider: "claude",
    priority,
    quota: { signals },
    success: active ? 2600 : 920,
    failed: 3,
    recent_requests: active
      ? buckets
      : buckets.map((b) => ({ ...b, success: 0 })),
  };
}
const entries = ["11:58", "11:54", "11:46", "11:35", "11:31"].map(
  (stamp, i) =>
    "12:" +
    stamp +
    " | 200 | " +
    [842, 619, 1055, 23, 761][i] +
    "ms | local | " +
    (i === 3 ? 'GET "/v1/models"' : 'POST "/v1/messages"'),
);
const preview = mountMonitor(document.querySelector("#pm"), {
  logs: async () => ({ lines: entries.reverse() }),
});
const demo = {
  files: [
    sample("team", 100, 35, 45, 1.5, 31, true),
    sample("reserve", 90, 12, 78, 44, 86, false),
  ],
  strategy: "fill-first",
  connected: true,
  logging: true,
  windowLabel: "Last 3h 20m",
  host: "localhost:8317",
  version: "8.1.19",
  counts: { credentials: 2, models: 22, providerKeys: 0 },
  traffic: { total, buckets, totalFailure: 0, successRate: 100 },
  refresh: () => {},
};
preview.set(demo);
document.getElementById("pm-calendar").hidden = true;
