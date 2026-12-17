// Example data, used only with `--demo`.
window.kaiusapDemo = () => {
  const projects = {
    atlas: "~/Projects/atlas",
    relay: "~/Projects/relay",
    shop: "~/Projects/shop",
    homelab: "~/Projects/homelab",
    trade: "~/Projects/trade",
    ops: "~/Projects/ops",
  };
  const nodes = [
    { id: "atlas-cld", provider: "claude", project: "atlas", state: "reachable", unread: 1, name: "spec revision" },
    { id: "atlas-cld-impl", provider: "claude", project: "atlas", state: "reachable", unread: 0, name: "parser implementer" },
    { id: "atlas-cdx", provider: "codex", project: "atlas", state: "reachable", unread: 0, waiting: "approval", name: "native hook build" },
    { id: "relay-cld", provider: "claude", project: "relay", state: "reachable", unread: 0, name: "relay design" },
    { id: "shop-cld-fe", provider: "claude", project: "shop", state: "reachable", unread: 2, owes: true, name: "frontend" },
    { id: "shop-cdx-be", provider: "codex", project: "shop", state: "detached", unread: 0, name: "backend API" },
    { id: "shop-cld-qa", provider: "claude", project: "shop", state: "stored", unread: 3, reason: "no Claude process holds this session", name: "QA pass" },
    { id: "dns-cld", provider: "claude", project: "homelab", state: "reachable", unread: 0, name: "DNS failover" },
    { id: "trade-claude", provider: "claude", project: "trade", state: "reachable", unread: 0, owes: true, name: "API contract" },
    { id: "trade-codex", provider: "codex", project: "trade", state: "stored", unread: 1, reason: "the thread isn't loaded in the Codex daemon", name: "order router" },
    { id: "ops-codex", provider: "codex", project: "ops", state: "reachable", unread: 0, name: "deploy scripts" },
  ];
  // When each session started, in hours before the page opened (kaiusap doesn't report it for sessions yet).
  const began = { "atlas-cld": 30, "atlas-cld-impl": 26, "atlas-cdx": 5, "relay-cld": 72, "shop-cld-fe": 3, "shop-cdx-be": 50,
    "shop-cld-qa": 120, "dns-cld": 240, "trade-claude": 8, "trade-codex": 9, "ops-codex": 400 };
  for (const n of nodes) n.started_at = new Date(Date.now() - began[n.id] * 3600000).toISOString();
  // The processes running some of the sessions, in the shape of kaiusap's `surfaces`, started `h` hours before the page
  // opened; the rest have none listed, as with an older kaiusap. Each surface's tmux_pane and host are its own: an app
  // still running a session last started in a terminal gives an app surface while the row's hosts is empty (trade-claude).
  // relay's tmux session has a terminal attached, so the map offers its button and not its attach line; atlas-impl's
  // has none, so the map offers only its attach line.
  const pane = { tmux_session: "relay", attached: true, trusted: true };
  const implPane = { tmux_session: "atlas-impl", attached: false, trusted: true };
  const claudeApp = { kind: "app", app_id: "com.anthropic.claudefordesktop", name: "Claude", link: null, link_opens: null };
  const dnsId = "7c1e4b9a-52d3-4f60-8a1e-3b9d2c6f0e47";
  const surfaces = {
    "atlas-cld": [{ kind: "terminal", pid: 41207, h: 29, tty: "/dev/ttys003" }],
    "atlas-cld-impl": [{ kind: "terminal", pid: 39542, h: 25, tty: "/dev/ttys005", tmux_pane: implPane, command: "tmux -L default attach -t '=atlas-impl'" }],
    "relay-cld": [{ kind: "terminal", pid: 38114, h: 70, tty: "/dev/ttys001", tmux_pane: pane, command: "tmux -L default attach -t '=relay'" }],
    "shop-cld-fe": [{ kind: "terminal", pid: 52990, h: 0.5, tty: "/dev/ttys007" }, { kind: "app", pid: 51873, h: 2.5, host: claudeApp }],
    "dns-cld": [{ kind: "background", pid: 30455, h: 200, command: `claude attach ${dnsId}` }],
    "trade-claude": [{ kind: "app", pid: 60218, h: 7, host: claudeApp }, { kind: "terminal", pid: 61733, h: 1, tty: "/dev/ttys009" }],
  };
  const stamp = h => new Date(Date.now() - h * 3600000).toISOString().replace(/\.\d+Z$/, "Z");
  for (const n of nodes) {
    const list = surfaces[n.id];
    if (!list) continue;
    n.surfaces = list.map(({ h, ...s }) => ({ tty: null, tmux_pane: null, host: null, command: null, ...s, process_started_at: stamp(h) }));
    if (n.id === "relay-cld") n.tmux_panes = [pane];
    if (n.id === "atlas-cld-impl") Object.assign(n, { state: "detached", tmux_panes: [implPane] });
    if (n.id === "shop-cld-fe") n.hosts = [claudeApp];
    if (n.id === "trade-claude") n.hosts = [];
    if (n.id === "dns-cld") n.session_id = dnsId;
  }
  // A session nothing has open, which the Claude desktop app started once: kaiusap lists no surfaces ([], not null),
  // gives the resume line, and offers the app too, with its link back to the session (pid null: nothing runs it).
  const qa = nodes.find(n => n.id === "shop-cld-qa"), qaId = "3f8a1d27-6b4e-4c09-9e5a-71d2b0c4e8f6";
  Object.assign(qa, { session_id: qaId, where: "not_running", surfaces: [], command: `cd ${projects.shop} && claude --resume ${qaId}`, note: "Open in the Claude desktop app",
    open_in_app: { ...claudeApp, link: `claude://code/continue?session=local_9b2e6f14&source=desktop_action`, link_opens: "session" } });
  const links = [
    { source: "atlas-cld", target: "relay-cld", count: 6, last: 4, open: null },
    { source: "relay-cld", target: "atlas-cld-impl", count: 9, last: 1460, open: null },
    { source: "atlas-cld", target: "atlas-cdx", count: 3, last: 22, open: null },
    { source: "dns-cld", target: "relay-cld", count: 2, last: 1050, open: null },
    { source: "shop-cdx-be", target: "shop-cld-fe", count: 14, last: 9, open: "shop-cld-fe" },
    { source: "shop-cld-fe", target: "shop-cld-qa", count: 4, last: 95, open: null },
    { source: "trade-codex", target: "trade-claude", count: 5, last: 31, open: "trade-claude" },
    { source: "trade-claude", target: "ops-codex", count: 2, last: 2880, open: null },
    { source: "ops-codex", target: "dns-cld", count: 1, last: 4300, open: null },
  ];
  const subjects = [
    "Review the API contract", "Confirm the error codes", "Schema for /orders", "Re: rate limit headers",
    "Which branch has the fix", "Failing test in checkout", "Draft spec change for review", "Re: wake rule",
    "Smoke test results", "Rename the env var", "Can you run the migration dry run", "Re: pagination cursor",
  ];
  const msgStates = ["answered", "read, not answered", "unread", "answered", "answered", "stored, not read"];
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const l of links) {
    l.messages = [];
    for (let i = 0; i < l.count; i++) {
      const fwd = rand() > 0.45;
      l.messages.push({
        from: fwd ? l.source : l.target, to: fwd ? l.target : l.source,
        subject: subjects[Math.floor(rand() * subjects.length)],
        ago: l.last + Math.floor(i * (20 + rand() * 90)),
        state: i === 0 && l.open ? "read, not answered" : msgStates[Math.floor(rand() * msgStates.length)],
      });
    }
    if (l.open) { const m = l.messages[0]; m.to = l.open; m.from = l.open === l.source ? l.target : l.source; m.replyNeeded = true; }
  }
  nodes.forEach(n => {
    n.dir = projects[n.project];
    n.groupLabel = n.project;
    n.named = true;
    n.demo = true;
  });
  // Turns that come and go, so the running ring and the waves show: each session starts its first turn `at` seconds
  // in, runs `on` seconds, rests `off` seconds, and repeats. Uneven, so the three are never in step.
  const turns = [
    { id: "atlas-cld-impl", at: 0, on: 11, off: 4 },
    { id: "relay-cld", at: 3.4, on: 8, off: 5 },
    { id: "dns-cld", at: 6.7, on: 6, off: 7 },
  ];
  // Spawned agents, in the shape of their rows in `kaiusap sessions --json`. `from` and `to` are seconds after the page
  // opened (negative: before it); no `to` means still running. With `again`, one starts anew that many seconds after
  // it ends, or with `same` the same one is given more work. `end` is how it ended; without it, kaiusap can't say. At most the 10 newest per session, as kaiusap lists them.
  const agents = [
    { by: "shop-cld-fe", id: "a1", kind: "Explore", label: "Find the checkout fixtures", from: -70, to: 16, again: 9, end: "completed" },
    { by: "shop-cld-fe", id: "a2", kind: "general-purpose", label: "Run the checkout tests", from: -190 },
    { by: "shop-cld-fe/a2", id: "a3", kind: "Explore", label: "Trace the failing assertion", from: -40 },
    { by: "shop-cld-fe", id: "a4", kind: "Plan", label: "Plan the form refactor", from: -900, to: -610, end: "completed" },
    { by: "shop-cld-fe", id: "a5", kind: "general-purpose", label: "Upgrade the form library", from: -1500, to: -1380, end: "failed" },
    { by: "shop-cld-fe", id: "a6", kind: "Explore", label: "Search the old design notes", from: -1700, to: -1640, end: "stopped" },
    { by: "atlas-cdx", id: "b1", kind: "worker", label: "Build the native hook", from: -300, state: "blocked", waiting_on: ["approval"] },
    { by: "atlas-cdx", id: "b2", kind: "explorer", label: "Read the hook docs", from: -120, to: 12, again: 8, same: true, end: "completed" },
    { by: "trade-claude", id: "c1", kind: "general-purpose", label: "Compare the two schemas", from: -420, state: "error" },
    { by: "trade-claude", id: "c2", kind: "Explore", label: "List the contract's callers", from: -95 },
    { by: "trade-claude", id: "c3", kind: "general-purpose", label: "Draft the changelog", from: -600, state: "idle" },
    ...["lexer", "parser", "printer", "errors", "spans", "fixtures", "docs", "fuzzing"].map((w, i) => (
      { by: "atlas-cld-impl", id: `d${i}`, kind: "general-purpose", label: `Port the ${w} module`, from: -30 - i * 25, ...(i === 2 && { to: 22, again: 14 }) })),
    { by: "ops-codex", id: "f1", kind: "worker", label: "Split up the deploy checks", from: -200 },
    { by: "ops-codex/f1", id: "f2", kind: "worker", label: "Restart the staging service", from: -60, state: "blocked", waiting_on: ["approval"] },
    { by: "relay-cld", id: "e1", kind: "Explore", label: "Survey retry libraries", from: -2400, to: -2160 },
  ];
  const spawned = (start, now) => {
    const at = s => new Date(start + s * 1000).toISOString(), t = (now - start) / 1000, rows = [];
    for (const a of agents) {
      const parent = a.by.split("/")[0], provider = nodes.find(n => n.id === parent).provider;
      const row = (k, from, to) => rows.push({ session_key: `${parent}/${a.id}${k ? "." + k : ""}`, provider, spawned_by: a.by, kind: a.kind, label: a.label,
        started_at: at(from), ended_at: to != null && to <= t ? at(to) : null,
        end_status: to != null && to <= t ? a.end || null : null,
        activity: to != null && to <= t ? null : { state: a.state || "working", waiting_on: a.waiting_on || [] } });
      if (a.same) { // ends at `to`, works again `again` s later for 20 s, and so on
        const into = t - a.to, cycle = a.again + 20, at0 = a.to + Math.floor(into / cycle) * cycle;
        row(0, a.from, into < 0 || into % cycle >= a.again ? null : at0);
        continue;
      }
      row(0, a.from, a.to);
      if (a.again) for (let k = 1, from = a.to + a.again; from <= t; k++, from += 20 + a.again) row(k, from, from + 20);
    }
    const kept = new Map();
    return rows.sort((x, y) => y.started_at < x.started_at ? -1 : 1).filter(x => {
      const p = x.session_key.split("/")[0], n = (kept.get(p) || 0) + 1;
      return kept.set(p, n) && (n <= 10 || !x.ended_at);
    });
  };
  return { nodes, links, subjects, turns, spawned };
};
