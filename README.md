<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/kaiusap-icon-dark.svg">
  <img src="docs/assets/kaiusap-icon.svg" width="96" alt="kAIusap icon">
</picture>

# kAIusap map

The kAIusap map shows, in a browser, your kAIusap sessions:

- which are running
- which repository each is working in
- which are talking to each other
- which owe a reply
- which are waiting on you

Each session is a circle, and the messages between two sessions are a line between them. From the map, you can get back to any session in a click: its terminal, or the Claude desktop app it runs in.

I built the map because I found that once more than a few sessions were talking to each other or working on coordinated tasks, it became hard to keep track of who was doing what. I also work across tmux and several terminal windows (most often Ghostty), each split into panes, so finding the right session meant tabbing through a sea of windows. I wanted one place to see them and their relationships, and to be able to bring the one I needed to the front. The map does this.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/map-flow-dark.gif">
  <img src="docs/assets/map-flow.gif" alt="Above, the map as three sessions, in Claude Code, Codex, and OpenCode, work one change through kAIusap: each message travels along its line, the recipient wakes, and the reply owed hooks back until it's answered. Below, the same three sessions in their terminals, working the change in five steps">
</picture>

*Illustration: You ask backend-eng to have frontend-dev make a change, and to coordinate testing with qa-tester. frontend-dev makes the change, runs the unit tests, and asks qa-tester to run the integration tests. Every message goes through kAIusap until backend-eng reports both sets of test results back to you. The map, above, shows each message as it happens in the terminals below.*

The map only reads from kAIusap. It never reads the harnesses or sessions directly. It never sends or replies to messages, or marks them as read. kAIusap itself works the same with or without the map.

## Works with

|  | macOS | Linux, including WSL | Windows |
| --- | --- | --- | --- |
| The map, in a browser | ✓ | untested | ✓ |
| Sessions of every harness kAIusap supports for the platform | ✓ | untested | ✓ |
| **Show in terminal** (Ghostty, Terminal.app) | ✓ | not yet supported | not yet supported |
| **Show in Claude** (the Claude desktop app) | ✓ | no desktop app | untested |
| Opening the map from your other devices | ✓ | untested | untested |

> **Windows:** `kaiusap-map start`, `stop` and `status` don't work on Windows yet. Run `kaiusap-map --open` in a terminal instead; Ctrl-C stops it.

## Requirements

|  | macOS | Linux, including WSL | Windows |
| --- | --- | --- | --- |
| [kAIusap](https://github.com/mkiiim/kaiusap) 0.7.0 or later | ✓ | ✓ | ✓ |
| Python 3.12 or later | ✓ | ✓ | ✓ |
| `uv` | ✓ | ✓ | ✓ |
| Tailscale, to open the map from your other devices | optional | optional | optional |

## Install

Get the code:

```sh
git clone https://github.com/mkiiim/kaiusap-map.git
cd kaiusap-map
```

Then install:

```sh
uv tool install .
```

This puts the `kaiusap-map` command beside `kaiusap` in `~/.local/bin`, in its own environment, with nothing else to install. Check it with `kaiusap-map --version`.

## Upgrade

```sh
git pull
uv tool install --reinstall .
```

If the map is running, restart it to load the new version: `kaiusap-map stop`, then `kaiusap-map start`.

## Uninstall

```sh
kaiusap-map stop
uv tool uninstall kaiusap-map
```

This leaves `~/.local/state/kaiusap-map/`, which holds only the background server's pid and log and your saved layouts, and your settings file, `~/.config/kaiusap-map/settings.toml`, for you to delete.

## Run the map

```sh
kaiusap-map start --open
```

This starts the map in the background and opens it in your browser at `http://127.0.0.1:8765/`. It keeps running after you close the terminal, but not after you log out or restart.

```sh
kaiusap-map status    # is it running, and where
kaiusap-map stop
kaiusap-map --open    # or run it in the foreground, until Ctrl-C
```

- `--port <n>` serves on another port (the default is 8765).
- `--tailnet` also serves it to your other devices, over Tailscale (below).

### From your phone or another device

The map has no login, so it only accepts connections from the machine it runs on, never from other devices on your local network. To open it from another device, such as your phone, use the Tailscale option:

```sh
kaiusap-map start --tailnet
```

`start` prints the address to open, such as `http://<mac>.<tailnet>.ts.net:8765/`. Only devices signed in to your tailnet can reach it, and Tailscale encrypts the traffic. To limit it to, say, your phone, add a Tailscale access rule for the port on the machine where `kaiusap-map` runs. **Show in terminal** and **Show in Claude** bring windows forward on the machine where the session runs, not on the device on which you're viewing the map.

If Tailscale's address changes, restart the map.

## Using the map

### Read it

- **A circle is a session.** Its colour is the harness (Claude Code, Codex, OpenCode), and its logo is the provider of the model that wrote its last reply. Its handle sits below it (or its name, when it has no handle).
- **Rings and badges** show whether a message will wake it, how many messages it hasn't read, and when it's waiting on you (a "!"). A grey ring pulsing outward means it's busy with a turn.
- **A line is message traffic** between two sessions: thicker is busier, darker is more recent, and the arrowhead points to the session that got the last message.
- **A hook on a line is a reply owed.** Blue dashes run toward the session that owes the reply, and an arrow points back at the one waiting for it.
- **A shaded island** groups sessions in the same repository.

The **Key** button, at the end of the zoom bar, explains every mark, as does the Key section below. The dot by the search box shows whether the map is live.

### Find a session

- Click a circle to open its panel.
- Press `/` to search by handle, name, session id, repository or folder. Search also finds messages by their subject or the start of their text (three letters or more); picking one opens that conversation.
- The sessions pane on the left lists every session by repository, with its spawned agents under it (more under The sessions pane).
- Drag across empty space to select several sessions. Cmd or Ctrl adds to the selection.

### The sessions pane

The pane on the left, headed **This machine**, lists your sessions as a tree: each repository, its sessions, and the agents each session has spawned.

- At the top: how many named sessions you have and in how many repositories, and four cards counting sessions that are reachable, have unread messages, owe a reply, or have no handle. Click a card to step through those sessions on the map one at a time. Click the funnel beside its number to list only those sessions in the tree; the other cards grey out until you click it again.
- Sort by when sessions were last active, by name, by harness, or by when they started (once kAIusap reports it). Sorting happens within each repository, and repositories follow their sessions. The ⇅ button after the sort reverses the order, for sessions and repositories alike; its title says which way the list runs. Rows slide to their new places as the order changes.
- Open or close a repository or a session's agents with its arrow, or every repository at once with the button beside the sort. Option-click a repository's arrow to open or close it with all its sessions' agents, or the button to open the whole tree; * opens every row at the level of the one in focus. The pane's heading, its counts and cards, this button and the sort stay at the top of the pane while the tree scrolls under them. A closed row still shows what needs you below it: a "!", an error, unread messages, or a reply owed.
- A session busy with a turn has two thin grey rings pulsing from its dot, in step with its ring on the map (one still ring if your system reduces motion).
- Each session's row ends with its way back: **Show in terminal** or **Show in Claude** when its window can come forward, else a button that copies its command.
- Click a session to select it on the map, or an agent to find it in its session's panel. Selecting a circle highlights its row, and hovering a row lights its circle. The arrow keys move through the tree and open and close rows.
- The pane shows the sessions the map shows: **Last active** and **Unnamed sessions** apply to both, and to its counts and cards. At its foot: how many sessions those settings hide, how many messages and conversations there are, and when the map last updated.

Collapse the pane with the arrow on its edge, or drag the edge to change its width. On a phone, the pane is part of the bottom sheet (see below).

### The side panel

The panel on the right shows what you've selected. With nothing selected, it shows a session card with empty fields.

**A session's panel**, when you select its circle, is about that one session:

- Its status, such as idle, turn running, or what it's waiting for, and a **Show in terminal** button when its window can come forward (Show in Claude for a session in the Claude desktop app).
- How to get back to it: its command, with a copy button. When kAIusap lists where the session is open (each terminal, tmux session or Claude desktop app running it), a button for each takes the command's place and brings that one forward: its tmux session, its Terminal.app tab or Ghostty split, or the Claude app on the session (if it has closed since the map last updated, the button says it's no longer open there). One running in the background, or in a tmux session no terminal is attached to, has no window to bring forward, so it's named but isn't a button: the command that attaches to it, with a copy button, is all the map offers for it, when kAIusap gives one; one in a tmux session a terminal is attached to has its button and no attach command (when kAIusap can't tell, it has both). When nothing has the session open, its command is there with an **Open in Claude** button beside it if the Claude desktop app started it at least once: the button reopens it in the app (as do the session's row button and right-click menu), and the command reopens it in a terminal.
- Its handle, name, folder, where it runs (in tmux, outside tmux, or in an app such as Claude), unread count, and whether it owes a reply.
- Its session, with a button that copies the session id.
- The harness and version it's running, and how much of its context it has used.
- Any handles it held before, under **Formerly**.
- The agents it has spawned, such as subagents: what each is doing, or how it ended, in a list that opens and closes. On the map, those still under way are small moons circling the session. Needs kAIusap 0.6.0 or later, and OpenCode 2 isn't covered.
- Its **Conversations**, each opening in place to show its threads.

Collapse the panel when you don't need it, or drag its edge to change its size.

On a wide screen, both panes float over the map, which runs on underneath them. By default they're see-through, so the map shows through, blurred; **Panes** in the menu (☰) makes them Opaque, Light or Strong. Fitting and centring keep to the part of the map between them.

On a phone, the side panel and the sessions pane share one sheet at the bottom of the screen. With nothing selected, the sheet shows the sessions. Tapping a session opens its details, and the sessions fold to one line saying how many there are and what needs you, such as "11 sessions · 1 waiting · 2 unread". Tap that line to go back to them; your place in the list is kept. Rows and their buttons are sized for fingers.

### Arrange it

- Drag a circle, or a selected group, to move it; conversation partners follow, and where you drop it, it stays. Double-click to let it go again.
- **Pin**, **Unpin** and **Tidy** (P, U, T) act on the selection, or on everything when nothing is selected.
- To move the map, drag with two fingers on a trackpad, with the mouse wheel pressed, or with Space or Shift held. Pinch or roll the wheel to zoom. If scrolling does the wrong one, set **Scrolling** in the menu (☰). The zoom bar can also centre the selection or fit everything in view.

Your layout is kept by the map, so it's still there after a refresh or a restart, and every map you open shows the same one. Phones have a layout of their own, since a phone's screen is a different shape. When you pin, move or unpin a pinned circle, the change follows in your other open maps. The zoom is kept in each browser.

### Get back to a session

A session's panel always shows how to get back to it, as a button that brings it forward or a command with a copy button, and keeps that, with the session's name and status, in view while its details scroll: usually a `tmux attach` for a tmux session no terminal shows, or a resume command for a session that isn't running. **Show in terminal**, on macOS only for now, brings the session's window to the front. It works for sessions in tmux shown in Ghostty (1.3 or later) or Terminal.app, and for sessions outside tmux in Ghostty. macOS asks you to let the map control Ghostty or Terminal on first run.

**Show in Claude**, on macOS, does the same for a session in the Claude desktop app: it opens the app on that session, and if the session has ended, the app reopens it. The app ignores the request for a session you've archived. With several Claude windows open, it switches the main window to the session. Opening a session in the Claude app (Show in Claude and Open in Claude) is built for Windows too, but hasn't yet been tried on a real Windows machine. Show in terminal doesn't work on Windows yet: a session's terminals are listed, greyed out, and you switch to them yourself.

Right-clicking a circle also offers Show in terminal or Show in Claude when its window can come forward (one item for each place it's open, when kAIusap lists them), or else the Copy command option; a session nothing has open that the Claude app can reopen gets Open in Claude and Copy command both.

### Read conversations

Click a line, or a conversation in a session's panel, to see its messages grouped into threads. Each message shows only its first two lines. Click a message in a session's panel to light its line on the map; the session stays selected. Opening a message does not mark it as read: tell its recipient to read its messages, as you would without the map.

### On a mobile browser

The panel and the Key open as sheets from the bottom of the screen, one at a time.

The menu (☰) shows or hides sessions with no handle, sets what scrolling does (not on touch screens), switches between light, dark and system mode, sets **Panes** to Opaque, Light or Strong, and turns on **Waves**: ripples (Water) or rings (Rings) spreading across the sea from every session with a turn running. Waves are off unless you choose them, and always off when your system asks for reduced motion. Its last line shows the versions and commits of the map and of kAIusap. If the map is upgraded while a page is open, the page says so and offers to reload. The clock beside the zoom controls filters by when sessions were last active: the last 24 hours, 3 days, week or month. The sessions pane has the same clock beside its collapse button; both open the same choices. A session's last activity is its last reply or its newest message. Sessions that are running, owe a reply or have unread mail always show. With their direct connections also shows every session that has talked to one in the range, and that conversation, however old. While a range is set both clocks are lit, and the one beside the zoom controls names the range; search still finds the hidden sessions.

## Key

The map's **Key** button shows these same marks. The meanings here are the Key's own words.

**Sessions**

|  | On the map | Meaning |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/claude-session-dark.svg"><img src="docs/key/claude-session-light.svg" alt="Claude session"></picture> | Clay circle with the Anthropic logo | Claude session |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/codex-session-dark.svg"><img src="docs/key/codex-session-light.svg" alt="Codex session"></picture> | Graphite circle with the OpenAI logo | Codex session |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/opencode-session-dark.svg"><img src="docs/key/opencode-session-light.svg" alt="OpenCode session"></picture> | Plum circle with the OpenCode logo | OpenCode session |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/opencode-2-session-dark.svg"><img src="docs/key/opencode-2-session-light.svg" alt="OpenCode 2 session"></picture> | Aubergine circle with the OpenCode logo | OpenCode 2 session |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/open-session-with-no-handle-dark.svg"><img src="docs/key/open-session-with-no-handle-light.svg" alt="Open session with no handle"></picture> | Small faded circle with a dotted edge | Open session with no handle |

Colour is the harness. Logo is the model provider.

**Reaching a session**

|  | On the map | Meaning |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/reachable-dark.svg"><img src="docs/key/reachable-light.svg" alt="Reachable"></picture> | Green ring | Reachable: message will awaken |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/detached-tmux-session-dark.svg"><img src="docs/key/detached-tmux-session-light.svg" alt="Detached tmux session"></picture> | Dashed grey ring | Detached tmux session |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/not-reachable-dark.svg"><img src="docs/key/not-reachable-light.svg" alt="Not reachable"></picture> | Faded circle, no ring | Not reachable: messages will be stored |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/released-handle-dark.svg"><img src="docs/key/released-handle-light.svg" alt="Released handle"></picture> | Dashed outline, no fill | Released handle: past messages only |

**What needs you**

|  | On the map | Meaning |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/turn-waiting-on-your-approval-or-input-dark.svg"><img src="docs/key/turn-waiting-on-your-approval-or-input-light.svg" alt="Turn waiting"></picture> | Yellow badge with "!" | Turn waiting on your approval or input |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/turn-running-dark.svg"><img src="docs/key/turn-running-light.svg" alt="Turn running"></picture> | Grey ring pulsing outward (or three still dots under the name if your system is set to reduce motion) | Turn running |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/spawned-agent-dark.svg"><img src="docs/key/spawned-agent-light.svg" alt="Spawned agent"></picture> | Small circle orbiting a session | Spawned agent: a moon of its session, moving while it runs |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/stopped-moon-dark.svg"><img src="docs/key/stopped-moon-light.svg" alt="Stopped moon"></picture> | Small circle that has stopped, with "!" or "×" | Stopped moon: waiting on you (!) or an error (×) |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/unread-messages-waiting-for-that-session-dark.svg"><img src="docs/key/unread-messages-waiting-for-that-session-light.svg" alt="Unread messages"></picture> | Blue badge with a number | Unread messages waiting for that session |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/reply-owed-dark.svg"><img src="docs/key/reply-owed-light.svg" alt="Reply owed"></picture> | Blue dashes beside a line, hooking back to an arrowhead | Reply owed: runs to the session that owes, then hooks back towards the asker |

**Lines and layout**

|  | On the map | Meaning |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/message-traffic-dark.svg"><img src="docs/key/message-traffic-light.svg" alt="Message traffic"></picture> | Grey line | Message traffic; thicker is more busy, darker is more recent, arrowhead shows last direction |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/blue-dark.svg"><img src="docs/key/blue-light.svg" alt="Blue line"></picture> | Blue line | Blue: messaging in the last hour |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/shaded-island-dark.svg"><img src="docs/key/shaded-island-light.svg" alt="Shaded island"></picture> | Shaded rounded area | Shaded island: sessions in the same repository |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/key/pinned-where-you-dropped-it-dark.svg"><img src="docs/key/pinned-where-you-dropped-it-light.svg" alt="Pinned"></picture> | Small dark dot at a circle's top left | Pinned where you dropped it; double-click to release |

## Settings file

The map reads its settings from `~/.config/kaiusap-map/settings.toml` (or `$XDG_CONFIG_HOME/kaiusap-map/settings.toml`). If there's none when the map starts, it creates one listing its built-in values, commented out. To change a value, remove the `#` in front of it and of its table's header. Values left commented out follow the map's built-in ones, which can change in an update. A file an older map created that you never edited is replaced the same way. Today it holds only the tuning of the ocean waves visualizer (**Waves** in the menu).

```toml
[waves]
tuning = true     # shows the tuning sliders under Waves in the menu

[waves.rings.dark]
every = 0.9       # seconds between waves
speed = 45        # map px a second
fade = 125        # map px a wave travels before it's gone
strength = 0.36
```

There are four tables, one for each look in each theme: `[waves.water.light]`, `[waves.water.dark]`, `[waves.rings.light]` and `[waves.rings.dark]`. Missing or improperly formed values are defaulted; server's log will note what's ignored. Changes are picked up on reload/refresh of the map.

With `tuning = true`, moving a slider saves its value to this file straight away. The map rewrites the whole file when it does, so comments you added are lost. With `tuning = false`, the sliders are hidden and values aren't written.

## What the map reads

The map runs only `kaiusap who`, `kaiusap sessions` and `kaiusap messages --preview`, and only while a map page is open and visible. It never reads `~/.kaiusap/` directly, and never runs `kaiusap read`, so it marks nothing as read.

It listens only on this computer (`127.0.0.1`), plus your Tailscale address with `--tailnet`, and has no login. So anything that can reach that port can see your sessions and the start of each message: other accounts on this computer and, with `--tailnet`, every device on your tailnet.

The map writes `~/.local/state/kaiusap-map/layouts.json`, which holds where your circles sit and which are pinned. Like Show in terminal, saving a layout is open to anything that can reach the port. While the settings file says `tuning = true`, the wave sliders write to the settings file too, and that is also open to anything that can reach the port.

The map is read-only towards kAIusap on purpose. Sending, replying, marking messages moot, or changing handles from the map would need a new contract with kAIusap, and a much harder look at safety and security, since the map has no login.

## Development

From a clone, the map runs without installing, with only Python 3.12 or later and `kaiusap` on the PATH. It takes the same commands:

```sh
python3 server/kaiusap_map.py start --open
```

The server is `server/kaiusap_map.py`, and the page is in `web/`. d3 and the IBM Plex fonts are included, so the map works without an internet connection.

## License

Apache-2.0. Copyright 2026 Mark Emila. See `LICENSE` and `NOTICE`, which also covers the included d3 (ISC) and IBM Plex (SIL OFL 1.1).
