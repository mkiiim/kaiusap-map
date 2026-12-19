(() => {
// ---------- state ----------
// nodes: {id, provider, project (group key), groupLabel, state, unread, name, reason, waiting, owes, moons, named, dir, r, ...}
let nodes = [], links = [], byId = new Map();
var treeReady = false; // the sessions pane (below) is set up
let demo = false, subjects = [], liveMessages = [], seenIds = null;
// A message picked in a session panel's open conversation, {k: link key, id}: its line is lit on the map while
// the session stays selected. Cleared by picking it again, closing its conversation, or selecting something else.
let traced = null;
// Why the server can't bring terminal windows forward on its machine (no focus backend, as on Linux, or none for
// terminals, as on Windows), or null when it can.
let noFocus = null;
// Why it can't open a session in its desktop app (as on Linux), or null when it can; and whether it opens the app by
// its claude:// link alone, with no bundle id (Windows). An older server sends neither: then the app goes as the terminals do.
let noApp = null, appByLink = false;
let lastUpdate = null, lastError = null;

// ---------- helpers ----------
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const ago = m => m < 1 ? "just now" : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const tms = t => Date.parse(String(t).replace(/(\.\d{3})\d+/, "$1")); // microseconds -> ms precision
const nid = x => x?.id ?? x;
let seed = 11;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function degreeCount(id) { return links.filter(l => (l.source.id ?? l.source) === id || (l.target.id ?? l.target) === id).reduce((a, l) => a + l.count, 0) / 3; }
function radius(n) { return n.named ? 15 + Math.min(8, degreeCount(n.id) * 1.4) : 10; }
// The room a session's moons take beyond its ring, or 0. It's kept for ROOM_FOR ms after its last agent ends, so its
// name and island don't jump each time one ends and another starts; kaiusap goes on listing agents that ended long ago.
const ROOM_FOR = 10 * 60000;
const orbitRoom = n => opts.spawned && n.moons?.some(a => !a.ended_at || kidNeeding(a) || Date.now() - tms(a.ended_at) < ROOM_FOR) ? 13 : 0;
function groupLabel(p) { return byId.size ? (nodes.find(n => n.project === p)?.groupLabel ?? p) : p; }

// Model makers' marks, keyed by kaiusap's maker names (kaiusap-DS "SESSION MAP — marks", circle fill row),
// noted at their source as:
// vendor marks, taken from anthropic.com and openai.com; both use
// currentColor so they inherit the row's text colour
// OpenCode's is kaiusap-DS assets/brand/provider-opencode.svg, its path unchanged;
// x and y are its viewBox origin.
// Google's is kaiusap-DS assets/brand/maker-gemini.svg, its path unchanged.
// Use them unmodified and in one colour, only to identify the provider, and only on this local map.
const MARKS = {
  anthropic: { label: "Anthropic", w: 35, h: 24, paths: '<path d="M24.5475 0H19.3384L28.8374 24H34.0465L24.5475 0Z" fill="currentColor"/><path d="M9.49897 0L0 24H5.31125L7.25395 18.96H17.1914L19.1341 24H24.4454L14.9464 0H9.49897ZM8.97193 14.5029L12.2227 6.06857L15.4735 14.5029H8.97193Z" fill="currentColor"/>' },
  openai: { label: "OpenAI", w: 41, h: 41, paths: '<path d="M37.5324 16.8707C37.9808 15.5241 38.1363 14.0974 37.9886 12.6859C37.8409 11.2744 37.3934 9.91076 36.676 8.68622C35.6126 6.83404 33.9882 5.3676 32.0373 4.4985C30.0864 3.62941 27.9098 3.40259 25.8215 3.85078C24.8796 2.7893 23.7219 1.94125 22.4257 1.36341C21.1295 0.785575 19.7249 0.491269 18.3058 0.500197C16.1708 0.495044 14.0893 1.16803 12.3614 2.42214C10.6335 3.67624 9.34853 5.44666 8.6917 7.47815C7.30085 7.76286 5.98686 8.3414 4.8377 9.17505C3.68854 10.0087 2.73073 11.0782 2.02839 12.312C0.956464 14.1591 0.498905 16.2988 0.721698 18.4228C0.944492 20.5467 1.83612 22.5449 3.268 24.1293C2.81966 25.4759 2.66413 26.9026 2.81182 28.3141C2.95951 29.7256 3.40701 31.0892 4.12437 32.3138C5.18791 34.1659 6.8123 35.6322 8.76321 36.5013C10.7141 37.3704 12.8907 37.5973 14.9789 37.1492C15.9208 38.2107 17.0786 39.0587 18.3747 39.6366C19.6709 40.2144 21.0755 40.5087 22.4946 40.4998C24.6307 40.5054 26.7133 39.8321 28.4418 38.5772C30.1704 37.3223 31.4556 35.5506 32.1119 33.5179C33.5027 33.2332 34.8167 32.6547 35.9659 31.821C37.115 30.9874 38.0728 29.9178 38.7752 28.684C39.8458 26.8371 40.3023 24.6979 40.0789 22.5748C39.8556 20.4517 38.9639 18.4544 37.5324 16.8707ZM22.4978 37.8849C20.7443 37.8874 19.0459 37.2733 17.6994 36.1501C17.7601 36.117 17.8666 36.0586 17.936 36.0161L25.9004 31.4156C26.1003 31.3019 26.2663 31.137 26.3813 30.9378C26.4964 30.7386 26.5563 30.5124 26.5549 30.2825V19.0542L29.9213 20.998C29.9389 21.0068 29.9541 21.0198 29.9656 21.0359C29.977 21.052 29.9842 21.0707 29.9867 21.0902V30.3889C29.9842 32.375 29.1946 34.2791 27.7909 35.6841C26.3872 37.0892 24.4838 37.8806 22.4978 37.8849ZM6.39227 31.0064C5.51397 29.4888 5.19742 27.7107 5.49804 25.9832C5.55718 26.0187 5.66048 26.0818 5.73461 26.1244L13.699 30.7248C13.8975 30.8408 14.1233 30.902 14.3532 30.902C14.583 30.902 14.8088 30.8408 15.0073 30.7248L24.731 25.1103V28.9979C24.7321 29.0177 24.7283 29.0376 24.7199 29.0556C24.7115 29.0736 24.6988 29.0893 24.6829 29.1012L16.6317 33.7497C14.9096 34.7416 12.8643 35.0097 10.9447 34.4954C9.02506 33.9811 7.38785 32.7263 6.39227 31.0064ZM4.29707 13.6194C5.17156 12.0998 6.55279 10.9364 8.19885 10.3327C8.19885 10.4013 8.19491 10.5228 8.19491 10.6071V19.808C8.19351 20.0378 8.25334 20.2638 8.36823 20.4629C8.48312 20.6619 8.64893 20.8267 8.84863 20.9404L18.5723 26.5542L15.206 28.4979C15.1894 28.5089 15.1703 28.5155 15.1505 28.5173C15.1307 28.5191 15.1107 28.516 15.0924 28.5082L7.04046 23.8557C5.32135 22.8601 4.06716 21.2235 3.55289 19.3046C3.03862 17.3858 3.30624 15.3413 4.29707 13.6194ZM31.955 20.0556L22.2312 14.4411L25.5976 12.4981C25.6142 12.4872 25.6333 12.4805 25.6531 12.4787C25.6729 12.4769 25.6928 12.4801 25.7111 12.4879L33.7631 17.1364C34.9967 17.849 36.0017 18.8982 36.6606 20.1613C37.3194 21.4244 37.6047 22.849 37.4832 24.2684C37.3617 25.6878 36.8382 27.0432 35.9743 28.1759C35.1103 29.3086 33.9415 30.1717 32.6047 30.6641C32.6047 30.5947 32.6047 30.4733 32.6047 30.3889V21.188C32.6066 20.9586 32.5474 20.7328 32.4332 20.5338C32.319 20.3348 32.154 20.1698 31.955 20.0556ZM35.3055 15.0128C35.2464 14.9765 35.1431 14.9142 35.069 14.8717L27.1045 10.2712C26.906 10.1554 26.6803 10.0943 26.4504 10.0943C26.2206 10.0943 25.9948 10.1554 25.7963 10.2712L16.0726 15.8858V11.9982C16.0715 11.9783 16.0753 11.9585 16.0837 11.9405C16.0921 11.9225 16.1048 11.9068 16.1207 11.8949L24.1719 7.25025C25.4053 6.53903 26.8158 6.19376 28.2383 6.25482C29.6608 6.31589 31.0364 6.78077 32.2044 7.59508C33.3723 8.40939 34.2842 9.53945 34.8334 10.8531C35.3826 12.1667 35.5464 13.6095 35.3055 15.0128ZM14.2424 21.9419L10.8752 19.9981C10.8576 19.9893 10.8423 19.9763 10.8309 19.9602C10.8195 19.9441 10.8122 19.9254 10.8098 19.9058V10.6071C10.8107 9.18295 11.2173 7.78848 11.9819 6.58696C12.7466 5.38544 13.8377 4.42659 15.1275 3.82264C16.4173 3.21869 17.8524 2.99464 19.2649 3.1767C20.6775 3.35876 22.0089 3.93941 23.1034 4.85067C23.0427 4.88379 22.937 4.94215 22.8668 4.98473L14.9024 9.58517C14.7025 9.69878 14.5366 9.86356 14.4215 10.0626C14.3065 10.2616 14.2466 10.4877 14.2479 10.7175L14.2424 21.9419ZM16.071 17.9991L20.4018 15.4978L24.7325 17.9975V22.9985L20.4018 25.4983L16.071 22.9985V17.9991Z" fill="currentColor"/>' },
  opencode: { label: "OpenCode", x: 128, y: 96, w: 256, h: 320, paths: '<path fill-rule="evenodd" clip-rule="evenodd" d="M384 416H128V96H384V416ZM320 160H192V352H320V160Z" fill="currentColor"/>' },
  google: { label: "Gemini", x: 8, y: 8, w: 176, h: 176, paths: '<path d="M164.93 86.68c-13.56-5.84-25.42-13.84-35.6-24.01-10.17-10.17-18.18-22.04-24.01-35.6-2.23-5.19-4.04-10.54-5.42-16.02C99.45 9.26 97.85 8 96 8s-3.45 1.26-3.9 3.05c-1.38 5.48-3.18 10.81-5.42 16.02-5.84 13.56-13.84 25.43-24.01 35.6-10.17 10.16-22.04 18.17-35.6 24.01-5.19 2.23-10.54 4.04-16.02 5.42C9.26 92.55 8 94.15 8 96s1.26 3.45 3.05 3.9c5.48 1.38 10.81 3.18 16.02 5.42 13.56 5.84 25.42 13.84 35.6 24.01 10.17 10.17 18.18 22.04 24.01 35.6 2.24 5.2 4.04 10.54 5.42 16.02A4.03 4.03 0 0 0 96 184c1.85 0 3.45-1.26 3.9-3.05 1.38-5.48 3.18-10.81 5.42-16.02 5.84-13.56 13.84-25.42 24.01-35.6 10.17-10.17 22.04-18.18 35.6-24.01 5.2-2.24 10.54-4.04 16.02-5.42A4.03 4.03 0 0 0 184 96c0-1.85-1.26-3.45-3.05-3.9-5.48-1.38-10.81-3.18-16.02-5.42" fill="currentColor"/>' },
};
// Each provider (harness) kaiusap reports: its name, its fill and its maker, the last for rows that lack
// kaiusap's harness_maker (example data, released handles). An unknown provider falls back to Claude's look.
const PROVIDERS = {
  claude: { name: "Claude", app: "Claude Code", fill: "--color-provider-claude", maker: "anthropic" },
  codex: { name: "Codex", app: "Codex", fill: "--color-provider-codex", maker: "openai" },
  opencode: { name: "OpenCode", app: "OpenCode", fill: "--color-provider-opencode", maker: "opencode" },
  // OpenCode 2 is a provider of its own: keys opencode2:<id>, harness maker
  // opencode. A stronger plum than 1.x (kaiusap-DS), with OpenCode's mark.
  opencode2: { name: "OpenCode 2", app: "OpenCode", fill: "--color-provider-opencode2", maker: "opencode" },
};
// Which mark a session wears: the fill says which app it runs in, the mark who made the model of its last
// reply (kaiusap's context.model_maker). With no reply yet, an unknown maker, or a maker with no mark here,
// it wears its harness maker's mark.
const markOf = d => {
  if (!d.named) return "";
  const model = d.context?.model_maker, harness = d.harness_maker || providerOf(d.provider).maker;
  return Object.hasOwn(MARKS, model) ? model : Object.hasOwn(MARKS, harness) ? harness : "";
};
const providerOf = p => (Object.hasOwn(PROVIDERS, p) ? PROVIDERS[p] : PROVIDERS.claude);
// The app and version running a live session now, from kaiusap's harness_version: "Claude
// Code 2.1.319", "OpenCode 2.2.7". Empty when it's null (not live, or kaiusap can't tell) or absent (an older
// kaiusap). It's the running version, which can trail the installed one; the map doesn't guess at newer ones.
const runningText = d => d.harness_version
  ? `${Object.hasOwn(PROVIDERS, d.provider) ? PROVIDERS[d.provider].app + " " : ""}${d.harness_version}` : "";
// The mark centred on (0,0), its wider side `size` across.
function markSvg(provider, size) {
  const m = MARKS[provider];
  if (!m) return "";
  const k = size / Math.max(m.w, m.h), w = m.w * k, h = m.h * k;
  return `<svg class="mark" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" viewBox="${m.x || 0} ${m.y || 0} ${m.w} ${m.h}" aria-hidden="true">${m.paths}</svg>`;
}

// ---------- svg ----------
const svg = d3.select("#map");
// A soft blue glow under picked sessions: a radial fade, coloured from CSS so it follows the theme.
const glow = svg.append("defs").append("radialGradient").attr("id", "pick-glow");
glow.append("stop").attr("offset", "45%").attr("class", "glow-in");
glow.append("stop").attr("offset", "100%").attr("class", "glow-out");
const root = svg.append("g");
const gHull = root.append("g");
const gLink = root.append("g");
const gPacket = root.append("g");
const gNode = root.append("g");
const gFlow = root.append("g"); // owed-reply hooks, above the sessions so a neighbour never hides one (no pointer events)
const gMarquee = root.append("g"); // the selection box, above everything
let W = 800, H = 600;
// A mouse pans the canvas by dragging with the wheel pressed, from anywhere, or with Space (from anywhere) or Shift
// (from outside a session) held. Touch drags pan. Scrolling pans or zooms (see "scrolling" below); a pinch zooms.
// A plain click on blank space only clears the selection.
const stageEl = document.getElementById("stage");
// On a wide screen the map runs under both panes, which float over it. The part of the map that is seen is the
// strip between them, in the stage's own coordinates; on a phone it's the whole stage.
// Fit, centre, zoom about the middle and the layout's own middle all use this strip.
function viewRect() {
  const s = stageEl.getBoundingClientRect(), full = { x0: 0, y0: 0, x1: s.width, y1: s.height };
  if (matchMedia("(max-width: 760px)").matches) return full;
  const l = document.getElementById("left-resizer").getBoundingClientRect(), r = document.getElementById("resizer").getBoundingClientRect();
  const x0 = Math.max(0, l.right - s.left), x1 = Math.min(s.width, r.left - s.left);
  return x1 - x0 > 40 ? { x0, y0: 0, x1, y1: s.height } : full;
}
// The strip's left edge as last measured (recentre), which the saved view is kept from: when a screen changes kind
// the media query flips before the map is measured again, and the view being saved belongs to the old one.
let viewX0 = 0;
// The middle of that strip, in the stage's coordinates.
function viewMid() { const v = viewRect(); return { x: (v.x0 + v.x1) / 2, y: (v.y0 + v.y1) / 2 }; }
// The farthest out you can zoom: 40%, or less when that's what fitting the map in needs (a phone).
let kMin = 0.4;
const zoom = d3.zoom().scaleExtent([kMin, 2.5])
  .filter(e => {
    if (e.type === "wheel") return !scrollPans.has(e);
    if (e.type === "mousedown") return panPress(e);
    return !e.button && !e.target.closest(".node") && (e.type.startsWith("touch") || e.shiftKey);
  })
  // d3's own step, but a wheel turned with Ctrl held, which looks like a pinch, can't leap by a factor of 4.
  .wheelDelta(e => {
    const d = -e.deltaY * (e.deltaMode === 1 ? 0.05 : e.deltaMode ? 1 : 0.002);
    return e.ctrlKey ? Math.max(-0.4, Math.min(0.4, d * 10)) : d;
  })
  .on("zoom", e => {
    root.attr("transform", e.transform); showZoom(e.transform.k);
    if (waveFrame) drawWaves(); // the water follows in the same frame
    // The chevrons along a line are spaced on screen, so a zoom that changes the scale redraws them.
    if (e.transform.k !== drawnK) drawHeads();
  })
  .on("end", e => { if (e.sourceEvent) saveLayout(); });
// A double tap zooms in on a touch screen, so a phone, which hides the zoom buttons, has a one-finger zoom
// (WCAG 2.5.1). d3 handles the double tap itself and calls this listener; with a mouse, double-click stays off.
let spaceHeld = false;
// A press that moves the map: the wheel anywhere, the left button with Space anywhere or Shift outside a session.
function panPress(e) { return e.button === 1 || (!e.button && (spaceHeld || (e.shiftKey && !e.target.closest(".node")))); }
// The closed hand lasts as long as the button, wherever the pointer goes. A trackpad has none: its pointer stays put
// while the map moves, so a hand would seem to lose its grip. d3's own start and end can't say so: the
// end of a zoom from just before the press arrives during the drag.
let panDrag = false;
function dragging(on) { panDrag = on; document.documentElement.classList.toggle("panning", on); }
addEventListener("mouseup", () => dragging(false), true);
addEventListener("mousemove", e => { if (panDrag && !e.buttons) dragging(false); }, true); // let go outside the window
const scrollPans = new WeakSet(); // the wheel events that moved the map, which d3 must not zoom with
const dblZoom = svg.call(zoom).on("dblclick.zoom"), coarse = matchMedia("(pointer: coarse)");
const setDblZoom = () => svg.on("dblclick.zoom", coarse.matches ? dblZoom : null);
setDblZoom();
coarse.addEventListener("change", setDblZoom);
// Show the open hand while Shift is held, so the pan is discoverable; the closed hand while dragging.
const panReady = on => stageEl.classList.toggle("pan-ready", on);
addEventListener("keydown", e => { if (e.key === "Shift") panReady(true); });
addEventListener("keyup", e => { if (e.key === "Shift") panReady(spaceHeld); });
addEventListener("blur", () => { holdSpace(false); panReady(false); });
// Space over the map: hold it to drag. It stays the key for typing, and for a control or session reached with Tab.
function holdSpace(on) { spaceHeld = on; stageEl.classList.toggle("space", on); panReady(on); }
addEventListener("keydown", e => {
  if (e.code !== "Space" || e.metaKey || e.ctrlKey || e.altKey) return;
  const at = document.activeElement;
  if (!spaceHeld) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(at?.tagName) && at.type !== "checkbox") return;
    if (at && at !== document.body && document.documentElement.classList.contains("kbd")) return;
    if (!svg.node().matches(":hover")) return;
    holdSpace(true);
  }
  e.preventDefault(); e.stopPropagation();
}, true);
addEventListener("keyup", e => {
  if (e.code !== "Space" || !spaceHeld) return;
  e.preventDefault(); e.stopPropagation(); holdSpace(false);
}, true);
// Caught on the way down, before d3 or a session sees them. A pressed wheel would start the browser's own scrolling
// or paste, and a Space-drag's click would select or clear.
let spacePress = false;
svg.node().addEventListener("mousedown", e => { if (e.button === 1) e.preventDefault(); spacePress = !e.button && spaceHeld; if (panPress(e)) dragging(true); }, true);
svg.node().addEventListener("auxclick", e => { if (e.button === 1) e.preventDefault(); }, true);
for (const t of ["click", "dblclick"]) svg.node().addEventListener(t, e => { if (spacePress) { e.preventDefault(); e.stopPropagation(); } }, true);
// ---------- scrolling ----------
// A wheel and a trackpad send the same event. Automatic has the wheel zoom and the trackpad pan; "pan" and "zoom" (in
// the menu, kept in this browser) apply to both. A pinch, which browsers send as Ctrl + scroll, and Ctrl or Cmd +
// scroll always zoom, and Shift + scroll moves sideways.
let scrolling = "auto", scrollAt = 0, scrollWheel = false, scrollSave = 0, pinch = null;
try { const v = localStorage.getItem("scrolling"); if (["auto", "pan", "zoom"].includes(v)) scrolling = v; } catch (e) {}
// The best guess there is: a wheel moves in whole steps straight up or down. Chrome gives a step as a multiple of 120
// (a trackpad's is 3 times its distance instead), or on a Mac as a multiple of 4.000244140625; Firefox counts lines.
function fromWheel(e) {
  if (e.deltaMode) return true;
  if (e.deltaX) return false;
  const y = Math.abs(e.deltaY), step = Math.abs(e.wheelDeltaY || 0);
  if (step && step % 120 === 0 && step !== 3 * y) return true;
  return y % 4.000244140625 === 0 || (y >= 100 && Number.isInteger(y));
}
const saveScroll = () => { clearTimeout(scrollSave); scrollSave = setTimeout(saveLayout, 200); };
svg.node().addEventListener("wheel", e => {
  e.preventDefault(); // never the page's own zoom, scroll or back-swipe
  if (pinch || panDrag) return void scrollPans.add(e); // a wheel pressed to drag often rolls a little
  if (e.ctrlKey || e.metaKey || (!e.deltaX && !e.deltaY)) return;
  // Judged once per gesture, at its first event, so it can't change its mind part way.
  if (e.timeStamp - scrollAt > 200) scrollWheel = fromWheel(e);
  scrollAt = e.timeStamp;
  if (!e.shiftKey && (scrolling === "zoom" || (scrolling === "auto" && scrollWheel))) return;
  scrollPans.add(e);
  const px = e.deltaMode === 1 ? 16 : e.deltaMode ? H : 1, side = e.shiftKey && !e.deltaX;
  const dx = (side ? e.deltaY : e.deltaX) * px, dy = side ? 0 : e.deltaY * px, k = d3.zoomTransform(svg.node()).k;
  svg.interrupt();
  zoom.translateBy(svg, -dx / k, -dy / k);
  // A zoom just before holds the point under the cursor for a moment; that point has moved, so have d3 look again.
  const held = svg.node().__zooming?.mouse;
  if (held) held[0] = [NaN, NaN];
  saveScroll();
}, { capture: true, passive: false });
// Safari on a Mac sends a pinch as its own gesture events. Touch screens send them too, beside the touches d3 handles.
if (!navigator.maxTouchPoints) {
  const on = (t, f) => svg.node().addEventListener(t, e => { e.preventDefault(); f(e); }, { passive: false });
  on("gesturestart", () => { svg.interrupt(); pinch = { k: d3.zoomTransform(svg.node()).k }; });
  on("gesturechange", e => { if (pinch) zoom.scaleTo(svg, pinch.k * e.scale, d3.pointer(e, svg.node())); });
  on("gestureend", () => { pinch = null; saveScroll(); });
}
// Keyboard or pointer: a session's focus ring shows only after Tab, never after a click.
addEventListener("keydown", e => { if (e.key === "Tab") document.documentElement.classList.add("kbd"); }, true);
addEventListener("pointerdown", () => document.documentElement.classList.remove("kbd"), true);
svg.on("mousemove.pan", e => panReady(e.shiftKey || spaceHeld));
// ---------- selecting several sessions ----------
// A plain drag on blank canvas draws a box; the sessions inside it are picked (Cmd or Ctrl adds to the
// pick). Dragging any picked session moves them all. A click on blank canvas or Esc clears the pick.
let picked = new Set(), skipClick = false;
let press = null, pressed = false; // a long press under way, and whether one just toggled the pick
function basePick() { return picked.size ? new Set(picked) : selected?.type === "node" ? new Set([selected.d]) : new Set(); }
function setPicked(set, show = true) {
  picked = set;
  if (!show) return updateNodes();
  if (picked.size >= 2) select({ type: "pick" });
  else if (picked.size === 1) select({ type: "node", d: [...picked][0] });
  else if (selected?.type === "pick") select(null);
  else updateNodes();
}
svg.on("click", e => {
  if (skipClick) { skipClick = false; return; }
  if (e.target === svg.node() || e.target.closest(".hull")) { if (picked.size) setPicked(new Set()); select(null); }
});
svg.on("pointerdown.marquee", e => {
  if (e.button !== 0 || e.shiftKey || spaceHeld || e.pointerType === "touch" || e.target.closest(".node, .link-hit")) return;
  const t = d3.zoomTransform(svg.node()), at = ev => t.invert(d3.pointer(ev, svg.node()));
  const p0 = at(e), add = e.metaKey || e.ctrlKey, base = add ? new Set(picked) : new Set();
  let box = null;
  const move = ev => {
    const p1 = at(ev);
    if (!box && Math.hypot((p1[0] - p0[0]) * t.k, (p1[1] - p0[1]) * t.k) < 4) return;
    box ||= gMarquee.append("rect").attr("class", "marquee");
    const x0 = Math.min(p0[0], p1[0]), y0 = Math.min(p0[1], p1[1]), x1 = Math.max(p0[0], p1[0]), y1 = Math.max(p0[1], p1[1]);
    box.attr("x", x0).attr("y", y0).attr("width", x1 - x0).attr("height", y1 - y0);
    const inside = new Set(base);
    vNodes.forEach(n => { if (n.x >= x0 && n.x <= x1 && n.y >= y0 && n.y <= y1) inside.add(n); });
    setPicked(inside, false);
  };
  const up = () => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up);
    if (box) { box.remove(); skipClick = true; setTimeout(() => { skipClick = false; }, 0); setPicked(picked); }
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up);
});

const opts = { spawned: true, unnamed: true, near: false };
let selected = null; // {type:'node'|'link', d}

const sim = d3.forceSimulation()
  .force("link", d3.forceLink().id(d => d.id)
    .distance(l => (sameGroup(l) ? 80 : 170) + orbitRoom(l.source) + orbitRoom(l.target))
    .strength(l => sameGroup(l) ? 0.35 : 0.06))
  .force("charge", d3.forceManyBody().strength(d => d.named ? -300 : -120))
  .force("collide", d3.forceCollide(d => d.r + 10 + orbitRoom(d) * 1.6)) // its name sits below the orbit
  .force("group", groupForce(0.12))
  .force("x", d3.forceX(() => W / 2).strength(0.025))
  .force("y", d3.forceY(() => H / 2).strength(0.035))
  .on("tick", ticked);

function sameGroup(l) { return l.source.project === l.target.project; }
function groupForce(k) {
  let ns;
  function force(alpha) {
    const c = d3.rollup(ns, v => ({ x: d3.mean(v, d => d.x), y: d3.mean(v, d => d.y) }), d => d.project);
    for (const d of ns) { const g = c.get(d.project); d.vx += (g.x - d.x) * k * alpha; d.vy += (g.y - d.y) * k * alpha; }
  }
  force.initialize = n => (ns = n);
  return force;
}

// Last active (the clock in the canvas controls, and its twin in the sessions pane): show only sessions and conversations active within a range. kaiusap gives no
// "last active" time, so a session's is the newest of its last reply (context.at), its newest message either
// way, and now while a turn runs or waits. A session that's running (kaiusap reports its activity, or it's in a
// terminal), owes a reply or has unread mail always shows: those are the ones to act on. A session with no
// time at all shows only under All. A conversation
// shows when its newest message is in range or a reply is still owed. Kept in this browser.
// Each range: its minutes, its words ("in the last …") and its short form, beside the canvas's clock.
const RANGES = { day: [1440, "24 hours", "24 h"], "3d": [4320, "3 days", "3 d"], week: [10080, "week", "1 wk"], month: [43200, "month", "1 mo"], all: [Infinity, "", ""] };
let range = "all", filterPlaced = false; // filterPlaced: placeFilter (below) is ready
try { const r = localStorage.getItem("range"); if (Object.hasOwn(RANGES, r)) range = r; } catch (e) {}
const rangeWords = () => `the last ${RANGES[range][1]}`;
const RUNNING = new Set(["tmux", "not_in_tmux", "background"]);
const keptByTime = n => n.owes || n.unread > 0 || !!n.activity || RUNNING.has(n.where);
// Minutes since the session was last active, given each session's newest conversation in minutes.
function sinceActive(n, talk) {
  let m = talk.get(n.id) ?? Infinity;
  if (n.context?.at) m = Math.min(m, (Date.now() - tms(n.context.at)) / 60000);
  if (n.waiting || n.activity?.state === "working") m = 0;
  return m;
}
let vNodes = [], vLinks = [], vBase = [];
function visible() {
  vBase = nodes.filter(n => opts.unnamed || n.named || n.holdsMail);
  const lim = RANGES[range][0], talk = new Map();
  for (const l of links) for (const id of [nid(l.source), nid(l.target)]) talk.set(id, Math.min(talk.get(id) ?? Infinity, l.last));
  const inRange = n => lim === Infinity || keptByTime(n) || sinceActive(n, talk) <= lim;
  const core = new Set(vBase.filter(inRange).map(n => n.id)), shown = new Set(core);
  // With their direct connections: one step out from the sessions in range, along any conversation however old.
  const near = opts.near && lim !== Infinity, inBase = new Set(vBase.map(n => n.id));
  const touches = l => core.has(nid(l.source)) || core.has(nid(l.target));
  if (near) for (const l of links) if (touches(l)) for (const id of [nid(l.source), nid(l.target)]) if (inBase.has(id)) shown.add(id);
  vNodes = vBase.filter(n => shown.has(n.id));
  const ids = new Set(vNodes.map(n => n.id));
  vLinks = links.filter(l => ids.has(l.source.id ?? l.source) && ids.has(l.target.id ?? l.target)
    && (l.open || l.last <= lim || (near && touches(l))));
}
// The panel's choices and count, and both clocks: lit while a range is set, the canvas's with the range beside it.
function showRange() {
  document.querySelectorAll("#range [data-range]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.range === range)));
  // All already shows every connection: the box is ticked and greyed there, and comes back as it was on a range.
  const nearBox = document.getElementById("opt-near"); nearBox.disabled = range === "all"; nearBox.checked = opts.near || range === "all";
  const on = range !== "all", btn = document.getElementById("btn-filter"), lab = document.getElementById("filter-label");
  const what = on ? `Showing ${vNodes.length} of ${vBase.length} sessions, those active in ${rangeWords()}${opts.near ? " and the sessions they've talked to" : ""}.`
    : `Showing all ${vBase.length} sessions.`;
  lab.hidden = !on; lab.textContent = on ? RANGES[range][2] : "";
  for (const b of [btn, document.getElementById("tree-range")]) {
    b.classList.toggle("on", on);
    b.title = `Filter by when sessions were last active. ${what}`;
    b.setAttribute("aria-label", b.title);
  }
  document.getElementById("filter-count").textContent = `${vNodes.length} of ${vBase.length} sessions shown`;
  if (filterPlaced) placeFilter(); // the label's width can change whether it fits
}
function setRange(r) {
  range = r;
  try { localStorage.setItem("range", r); } catch (e) {}
  render(0.1);
  select(selected);
}

let linkSel, headSel, hitSel, flowSel, nodeSel, hullSel;
const widthScale = d3.scaleSqrt().domain([1, 15]).range([1.2, 6]);
const fade = m => m < 60 ? 0.85 : m < 1440 ? 0.55 : 0.35; // DS floor 0.35

// The fading (highlight): lit is the id of the session whose connections are lit, so a redraw draws the
// fading in with each session's and line's classes. Resetting the classes and fading them again after
// would restart their fade transition, a blink at every refresh. held is the session being dragged: its
// fading holds until the drag ends, since the circle is redrawn a frame behind the pointer and a quick
// drag would otherwise leave and re-enter it, or pass over other sessions.
let lit = null, held = null;
// What the fading keeps: the lit sessions (the hovered one, or every picked one when it's picked) and the
// sessions next to them, by id. Null when nothing is lit.
function lighting() {
  const d = lit && vNodes.find(n => n.id === lit);
  if (!d) return null;
  const from = new Set((picked.has(d) ? [...picked].filter(n => vNodes.includes(n)) : [d]).map(n => n.id));
  const near = new Set(from);
  const end = x => x.id ?? x;
  vLinks.forEach(l => { if (from.has(end(l.source))) near.add(end(l.target)); if (from.has(end(l.target))) near.add(end(l.source)); });
  return { near, dimLink: l => !from.has(end(l.source)) && !from.has(end(l.target)) };
}
function render(alpha = 0.8) {
  visible();
  const lt = lighting();
  linkSel = gLink.selectAll("line.link").data(vLinks, l => key(l)).join("line").attr("class", l => lt?.dimLink(l) ? "link dimmed" : "link")
    .attr("stroke-width", l => widthScale(l.count))
    .attr("stroke-opacity", l => fade(l.last))
    // An owed reply's blue dashes carry the colour; its line stays grey so they stand alone.
    .classed("recent", l => !l.open && l.last < 60);
  // Where the last message went: the line with an open arrowhead at the recipient's end, in place of the plain line.
  headSel = gLink.selectAll("path.link-head").data(vLinks.filter(l => lastTo(l)), l => key(l)).join("path").attr("class", l => lt?.dimLink(l) ? "link-head dimmed" : "link-head")
    .attr("fill-opacity", l => fade(l.last))
    .classed("recent", l => !l.open && l.last < 60);
  hitSel = gLink.selectAll("line.link-hit").data(vLinks, l => key(l)).join("line").attr("class", "link-hit")
    .on("click", (e, l) => { e.stopPropagation(); select({ type: "link", d: l }); });
  // Owes a reply (kaiusap-DS): one hook per owing end of a line. Blue dashes run from the asker toward the
  // session that owes and turn just past its ring; the reply still owed arcs back toward the asker as dashes that
  // slow, shrink to dots and fade as they near an outlined arrowhead (animateOwed): expected, not yet sent.
  // Each hook is the sending dashes, the reply's dashes and the arrow, drawn above the sessions with no halo.
  const hooks = vLinks.flatMap(l => [...(l.owers || (l.open ? [l.open] : []))].map(o => ({ l, o })));
  flowSel = gFlow.selectAll("g.flow-pair").data(hooks, h => key(h.l) + "@" + h.o).join(e => {
    const g = e.append("g").attr("class", "flow-pair");
    g.append("path").attr("class", "flow");
    g.append("g").attr("class", "flow-dots");
    g.append("polygon").attr("class", "flow-arrow");
    return g;
  });

  nodeSel = gNode.selectAll("g.node").data(vNodes, d => d.id).join(enter => {
    const g = enter.append("g").attr("class", "node").attr("tabindex", 0).attr("role", "button");
    g.append("circle").attr("class", "pick");
    g.append("circle").attr("class", "wring"); // a turn running: the ring that grows from r + 4
    g.append("circle").attr("class", "ring");
    g.append("circle").attr("class", "body");
    g.append("g").attr("class", "glyph");
    g.append("text").attr("class", "label");
    g.append("g").attr("class", "moons");
    g.append("g").attr("class", "badge");
    // A turn running (kaiusap activity "working") under reduced motion: three still dots under the name; layDots()
    // sets them and the ring. Its title says so too, so the state never rests on motion alone.
    g.append("g").attr("class", "dots").append("title").text("Turn running");
    g.append("circle").attr("class", "pin").attr("r", 2.6);
    g.call(drag());
    g.call(longPress);
    g.on("click", (e, d) => {
      e.stopPropagation();
      if (pressed) { pressed = false; return; } // a long press already toggled it
      // Cmd or Ctrl toggles a session in the pick; a plain click on one outside the pick clears it.
      if (e.metaKey || e.ctrlKey) return togglePick(d);
      if (!picked.has(d) && picked.size) setPicked(new Set(), false);
      select({ type: "node", d });
    })
      // Unpinning keeps the session where it is: it only moves when something else stirs the layout
      // (a new session, a drag). "Release pins" is the explicit "tidy up" and does restart it.
      .on("dblclick", (e, d) => { e.stopPropagation(); d.fx = d.fy = null; d.vx = d.vy = 0; d.pinned = false; updateNodes(); saveLayout(); })
      .on("contextmenu.ctx", (e, d) => {
        e.preventDefault();
        // A touch long press toggles the pick instead; Ctrl-click keeps its selection meaning.
        if (press || pressed || (e.ctrlKey && e.button === 0)) return;
        openCtx(d, e);
      })
      .on("keydown", (e, d) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select({ type: "node", d }); } })
      // During a drag the fading stays on the dragged session (drag()), so a quick drag can't blink it.
      .on("mouseenter", (e, d) => { d.moonHold = true; if (!held) highlight(d); })
      .on("mouseleave", (e, d) => { d.moonHold = false; if (!held) highlight(null); });
    return g;
  });
  updateNodes();
  sim.nodes(vNodes);
  sim.force("link").links(vLinks);
  sim.alpha(alpha).restart();
  const empty = document.getElementById("empty");
  empty.hidden = vNodes.length > 0 || !lastUpdate;
  const html = !nodes.length ? "kaiusap lists no sessions."
    : vBase.length ? `<div>No sessions were active in ${rangeWords()}.<button type="button" id="range-all">Show all</button></div>`
    : "Every session is hidden by the filters.";
  // Rewritten only when it changes, so a focused Show all keeps its focus through updates.
  if (empty.dataset.html !== html) { empty.innerHTML = html; empty.dataset.html = html; }
  showRange();
}
function key(l) { return (l.source.id ?? l.source) + ">" + (l.target.id ?? l.target); }

function label(d) {
  if (d.named) return d.id;
  const last = (d.formerly || []).reduce((a, f) => (!a || tms(f.at) >= tms(a.at) ? f : a), null);
  return d.name || last?.handle || (d.session_id || "").slice(0, 8) || "(no handle)";
}
// Turn running (kaiusap-DS): a --color-text-mid ring grows from r + 4 and fades, 1.8s, looping. Under
// reduced motion there's no ring: three still dots under the name instead.
const stillMotion = matchMedia("(prefers-reduced-motion: reduce)");
function layDots() {
  if (!nodeSel) return;
  const still = stillMotion.matches;
  nodeSel.select(".wring").attr("r", d => d.r + 4).attr("display", d => d.activity?.state === "working" && !still ? null : "none");
  nodeSel.select(".dots").each(function (d) {
    const on = d.activity?.state === "working" && still, g = d3.select(this).attr("display", on ? null : "none");
    if (!on) return;
    g.selectAll("circle").data([-6, 0, 6]).join("circle").attr("r", 2).attr("cx", x => x).attr("cy", d.r + 25 + orbitRoom(d));
  });
  wakeWaves(); // a turn may have started
}
stillMotion.addEventListener("change", layDots);
// ---------- waves ----------
// The open water between the islands stirs only where a turn is running, in one of two looks chosen in the View
// options menu (off unless chosen, and off under reduced motion):
// - Water: each working session sends ripples out across the water, each session on its own beat. They spread,
//   cross and add up or cancel, and die down; with nothing running the water is perfectly still. It's a damped wave
//   equation on a coarse grid in map coordinates. "Bounce off islands" makes the islands walls the waves reflect off
//   and bend round; without it they pass under the islands, and only meet each other.
// - Rings: the turn-running ring carried on out to sea, a stream of thin rings that keep growing and fade. Not
//   simulated: each working session is a source of a travelling wave, and the water's height is the sum of them all,
//   so where two sessions' rings cross they interfere: crests in step reinforce, a crest on a trough cancels. They
//   pass under the islands.
// Both are drawn in map coordinates on a canvas behind the svg, so they stay where they are on the map as it pans and
// zooms. The loop runs only while something moves, and pauses while the tab is hidden.
const WAVES = {
  cell: 5,        // map px per grid cell, at the least; more when the map is large, so the grid stays within `cells`
  cells: 60000,   // the most cells the grid has
  margin: 360,    // open water beyond the outermost session, in map px
  sponge: 16,     // cells along the grid's edge that soak waves up, so its edge never shows as a wall
  hz: 60,         // simulation steps a second
  c2max: 0.45,    // the most the wave's speed squared, in cells a step, may be, whatever the Speed slider asks: the
                  // grid allows up to 0.5, and just under it short waves don't break up into a checkerboard
                  // (how often, how fast and how far the waves go are tuned in the menu: see TUNE)
  kick: 0.8,      // how far a pulse moves the water each step it lasts, at its middle, with one session working; with
                  // n working it's kick / √n, so the sea's energy stays the same however many there are
  rise: 10,       // steps a pulse lasts: it lifts the water and then lowers it as much, so it starts one clean ripple
                  // about 30 map px long (water only lifted would leave a slow swell behind, as 2D waves do)
  shore: 6,       // cells out from where a pulse starts (the session's edge, or its island's shore) that it covers
  gain: 0.08,     // alpha per unit of slope
  ink: 0.045,     // the most alpha for the shaded side of a ripple (--color-text-dim)
  shine: 0.2,     // the most alpha for the lit side (--color-surface)
  still: 1e-4,    // mean energy per water cell below which the water counts as still
  edge: "free",   // with bouncing, an island's shore: "free" reflects a ripple the right way up, "fixed" upside down
};
// Rings: each working session sends out a wave from where its turn-running ring ends ((r + 4) × 1.7), a crest every
// `every` seconds, at its own place in the cycle (wavePhase), travelling at `speed` map px a second and fading over `reach` map px. The
// waves are summed as smooth cosines, which is what makes them interfere truly; only the drawing is sharp: a crest's
// strength is the summed height times (height / most it could be there) to the power `sharp`, so a lone wave shows
// as thin rings, two crests in step as one ring twice as strong, and a crest on a trough as nothing. At these values
// the rings are 19 map px apart and about nine are out at once.
// `every`, `speed`, `reach` and the strength (a lone crest's alpha where it leaves) are tuned in the menu (see TUNE).
const RINGS = {
  sharp: 6,     // how thin a crest is drawn; higher is thinner (2.8 map px across at half strength at 6)
  px: 1.5,      // css px per cell of the field at the least, which is worked out on screen so a crest stays crisp
  cell: 0.9,    // map px per cell at the least: zoomed in, cells grow rather than multiply, so the cost stays bounded
};
// Tuning, a prototype aid: How often, Speed, Fade and Strength sliders in the View options menu, per look and theme.
// The values live in the server's settings file (settings.toml, [waves.<look>.<theme>]), read at load; the sliders
// show only when that file says [waves] tuning = true, and then write back to it. Fade is how far a wave goes before it's gone, in map px, for both
// looks: a ring fades to nothing over it, as (1 - run / fade)^1.5; a water ripple, damped as it travels, is down to
// a tenth (its spreading out besides). Water's speed can't pass c2max, so its top speed depends on the grid's cell.
// Each look has its own values in light and in dark (the same strength reads differently on each); the sliders
// change the set for the look and theme on screen. The defaults are the owner's tuning of 2026-12-08, with Water's
// fade and strength from the owner's moon-wake tuning of 2026-12-17 (fade 150 -> 250 px, 5 s at 50 px/s, so a moon's
// wake trails behind it; strength 0.5 -> 0.8 in light, 2.45 -> 1.05 in dark, as the wakes and ripples read together).
const TUNE = { // min, max, step
  water: { every: [0.2, 2, 0.05], speed: [40, 200, 5], fade: [60, 600, 10], strength: [0.2, 4, 0.05] },
  rings: { every: [0.2, 2, 0.05], speed: [10, 120, 1], fade: [60, 600, 5], strength: [0.02, 1, 0.01] },
};
const TUNED = {
  "water-light": { every: 1.7, speed: 50, fade: 250, strength: 0.8 },
  "water-dark": { every: 1.7, speed: 50, fade: 250, strength: 1.05 },
  "rings-light": { every: 0.9, speed: 45, fade: 125, strength: 0.07 },
  "rings-dark": { every: 0.9, speed: 45, fade: 125, strength: 0.36 },
};
// The built-in values until the settings arrive, and wherever the file has nothing (the server fills those in).
const tuneSets = Object.fromEntries(Object.entries(TUNED).map(([key, v]) => [key, { ...v }]));
let tuning = false; // the settings file's [waves] tuning: whether the sliders show
const tuneKey = m => `${m}-${document.documentElement.dataset.theme === "dark" ? "dark" : "light"}`;
const tune = { get water() { return tuneSets[tuneKey("water")]; }, get rings() { return tuneSets[tuneKey("rings")]; } };
// One wavelength of cosine, looked up rather than worked out in the inner loop.
const RING_COS = Float32Array.from({ length: 1024 }, (_, i) => Math.cos(2 * Math.PI * i / 1024));
const waveCanvas = document.getElementById("waves"), waveCtx = waveCanvas.getContext("2d");
const waveButtons = document.querySelectorAll("#waves-mode [data-waves]"), bounceOpt = document.getElementById("opt-bounce");
let waveMode = "off", waveBounce = false;
try { const v = localStorage.getItem("waves"); if (["off", "water", "rings"].includes(v)) waveMode = v; } catch (e) {}
try { waveBounce = localStorage.getItem("waves-bounce") === "1"; } catch (e) {}
let wave = null;          // the grid: {x0, y0, cs, w, h, cur, prev, wall, keep, img, off, water}
let waveFrame = 0, waveLast = 0, waveAcc = 0, waveMaskAt = -1e9, waveMaskDirty = true, waveDrawn = false;
let wavePaused = false;
let waveInk = [0, 0, 0], waveShine = [255, 255, 255];
const wavePulsed = new Map(); // session id -> the pulse (by the page's clock and its wavePhase) it last sent
const wavePulsing = [];       // water pulses under way: {cells, step, a}
const ringSrc = [];           // ring sources: {d, front, tail, on, phase}: how far its first and last crests have gone, map px; its wavePhase
let ringField = null, ringRgb = [136, 136, 136];
const waveShown = () => stillMotion.matches ? "off" : waveMode;
const working = () => vNodes.filter(d => d.activity?.state === "working");
// The theme's colours, read through a canvas so any CSS colour form works.
function waveInks() {
  const rgb = v => { waveCtx.fillStyle = "#000"; waveCtx.fillStyle = css(v) || "#000"; const s = waveCtx.fillStyle; return s.startsWith("#") ? [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)) : s.match(/\d+/g).slice(0, 3).map(Number); };
  waveInk = rgb("--color-text-dim"); waveShine = rgb("--color-surface"); ringRgb = rgb("--color-text-mid");
}
// A grid around every session, with room to spare. It's built again, still water, only when a session strays
// out of it or the map has grown or shrunk a lot, so the layout settling doesn't keep resetting the waves.
function waveGrid() {
  if (!vNodes.length) return null;
  const x0 = d3.min(vNodes, d => d.x - d.r), x1 = d3.max(vNodes, d => d.x + d.r);
  const y0 = d3.min(vNodes, d => d.y - d.r), y1 = d3.max(vNodes, d => d.y + d.r);
  if (wave) {
    const pad = (WAVES.sponge + 2) * wave.cs + 60, gx1 = wave.x0 + wave.w * wave.cs, gy1 = wave.y0 + wave.h * wave.cs;
    const inside = x0 - pad >= wave.x0 && y0 - pad >= wave.y0 && x1 + pad <= gx1 && y1 + pad <= gy1;
    const area = (x1 - x0 + 2 * WAVES.margin) * (y1 - y0 + 2 * WAVES.margin);
    if (inside && area > wave.w * wave.h * wave.cs * wave.cs / 4) return wave;
  }
  const bx = x0 - WAVES.margin, by = y0 - WAVES.margin, bw = x1 - x0 + 2 * WAVES.margin, bh = y1 - y0 + 2 * WAVES.margin;
  const cs = Math.max(WAVES.cell, Math.sqrt(bw * bh / WAVES.cells));
  const w = Math.ceil(bw / cs), h = Math.ceil(bh / cs), n = w * h;
  const off = document.createElement("canvas");
  off.width = w; off.height = h;
  const g = { x0: bx, y0: by, cs, w, h, cur: new Float32Array(n), prev: new Float32Array(n), wall: new Uint8Array(n),
    keep: new Float32Array(n), off, octx: off.getContext("2d"), img: null, water: n };
  g.img = g.octx.createImageData(w, h);
  // The sponge: damping that strengthens smoothly towards the grid's edge.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const e = Math.min(x, y, w - 1 - x, h - 1 - y), s = Math.max(0, 1 - e / WAVES.sponge);
    g.keep[y * w + x] = e < 1 ? 0 : 1 - 0.25 * s * s;
  }
  wave = g; waveMaskDirty = true; wavePulsing.length = 0;
  return g;
}
// The islands as walls, when the waves bounce: each repository outline, as drawn, filled into a grid-sized canvas.
// Water caught under an island that has moved over it goes still. Without bouncing there are no walls.
function waveMask(g) {
  let water = 0;
  if (!waveBounce) g.wall.fill(0);
  else {
    const m = document.createElement("canvas");
    m.width = g.w; m.height = g.h;
    const c = m.getContext("2d");
    c.setTransform(1 / g.cs, 0, 0, 1 / g.cs, -g.x0 / g.cs, -g.y0 / g.cs);
    for (const h of hullSel?.data() || []) c.fill(new Path2D(hullLine(h.hull)));
    const a = c.getImageData(0, 0, g.w, g.h).data;
    for (let i = 0; i < g.wall.length; i++) {
      g.wall[i] = a[i * 4 + 3] > 96 ? 1 : 0;
      if (g.wall[i]) g.cur[i] = g.prev[i] = 0;
    }
  }
  for (let i = 0; i < g.wall.length; i++) if (!g.wall[i]) water++;
  g.water = Math.max(1, water);
  g.bounce = waveBounce; g.masked = true; waveMaskDirty = false;
}
// A pulse: a band of water rises and falls in a smooth bump over `rise` steps, nothing at its inner and outer edges
// and most between. It starts at the session's edge; with walls, at the shore nearest the session, reaching further
// out from a session deep inside a big island. Returns the cells and their weights.
function wavePulse(g, d) {
  const cx = (d.x - g.x0) / g.cs, cy = (d.y - g.y0) / g.cs, from = (d.r + 4) / g.cs;
  for (let reach = from + WAVES.shore; reach < 80; reach += WAVES.shore) {
    const r = Math.ceil(reach), hit = [];
    for (let y = Math.max(1, Math.floor(cy - r)); y <= Math.min(g.h - 2, cy + r); y++)
      for (let x = Math.max(1, Math.floor(cx - r)); x <= Math.min(g.w - 2, cx + r); x++) {
        const i = y * g.w + x, dist = Math.hypot(x - cx, y - cy);
        if (dist >= from && dist <= reach && !g.wall[i] && g.keep[i]) hit.push([i, dist]);
      }
    if (!hit.length) continue;
    const near = d3.min(hit, h => h[1]), cells = [];
    for (const [i, dist] of hit) {
      const t = (dist - near + 1) / (WAVES.shore + 1);
      if (t < 1) cells.push([i, Math.sin(Math.PI * t)]);
    }
    return cells;
  }
  return [];
}
// Each session's own place in the wave cycle, 0 to 1, fixed by its id. The map hears of a turn only at its next poll,
// about every 3 s, so timing waves from when the map saw the turn start would put sessions in step by accident; this
// keeps any two sessions' waves apart, whenever their turns start.
function wavePhase(id) {
  let h = 2166136261;
  for (const c of String(id)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return (h >>> 0) / 4294967296;
}
function wavePulses(now, each, period) {
  const busy = working();
  for (const id of wavePulsed.keys()) if (!busy.some(d => d.id === id)) wavePulsed.delete(id);
  if (!busy.length || !nodeSel) return;
  nodeSel.each(function (d) {
    if (d.activity?.state !== "working") return;
    const it = Math.floor(now / period + wavePhase(d.id));
    if (wavePulsed.get(d.id) === it) return;
    wavePulsed.set(d.id, it);
    each(d, busy.length);
  });
}
function wavePush(g) {
  for (let k = wavePulsing.length - 1; k >= 0; k--) {
    const p = wavePulsing[k], a = p.a * Math.sin(2 * Math.PI * (p.step + 0.5) / WAVES.rise);
    for (const [i, w] of p.cells) if (!g.wall[i]) g.cur[i] += a * w;
    if (++p.step >= WAVES.rise) wavePulsing.splice(k, 1);
  }
}
// The moons' wake. With Water, every moon that moves pushes into the same water as the sessions' ripples, so its wake
// and the ripples cross and add up as any two waves do: each step it lifts the water just ahead of it and lowers it
// just behind, a small dipole the moon's size laid along its path. A moon on a 4 s orbit goes faster than the waves
// (about 50 map px/s against 50 to 60), so its ripples trail out behind it in a V. The values are the owner's choice of
// 2026-12-17 from the shared-water mock-up (Wake 300%, at most 4 moons a session), with MOONS.turn = 4 s.
const MOON_WAKE = {
  push: 0.15,   // how far a moon moves the water a step, ahead and behind (the mock-up's 0.05 at its Wake 300%)
  most: 4,      // moons per session that push: past that the water is already stirred, and the rest still orbit
  jump: 0.5,    // radians a moon may go between frames and still push: more is a jump (its orbit re-spaced, the
                // loop coming back), not a path
};
const moonWas = new Map(); // where each pushing moon was on its orbit at the last step, by key, in radians
// Whether a moon on screen is moving, so the water should keep going for it. Not with Bounce off islands: the moons
// go round on the islands, which are walls then, so they'd push nothing.
function moonsStirring() {
  if (waveShown() !== "water" || waveBounce || !vNodes.length) return false;
  const t = d3.zoomTransform(svg.node()), w = waveCanvas.clientWidth, h = waveCanvas.clientHeight;
  return vNodes.some(d => {
    if (!d.moonGo?.length || d.moonHold) return false;
    const x = t.x + d.x * t.k, y = t.y + d.y * t.k, r = (orbitOf(d) + MOONS.r) * t.k;
    return x + r > 0 && x - r < w && y + r > 0 && y - r < h;
  });
}
// The arcs the pushing moons went along since the last step: [session, orbit radius, from, by] in radians. Measured
// round the session as it is now, so a session that's dragged or settling doesn't drag a streak through the water.
// `keep` is false for a frame with no step, so its motion is carried to the next.
function moonArcs(keep) {
  const arcs = [], now = new Map();
  if (waveBounce) { moonWas.clear(); return arcs; }
  const full = Math.PI * 2, round = x => ((x + Math.PI) % full + full) % full - Math.PI;
  for (const d of vNodes) {
    if (!d.moonGo?.length || d.moonHold) continue;
    const R = orbitOf(d);
    for (const m of d.moonGo.slice(0, MOON_WAKE.most)) {
      const a = moonAt.get(m.id);
      if (a == null) continue;
      const was = moonWas.get(m.id), by = was == null ? 0 : round(a - was);
      now.set(m.id, keep ? a : was ?? a);
      if (by && Math.abs(by) <= MOON_WAKE.jump) arcs.push([d, R, was, by]);
    }
  }
  moonWas.clear();
  for (const [id, a] of now) moonWas.set(id, a);
  return arcs;
}
// One step's push: step s of n takes each moon over its share of its arc, in stamps half a cell apart, so a fast one
// leaves no gaps. A stamp is the moon's size, but never under a cell, and is scaled by it, so the wake's slope is the
// same whatever the grid's cell. Together a step's stamps push `push`, however far the moon went.
function moonPush(g, arcs, s, n) {
  if (!arcs.length) return;
  const { cs, w, h, cur, wall } = g, sig = Math.max(1, MOONS.r * 0.8 / cs), rr = Math.ceil(2.5 * sig), inv = 1 / (sig * sig);
  for (const [d, R, was, by] of arcs) {
    const a0 = was + by * (s - 1) / n, a1 = was + by * s / n;
    const x0 = d.x + Math.cos(a0) * R, y0 = d.y + Math.sin(a0) * R, vx = d.x + Math.cos(a1) * R - x0, vy = d.y + Math.sin(a1) * R - y0;
    const l = Math.hypot(vx, vy);
    if (!l) continue;
    const ux = vx / l, uy = vy / l, k = Math.max(1, Math.ceil(l / (0.5 * cs))), a = MOON_WAKE.push * sig / k;
    for (let j = 1; j <= k; j++) {
      const gx = (x0 + vx * j / k - g.x0) / cs, gy = (y0 + vy * j / k - g.y0) / cs;
      const cx0 = Math.max(1, Math.floor(gx - rr)), cx1 = Math.min(w - 2, Math.ceil(gx + rr));
      const cy0 = Math.max(1, Math.floor(gy - rr)), cy1 = Math.min(h - 2, Math.ceil(gy + rr));
      for (let y = cy0; y <= cy1; y++) {
        const dy = y - gy;
        for (let x = cx0, i = y * w + cx0; x <= cx1; x++, i++) {
          if (wall[i]) continue;
          const dx = x - gx;
          cur[i] += a * Math.exp(-(dx * dx + dy * dy) * inv) * (dx * ux + dy * uy) / sig;
        }
      }
    }
  }
}
// One step of the damped wave equation: each cell is pulled towards its four neighbours. With bouncing, an island
// is a free edge: next to one, a cell takes its own height for the island's, so a ripple reflects off the shore the
// right way up. A fixed edge holds the island at 0 instead, which reflects it upside down. Returns the water's mean
// energy.
function waveStep(g, c2, damp) {
  const { w, h, cur, prev, wall, keep } = g;
  let e = 0;
  for (let y = 1; y < h - 1; y++) {
    let i = y * w + 1;
    for (let x = 1; x < w - 1; x++, i++) {
      if (wall[i]) { prev[i] = 0; continue; }
      const c = cur[i];
      const n = g.bounce && WAVES.edge === "free"
        ? (wall[i - 1] ? c : cur[i - 1]) + (wall[i + 1] ? c : cur[i + 1]) + (wall[i - w] ? c : cur[i - w]) + (wall[i + w] ? c : cur[i + w])
        : cur[i - 1] + cur[i + 1] + cur[i - w] + cur[i + w];
      const v = (2 * c - prev[i] + c2 * (n - 4 * c)) * keep[i] * damp;
      prev[i] = v; e += v * v;
    }
  }
  g.cur = prev; g.prev = cur;
  return e / g.water;
}
// The water's slope as light and shade, lit from the top left: the lit side of a ripple brightens towards
// --color-surface, the far side darkens towards --color-text-dim. Flat water and islands stay clear.
function waveShade(g) {
  const { w, h, cur, wall } = g, px = g.img.data;
  const [ir, ig, ib] = waveInk, [sr, sg, sb] = waveShine, k = tune.water.strength; // Strength scales the shading
  const gain = 255 * WAVES.gain * k, shine = 255 * Math.min(1, WAVES.shine * k), ink = 255 * Math.min(1, WAVES.ink * k);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = i * 4;
    if (wall[i] || x === 0 || y === 0 || x === w - 1 || y === h - 1) { px[o + 3] = 0; continue; }
    const s = (cur[i - 1] - cur[i + 1] + cur[i - w] - cur[i + w]) * gain;
    if (s >= 0) { px[o] = sr; px[o + 1] = sg; px[o + 2] = sb; px[o + 3] = Math.min(shine, s); }
    else { px[o] = ir; px[o + 1] = ig; px[o + 2] = ib; px[o + 3] = Math.min(ink, -s); }
  }
  g.octx.putImageData(g.img, 0, 0);
}
// Draw the water or the rings under the map's current pan and zoom. Called by the zoom too, so they never lag the
// islands by a frame.
function drawWaves() {
  const dpr = devicePixelRatio || 1, cw = Math.round(waveCanvas.clientWidth * dpr), ch = Math.round(waveCanvas.clientHeight * dpr);
  if (waveCanvas.width !== cw || waveCanvas.height !== ch) { waveCanvas.width = cw; waveCanvas.height = ch; }
  waveCtx.setTransform(1, 0, 0, 1, 0, 0);
  waveCtx.clearRect(0, 0, cw, ch);
  waveDrawn = false;
  if (!waveFrame) return;
  const t = d3.zoomTransform(svg.node()), mode = waveShown();
  if (mode === "rings") return drawRings(t, dpr);
  waveCtx.setTransform(dpr * t.k, 0, 0, dpr * t.k, dpr * t.x, dpr * t.y);
  if (mode === "water" && wave) {
    waveCtx.imageSmoothingEnabled = true; waveCtx.imageSmoothingQuality = "high";
    waveCtx.drawImage(wave.off, wave.x0, wave.y0, wave.w * wave.cs, wave.h * wave.cs);
    waveDrawn = true;
  }
}
// Sources follow the sessions' activity: one starts when a session starts working, in step with its turn-running
// ring (which restarted (t mod 1.8 s) ago), and stops sending when the turn ends. Its last rings carry on out, and it
// goes once they have faded. How far its rings have gone is added up a frame at a time, so a change of speed on the
// slider carries on from where they are rather than moving them.
function ringSources(dt) {
  const busy = new Set(working().map(d => d.id)), go = tune.rings.speed * dt;
  for (const s of ringSrc) {
    s.front += go;
    if (!s.on) s.tail += go;
    else if (!busy.has(s.d.id)) s.on = false;
  }
  nodeSel?.each(function (d) {
    if (!busy.has(d.id) || ringSrc.some(s => s.d === d && s.on)) return;
    ringSrc.push({ d, front: 0, tail: 0, on: true, phase: wavePhase(d.id) * 1024 });
  });
  for (let k = ringSrc.length - 1; k >= 0; k--) if (!ringSrc[k].on && ringSrc[k].tail >= tune.rings.fade) ringSrc.splice(k, 1);
}
// The rings' field, one cell every `px` css px across the canvas, summed over the sources around each cell, then
// drawn sharp (see RINGS). Worked out on screen rather than on the map, so it costs the same at any zoom; zoomed
// out so far that the rings would be under 3 cells apart, they fade rather than shimmer.
function drawRings(t, dpr) {
  const px = Math.max(RINGS.px, RINGS.cell * t.k), w = Math.ceil(waveCanvas.clientWidth / px), h = Math.ceil(waveCanvas.clientHeight / px);
  if (!w || !h || !ringSrc.length) return;
  if (ringField?.w !== w || ringField?.h !== h) {
    const off = document.createElement("canvas");
    off.width = w; off.height = h;
    const octx = off.getContext("2d");
    ringField = { w, h, H: new Float32Array(w * h), E: new Float32Array(w * h), off, octx, img: octx.createImageData(w, h) };
  }
  const { speed, every, fade } = tune.rings;
  const { H, E, img } = ringField, px4 = img.data, lambda = speed * every, kw = 1024 / lambda;
  const half = lambda / 2, k = t.k / px; // cells per map px
  H.fill(0); E.fill(0); px4.fill(0);
  for (const s of ringSrc) {
    const r0 = (s.d.r + 4) * 1.7, front = s.front, tail = s.tail, far = Math.min(front, fade);
    if (far <= tail) continue;
    // The ring of cells it can reach, on screen.
    const cx = (s.d.x * t.k + t.x) / px, cy = (s.d.y * t.k + t.y) / px, R = (r0 + far) * k, Rin = (r0 + tail) * k;
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(w - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(h - 1, Math.ceil(cy + R));
    const R2 = R * R, Rin2 = Rin * Rin;
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0, i = y * w + x0; x <= x1; x++, i++) {
        const dx = x + 0.5 - cx, q = dx * dx + dy * dy;
        if (q > R2 || q < Rin2) continue;
        const u = Math.sqrt(q) / k - r0, f = 1 - u / fade;
        // Soft ends, half a wavelength long, where the stream starts and where it stopped.
        const ramp = Math.min(1, (front - u) / half, s.on ? 1 : (u - tail) / half);
        if (f <= 0 || ramp <= 0) continue;
        const env = f * Math.sqrt(f) * ramp;
        H[i] += env * RING_COS[(kw * (front - u) + s.phase) & 1023]; E[i] += env;
      }
    }
  }
  const [r, g, b] = ringRgb, aa = Math.max(0, Math.min(1, (lambda * k - 3) / 3)), top = 255 * tune.rings.strength * aa;
  let any = false;
  for (let i = 0; i < H.length; i++) {
    const v = H[i];
    if (v <= 0) continue;
    const a = top * v * Math.pow(v / E[i], RINGS.sharp);
    if (a < 0.5) continue;
    const o = i * 4;
    px4[o] = r; px4[o + 1] = g; px4[o + 2] = b; px4[o + 3] = a > 255 ? 255 : a;
    any = true;
  }
  if (!any) return;
  ringField.octx.putImageData(img, 0, 0);
  waveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  waveCtx.imageSmoothingEnabled = true; waveCtx.imageSmoothingQuality = "high";
  waveCtx.drawImage(ringField.off, 0, 0, w * px, h * px);
  waveDrawn = true;
}
function stopWaves() {
  if (waveFrame) cancelAnimationFrame(waveFrame);
  waveFrame = 0; wavePaused = false;
  if (wave) { wave.cur.fill(0); wave.prev.fill(0); }
  wavePulsed.clear(); wavePulsing.length = 0; ringSrc.length = 0; moonWas.clear();
  if (waveDrawn) drawWaves();
}
// Hidden, the loop pauses with the water and rings as they are, and carries on from there when the tab comes back.
function pauseWaves() {
  if (!waveFrame) return;
  cancelAnimationFrame(waveFrame);
  waveFrame = 0; wavePaused = true; moonWas.clear(); // the moons go on round meanwhile: no arc across the gap
}
// Start the loop if there's something to show: a session working, a moon on screen moving over Water, or water or
// rings left moving by a pause.
function wakeWaves() {
  if (waveFrame || waveShown() === "off" || document.hidden || !(working().length || wavePaused || moonsStirring())) return;
  wavePaused = false;
  waveInks(); waveLast = 0; waveAcc = 0;
  waveFrame = requestAnimationFrame(waveTick);
}
function waveTick(now) {
  if (document.hidden) return pauseWaves();
  const mode = waveShown();
  if (mode === "off") return stopWaves();
  // A long gap (a slow frame, the tab coming back) is not caught up.
  const dt = waveLast ? Math.min(0.1, (now - waveLast) / 1000) : 1 / WAVES.hz;
  waveLast = now;
  waveFrame = requestAnimationFrame(waveTick);
  if (mode === "rings") {
    ringSources(dt);
    if (!ringSrc.length) return stopWaves();
    return drawWaves();
  }
  const g = waveGrid();
  if (!g) return stopWaves();
  // The islands move while the layout settles or a session is dragged: re-drawn as walls at most 6 times a second.
  if (!g.masked || g.bounce !== waveBounce || (waveMaskDirty && now - waveMaskAt > 160)) { waveMask(g); waveMaskAt = now; }
  // The sliders' speed and fade as this grid's c2 and damping: a ripple goes sqrt(c2) cells a step, and is down to a
  // tenth after `fade` map px.
  const tw = tune.water, c2 = Math.min(WAVES.c2max, (tw.speed / (g.cs * WAVES.hz)) ** 2);
  const damp = Math.pow(0.1, Math.sqrt(c2) * g.cs / tw.fade);
  // A fixed step, whatever the frame rate. The moons move in their own loop, so this frame's steps share out the
  // arcs they went along since the last.
  waveAcc += dt;
  const steps = Math.min(4, Math.floor(waveAcc * WAVES.hz + 1e-9)), arcs = moonArcs(steps > 0);
  let e = -1;
  for (let n = 1; n <= steps; n++) {
    waveAcc -= 1 / WAVES.hz;
    wavePulses(now, (d, busy) => wavePulsing.push({ cells: wavePulse(g, d), step: 0, a: WAVES.kick / Math.sqrt(busy) }), tw.every * 1000);
    wavePush(g);
    moonPush(g, arcs, n, steps);
    e = waveStep(g, c2, damp);
  }
  if (e < 0) return; // no step this frame (a screen faster than `hz`): nothing new to draw
  waveShade(g);
  if (e < WAVES.still && !working().length && !wavePulsing.length && !moonsStirring()) return stopWaves();
  drawWaves();
}
// The menu: Off, Water or Rings, and for Water whether the waves bounce. Under reduced motion it shows Off and
// can't be changed.
function showWaveOpt() {
  const still = stillMotion.matches, mode = waveShown();
  document.documentElement.dataset.waves = mode; // islands let Water show through them (index.html, .hull)
  // Disabled, each button says why: a button's own tooltip is the one that shows, so the group's can't carry it.
  waveButtons.forEach(b => {
    b.setAttribute("aria-pressed", String(b.dataset.waves === mode)); b.disabled = still;
    b.dataset.tip ??= b.title;
    b.title = still ? "Waves are off while your system reduces motion" : b.dataset.tip;
  });
  document.getElementById("waves-still").hidden = !still;
  bounceOpt.checked = waveBounce;
  bounceOpt.closest("label").hidden = mode !== "water";
  showTune();
}
// The sliders show the chosen look's values, and change them live.
const tuneEl = document.getElementById("waves-tune");
// Each readout: the number, then its unit (dimmed by CSS).
const tuneFmt = { every: v => [v.toFixed(2), "s"], speed: v => [Math.round(v), "px/s"], fade: v => [Math.round(v), "px"], strength: v => [Math.round(v * 100), "%"] };
// A slider's readout and its filled track (--p, how far along it is).
function tuneShow(input, k, v) {
  const [n, u] = tuneFmt[k](v);
  tuneEl.querySelector(`output[for="${input.id}"]`).innerHTML = `${n}<i>${u}</i>`;
  input.style.setProperty("--p", `${(v - input.min) / (input.max - input.min) * 100}%`);
}
function showTune() {
  const mode = waveShown();
  tuneEl.hidden = mode === "off" || !tuning;
  if (tuneEl.hidden) return;
  for (const [k, [lo, hi, step]] of Object.entries(TUNE[mode])) {
    const input = document.getElementById(`tune-${k}`);
    Object.assign(input, { min: lo, max: hi, step });
    input.value = tune[mode][k];
    tuneShow(input, k, tune[mode][k]);
  }
}
// Saved to the settings file 300 ms after the last movement, per look and theme. A save that fails (the file
// turned tuning off, the server is gone) keeps the value on screen and says so once in the console.
const tuneTimers = {};
let tuneFailed = false;
function saveTune(m) {
  const key = tuneKey(m), [look, theme] = key.split("-"), values = { ...tuneSets[key] };
  clearTimeout(tuneTimers[key]);
  tuneTimers[key] = setTimeout(() => {
    fetch("api/settings/waves", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ look, theme, values }) })
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); })
      .catch(e => { if (!tuneFailed) { tuneFailed = true; console.warn(`kaiusap-map: couldn't save the waves' tuning to the settings file (${e.message})`); } });
  }, 300);
}
// The settings file's values, over the built-in ones. Without them (an older server, a fetch that fails) the map
// keeps the built-in values and shows no sliders.
fetch("api/settings").then(r => r.ok ? r.json() : null).then(s => {
  const w = s?.waves;
  if (!w) return;
  for (const key of Object.keys(tuneSets)) {
    const [look, theme] = key.split("-"), v = w[look]?.[theme] || {};
    for (const [k, [lo, hi]] of Object.entries(TUNE[look])) if (Number.isFinite(v[k])) tuneSets[key][k] = Math.min(hi, Math.max(lo, v[k]));
  }
  tuning = w.tuning === true;
  showTune();
}).catch(() => {});
tuneEl.querySelectorAll("input[type=range]").forEach(input => input.addEventListener("input", () => {
  const mode = waveShown(), k = input.id.slice(5);
  if (mode === "off") return;
  tune[mode][k] = +input.value;
  tuneShow(input, k, tune[mode][k]);
  saveTune(mode);
  if (!waveFrame) drawWaves();
}));
document.getElementById("tune-reset").addEventListener("click", () => {
  const mode = waveShown();
  if (mode === "off") return;
  Object.assign(tune[mode], TUNED[tuneKey(mode)]);
  saveTune(mode);
  showTune();
});
waveButtons.forEach(b => b.addEventListener("click", () => {
  if (b.dataset.waves === waveMode) return;
  waveMode = b.dataset.waves;
  try { localStorage.setItem("waves", waveMode); } catch (e) {}
  stopWaves(); showWaveOpt(); wakeWaves();
}));
bounceOpt.addEventListener("change", e => {
  waveBounce = e.target.checked;
  try { localStorage.setItem("waves-bounce", waveBounce ? "1" : "0"); } catch (err) {}
});
stillMotion.addEventListener("change", () => { showWaveOpt(); stillMotion.matches ? stopWaves() : wakeWaves(); });
document.addEventListener("visibilitychange", () => document.hidden ? pauseWaves() : wakeWaves());
showWaveOpt();
function updateNodes() {
  showPinControls();
  const lt = lighting();
  nodeSel.attr("class", d => `node ${lt && !lt.near.has(d.id) ? "dimmed" : ""} ${d.named ? "" : "unnamed"} ${d.state === "stored" ? "off" : ""} ${d.released ? "released" : ""} ${selected?.type === "node" && selected.d === d ? "selected" : ""} ${picked.has(d) ? "picked" : ""}`)
    .attr("aria-label", d => `${label(d)}, ${d.provider}, ${statusText(d)}${runningText(d) ? ", running " + runningText(d) : ""}${moonsShown(d).on.length ? `, ${moonsShown(d).on.length + moonsShown(d).more} spawned agents under way` : ""}`);
  nodeSel.select(".body").attr("r", d => d.r).attr("fill", d => css(providerOf(d.provider).fill));
  // Only a session mail can reach is ringed: green, or dashed grey when its tmux session is detached. One kaiusap
  // can't reach has no ring at all (its faded body says it), so the map stays uncluttered.
  nodeSel.select(".ring").attr("r", d => d.r + 4).attr("class", d => `ring ${d.state}`)
    .attr("display", d => d.state === "reachable" || d.state === "detached" ? null : "none");
  nodeSel.select(".pick").attr("r", d => d.r * 2 + 10)
    .attr("display", d => picked.has(d) || (selected?.type === "node" && selected.d === d) ? null : "none");
  // Re-draw a mark only when its provider or size changes.
  nodeSel.select(".glyph").each(function (d) {
    const m = markOf(d), want = m ? `${m}:${d.r}` : "";
    if (this.dataset.mark === want) return;
    this.dataset.mark = want;
    this.innerHTML = want ? markSvg(m, d.r * 2 * 0.55) : "";
  });
  nodeSel.select(".label").attr("y", d => d.r + 17 + orbitRoom(d)).text(label);
  drawMoons();
  layDots();
  if (treeReady) renderTree();
  nodeSel.select(".pin").attr("cx", d => -d.r * 0.7).attr("cy", d => -d.r * 0.7).attr("display", d => d.pinned ? null : "none");
  nodeSel.select(".badge").each(function (d) {
    const b = d3.select(this).attr("transform", `translate(${d.r * 0.75},${-d.r * 0.75})`);
    const items = [];
    if (d.waiting) items.push({ t: "!", c: "--color-secondary", tc: "--color-text-on-secondary" });
    if (d.unread) items.push({ t: d.unread, c: "--color-primary", tc: "--color-text-on-primary" });
    const s = b.selectAll("g").data(items).join(e => { const g = e.append("g"); g.append("circle").attr("r", 7.5); g.append("text"); return g; })
      .attr("transform", (x, i) => `translate(${i * 13},0)`);
    s.select("circle").attr("fill", x => css(x.c));
    s.select("text").text(x => x.t).attr("fill", x => css(x.tc));
  });
  for (const s of [linkSel, headSel]) s?.classed("selected", l => selected?.type === "link" && selected.d === l)
    .classed("traced", l => traced?.k === key(l));
}

function hullPoints(members) {
  const pts = [];
  for (const d of members) for (let a = 0; a < 8; a++) {
    const t = a / 8 * Math.PI * 2, r = d.r + 22 + orbitRoom(d);
    pts.push([d.x + Math.cos(t) * r, d.y + Math.sin(t) * r]);
  }
  return d3.polygonHull(pts);
}
const hullLine = d3.line().curve(d3.curveCatmullRomClosed.alpha(0.6));

function ticked() {
  // No bounding box: a node can be dragged and pinned anywhere; the x and y forces keep free nodes central.
  const groups = d3.groups(vNodes, d => d.project).map(([p, m]) => ({ p, m, hull: hullPoints(m) }));
  hullSel = gHull.selectAll("g").data(groups, g => g.p).join(e => { const g = e.append("g"); g.append("path").attr("class", "hull"); const t = g.append("text").attr("class", "hull-label"); t.append("tspan"); t.append("title"); return g; });
  hullSel.select("path").attr("d", g => hullLine(g.hull));
  // The label is the directory's name, or more of its path where two islands share a name; the title gives it whole.
  hullSel.select("tspan").text(g => groupLabel(g.p));
  hullSel.select("title").text(g => g.p.replace(/^\/Users\/[^/]+/, "~"));
  hullSel.select("text").attr("x", g => d3.min(g.hull, p => p[0]) + 6).attr("y", g => d3.min(g.hull, p => p[1]) - 6);
  const pos = sel => sel.attr("x1", l => l.source.x).attr("y1", l => l.source.y).attr("x2", l => l.target.x).attr("y2", l => l.target.y);
  pos(linkSel); pos(hitSel);
  drawHeads();
  // flow runs from the sender toward the session that owes the reply
  // select (not selectAll) passes each pair's current link down to its lines.
  flowSel.each(function (h) {
    const b = byId.get(h.o), a = other(h.l, h.o), k = hook(a, b), g = d3.select(this).attr("display", k ? null : "none");
    h.k = k;
    if (!k) return;
    g.selectAll("path").attr("d", k.d);
    g.select("polygon").attr("points", k.arrow);
  });
  nodeSel.attr("transform", d => `translate(${d.x},${d.y})`);
  wakeOwed();
  waveMaskDirty = true; wakeWaves(); // the islands have moved
}
// The hook's geometry (kaiusap-DS "Owes a reply", with the legs moved off the line): the sending leg runs
// `side` px to one side of the line, from just outside the asker's ring to 10px past the owing node's ring; a turn
// of that radius brings it to the same distance on the other side, and the reply leg arcs back toward the asker. The
// arc runs from the turn to just outside the asker's ring, bowing outward (away from the sending leg) by a twelfth
// of that run (3 to 14px), but only its first `back` share by length is drawn: the arrowhead's tip ends there, still on
// the arc, heading for the asker. The arrowhead is 12px long and 8px wide. None when the two rings nearly touch.
const HOOK = { side: 5, turn: 10, back: 0.8, bow: 1 / 12, bowMin: 3, bowMax: 14, arrow: 12, half: 4 };
function hook(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  const ra = a.r + 4 + 6, rb = b.r + 4 + HOOK.turn;
  if (!len || len - ra - rb < 4) return null;
  const u = [dx / len, dy / len], n = [-u[1], u[0]], f = v => v.toFixed(1);
  const g = HOOK.side, S = [a.x + u[0] * ra - n[0] * g, a.y + u[1] * ra - n[1] * g];
  const P = [b.x - u[0] * rb - n[0] * g, b.y - u[1] * rb - n[1] * g], P2 = [P[0] + n[0] * 2 * g, P[1] + n[1] * 2 * g];
  // The whole arc: a quadratic curve from P2 to F, beside the line at the asker's ring, whose control point C sits
  // outward of the midpoint by twice the bow, so the curve's peak is the bow.
  const F = [a.x + u[0] * ra + n[0] * g, a.y + u[1] * ra + n[1] * g], run = len - ra - rb;
  const h = Math.min(HOOK.bowMax, Math.max(HOOK.bowMin, run * HOOK.bow));
  const C = [(P2[0] + F[0]) / 2 + n[0] * 2 * h, (P2[1] + F[1]) / 2 + n[1] * 2 * h];
  const at = t => [0, 1].map(i => (1 - t) ** 2 * P2[i] + 2 * (1 - t) * t * C[i] + t * t * F[i]);
  // Walk the arc to find where the drawn part ends: the arrowhead's base E sits an arrow's length before the tip,
  // which is `back` of the arc's length from P2.
  const N = 48, pts = d3.range(N + 1).map(i => at(i / N)), acc = [0];
  for (let i = 1; i <= N; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const tAt = s => { const i = Math.max(1, d3.bisectLeft(acc, s)), k = (s - acc[i - 1]) / ((acc[i] - acc[i - 1]) || 1); return (i - 1 + Math.min(1, k)) / N; };
  const tip = acc[N] * HOOK.back, te = tAt(Math.max(0, tip - HOOK.arrow)), E = at(te), T = at(tAt(tip));
  // The drawn part, P2 to E, as its own quadratic (de Casteljau split at te).
  const C1 = [P2[0] + (C[0] - P2[0]) * te, P2[1] + (C[1] - P2[1]) * te];
  // The drawn part measured by length, for the dots that travel it.
  const q = t => [0, 1].map(i => (1 - t) ** 2 * P2[i] + 2 * (1 - t) * t * C1[i] + t * t * E[i]);
  const qs = d3.range(33).map(i => q(i / 32)), qa = [0];
  for (let i = 1; i <= 32; i++) qa.push(qa[i - 1] + Math.hypot(qs[i][0] - qs[i - 1][0], qs[i][1] - qs[i - 1][1]));
  const backAt = s => { const i = Math.min(32, Math.max(1, d3.bisectLeft(qa, s))), w = (s - qa[i - 1]) / ((qa[i] - qa[i - 1]) || 1); return [qs[i - 1][0] + (qs[i][0] - qs[i - 1][0]) * w, qs[i - 1][1] + (qs[i][1] - qs[i - 1][1]) * w]; };
  const el = Math.hypot(T[0] - E[0], T[1] - E[1]) || 1, v = [(T[0] - E[0]) / el, (T[1] - E[1]) / el], m = [-v[1], v[0]];
  return {
    d: `M${f(S[0])} ${f(S[1])}L${f(P[0])} ${f(P[1])}A${g} ${g} 0 0 1 ${f(P2[0])} ${f(P2[1])}`,
    backLen: qa[32], backAt,
    arrow: `${f(T[0])},${f(T[1])} ${f(E[0] + m[0] * HOOK.half)},${f(E[1] + m[1] * HOOK.half)} ${f(E[0] - m[0] * HOOK.half)},${f(E[1] - m[1] * HOOK.half)}`,
  };
}
// The session the line's newest message went to, or null.
function lastTo(l) {
  if (!l.messages?.length) return null;
  const m = l.messages.reduce((a, b) => (b.ago <= a.ago ? b : a)), id = m.toNode ?? m.to;
  return id === nid(l.source) ? l.source : id === nid(l.target) ? l.target : null;
}
// A line, its open arrowhead and its chevrons as one filled shape: drawn apart, translucent parts darken where they
// overlap or leave a gap where they don't. The arrowhead's point sits `gap` outside the recipient's circle;
// chevrons point the same way along the line, one at its middle and on a long line one every `every` px on screen,
// evenly spaced between the sender's ring and the arrowhead. Each chevron heads the piece of line behind it, which
// fills the angle up to its point, and the next piece starts `sep` px clear of that point, with a wedge cut out of
// its end at the chevron's angle: a run of arrows, each nested in the next. Their wings
// reach `wing` px past the line's edge at most (the arrowhead's at least `half` px each side), at the arrowhead's
// angle; a chevron's arms are as thick as the line within `arm` px, so a quiet line's chevrons stay light. A line
// with a reply owed has no chevrons (the hook beside it runs its length), nor does a very short one. No arrowhead
// at all when the two circles nearly touch.
const HEAD = { gap: 6, long: 6, half: 5, wing: 3, stroke: 2, sep: 1.25, every: 400, arm: [0.6, 1.25] };
function head(l) {
  const b = lastTo(l), a = b && (b === l.source ? l.target : l.source);
  if (!b?.r) return null;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy), tip = b.r + HEAD.gap, c = widthScale(l.count) / 2;
  const half = Math.max(HEAD.half, c + HEAD.wing), long = HEAD.long * half / HEAD.half, r = HEAD.stroke / 2;
  if (!len || len - a.r - HEAD.gap < tip + long + 4) return null;
  // Points are d px back from the recipient's centre and w px to one side.
  const u = [dx / len, dy / len];
  const p = (d, w) => `${(b.x - u[0] * d - u[1] * w).toFixed(2)} ${(b.y - u[1] * d + u[0] * w).toFixed(2)}`;
  // A piece of line from d1 with an open arrowhead at its end, pointing at t: `hw` px each side, `lg` px long, arms
  // `rr` px either side of centre. The line's edge meets the arrowhead's inner edge at `join`. Every arrowhead has
  // the same angle (sn, cs). A notched piece follows a chevron: its end is a wedge whose point is at d1 and whose
  // sides run parallel to that chevron's.
  const sn = HEAD.half / Math.hypot(HEAD.half, HEAD.long), cs = HEAD.long / Math.hypot(HEAD.half, HEAD.long);
  const arrow = (d1, notch, t, hw, lg, rr) => {
    const A = `A${rr} ${rr} 0 0 0 `, join = t + (rr + c * cs) / sn, e = t + lg, d0 = notch ? d1 + c * cs / sn : d1;
    return `M${p(d0, c)}L${p(join, c)}L${p(e + rr * sn, hw - rr * cs)}${A}${p(e - rr * sn, hw + rr * cs)}`
      + `L${p(t - rr * sn, rr * cs)}${A}${p(t - rr * sn, -rr * cs)}L${p(e - rr * sn, -hw - rr * cs)}`
      + `${A}${p(e + rr * sn, -hw + rr * cs)}L${p(join, -c)}L${p(d0, -c)}${notch ? `L${p(d1, 0)}` : ""}Z`;
  };
  const mh = c + Math.min(HEAD.wing, Math.max(1.5, 1.5 * c + 1)), ml = HEAD.long * mh / HEAD.half;
  const mr = Math.min(HEAD.arm[1], Math.max(HEAD.arm[0], c)), end = tip + long + r;
  // The run between the sender's ring and the arrowhead's back, and how many chevrons fit, at the current zoom.
  const to = len - a.r - HEAD.gap, run = to - end, n = l.owers?.size || l.open ? 0
    : run < 3 * ml + 4 * HEAD.sep ? 0 : Math.max(1, Math.round(run * drawnK / HEAD.every) - 1);
  // From the sender to the recipient: an arrow to each chevron, then the last one to the arrowhead.
  let d = len, out = "";
  for (let i = n; i >= 1; i--) {
    const t = end + run * i / (n + 1) - ml / 2;
    out += arrow(d, i < n, t, mh, ml, mr);
    d = t - (mr + HEAD.sep) / sn;
  }
  return out + arrow(d, n > 0, tip, half, long, r);
}
// The lines with arrowheads, at the current zoom: the plain line is hidden where its arrowhead is drawn.
let drawnK = 1;
function drawHeads() {
  if (!linkSel) return;
  drawnK = d3.zoomTransform(svg.node()).k;
  linkSel.attr("display", l => (l.head = head(l)) ? "none" : null);
  headSel.attr("display", l => l.head ? null : "none").attr("d", l => l.head);
}
function other(l, id) { return l.source.id === id ? l.target : l.source; }
// The reply still owed: dashes leave the turn at the sending dashes' speed (12px/s, 11px apart) and ease out along
// the arc, slowing, shrinking to dots and fading to nothing at the arrowhead. Under reduced motion they hold still,
// shrinking and fading the same way. The loop runs only while a reply is owed and motion is allowed: with no
// hook, or under reduced motion, it draws once and stops, and wakeOwed starts it again when the hooks move
// (every tick of the layout) or the motion setting changes.
const OWED_DOTS = { gap: 11, speed: 12.2, dash: 4 };
let owedFrame = 0;
function wakeOwed() { if (!owedFrame) owedFrame = requestAnimationFrame(animateOwed); }
function animateOwed(now) {
  owedFrame = 0;
  let owed = false;
  flowSel?.each(function (h) {
    const k = h.k;
    if (!k) return;
    owed = true;
    // Two sessions almost touching leave no room for the dashes, only the arrowhead.
    if (k.backLen < 1) { d3.select(this).select(".flow-dots").selectAll("line").remove(); return; }
    const L = k.backLen, n = Math.max(2, Math.round(2 * L / OWED_DOTS.gap)), period = 2 * L / OWED_DOTS.speed * 1000;
    const base = stillMotion.matches ? 0 : now / period;
    d3.select(this).select(".flow-dots").selectAll("line").data(d3.range(n)).join("line")
      .each(function (i) {
        const p = (base + i / n) % 1, s = L * (1 - (1 - p) ** 2), half = OWED_DOTS.dash * (1 - p) / 2;
        const p0 = k.backAt(Math.max(0, s - half)), p1 = k.backAt(Math.min(L, s + half));
        this.setAttribute("x1", p0[0].toFixed(1)); this.setAttribute("y1", p0[1].toFixed(1));
        this.setAttribute("x2", p1[0].toFixed(1)); this.setAttribute("y2", p1[1].toFixed(1));
        this.setAttribute("opacity", (0.9 * (1 - p)).toFixed(2));
      });
  });
  if (owed && !stillMotion.matches) wakeOwed();
}
stillMotion.addEventListener("change", wakeOwed);

// ---------- moons: spawned agents ----------
// An agent a session spawned is drawn as a small moon on that session's orbit, never as a session of its own. The
// rows are kaiusap's (0.6.0 on), as the server passes them: { session_key, provider, spawned_by, kind, label,
// started_at, ended_at (null while it runs, and again if it's given more work), end_status ("completed", "failed",
// "stopped", or null: not known), activity }. Any of them but the first three can be null.
// A moon that moves is running. One waiting on you, or with an error, stops where it is and takes that state's colour
// and sign, and the others pass behind it. An idle one, or one whose state isn't known, stops too, as an outline. One
// that ends fades out; the session's panel still lists it. A moon whose own agent needs you shows that agent's sign.
// Past MOONS.most, a "+n" bead stands for the rest. Only a session's own agents (level 1) have moons; an agent's
// agents (level 2 on) are in the panel, under it. Orbits hold still under the pointer, so a moon can be read and
// clicked, and always under reduced motion. The loop runs only while a moon moves, and the browser stops it while the
// tab is hidden.
// turn: seconds for one orbit (4 since 2026-12-17, the owner's choice with the Water look's wake: see MOON_WAKE);
// apart: radians between stopped moons
const MOONS = { most: 6, r: 4.5, sign: 6, turn: 4, apart: 0.55 };
const moonAt = new Map(); // where each moon is on its orbit, by key, in radians
let moonPick = null;      // the spawned agent picked on the map or in the panel, by key
const moonStop = a => a.activity?.state === "error" ? "error" : waitingOn(a).length || a.activity?.state === "blocked" ? "wait" : !a.activity ? "unknown" : a.activity.state === "idle" ? "idle" : "";
// The first of an agent's own agents, at any level below it, that needs you: waiting first, then an error.
const kidNeeding = a => {
  const all = as => as.flatMap(k => [k, ...all(k.kids)]), live = all(a.kids).filter(k => !k.ended_at);
  return live.find(k => moonStop(k) === "wait") || live.find(k => moonStop(k) === "error") || null;
};
// How its moon looks: its own state when that needs you, else that of an agent below it that does, which has no moon.
const moonLook = a => { const own = moonStop(a), kid = own === "wait" || own === "error" ? null : kidNeeding(a); return kid ? moonStop(kid) : own; };
const moonNeeds = a => ["error", "wait"].includes(moonLook(a));
// What an agent that hasn't ended is doing, in words.
const moonDoing = a => ({ error: "error", idle: "idle", unknown: "state not known", wait: `waiting on ${waitingOn(a).map(w => WAIT[w] || w).join(" and ") || "you"}` }[moonStop(a)] || "running");
const moonEnded = a => ({ failed: "failed", stopped: "stopped" }[a.end_status] || (a.end_status === "completed" ? "finished" : "ended"));
const waitingOn = a => a.activity?.waiting_on || [];
const runningKids = a => a.kids.filter(k => !k.ended_at).length;
// Attach the flat rows to these sessions, each at the top of its spawned_by chain, newest first, unknown start times
// last. A row whose parent isn't on the map isn't drawn.
function attachMoons(ns, rows) {
  const all = new Map(rows.map(a => [a.session_key, { ...a, kids: [] }]));
  const tops = new Map(ns.map(n => [n.session_key || n.id, n]));
  for (const n of ns) n.moons = [];
  const newest = [...all.values()].sort((a, b) => (tms(b.started_at) || 0) - (tms(a.started_at) || 0));
  for (const a of newest) (tops.get(a.spawned_by)?.moons || all.get(a.spawned_by)?.kids)?.push(a);
  for (const id of moonAt.keys()) if (!all.has(id) && !id.endsWith("+more")) moonAt.delete(id);
}
// Those on the orbit: the running ones, with any that need you first, so the cap never hides one.
function moonsShown(d) {
  if (!opts.spawned || !d.moons) return { on: [], more: 0 };
  const live = d.moons.filter(a => !a.ended_at || kidNeeding(a)).sort((a, b) => moonNeeds(b) - moonNeeds(a));
  return { on: live.slice(0, MOONS.most), more: Math.max(0, live.length - MOONS.most) };
}
const orbitOf = d => d.r + 14;
function moonText(a) {
  const kids = runningKids(a), need = moonNeeds(a) && moonLook(a) !== moonStop(a) ? kidNeeding(a) : null;
  return `${a.label || a.kind || "Spawned agent"}: ${a.ended_at ? moonEnded(a) : moonDoing(a)}${need ? `; its agent "${need.label || need.kind || "unnamed"}": ${moonDoing(need)}` : kids ? `, with ${kids} of its own` : ""}`;
}
function drawMoons() {
  nodeSel.select(".moons").each(function (d) {
    const { on, more } = moonsShown(d), g = d3.select(this);
    g.selectAll("circle.orbit").data(on.length ? [d] : []).join("circle").attr("class", "orbit").attr("r", orbitOf(d));
    // Stopped moons come last, so they're drawn over the moving ones. The order is set here, not by moving drawn moons:
    // a redraw falls between a press and its click, and a moon moved then would lose the click.
    const halted = m => !!m.a && !!moonLook(m.a);
    const items = on.map(a => ({ id: a.session_key, a })).concat(more ? [{ id: `${d.id}+more`, more }] : []).sort((a, b) => halted(a) - halted(b));
    const sel = g.selectAll("g.moon:not(.gone)").data(items, m => m.id).join(e => {
      const m = e.append("g").attr("class", "moon");
      m.append("circle").attr("class", "moon-hit").attr("r", 11);
      m.append("circle").attr("class", "moon-body");
      m.append("text").attr("class", "moon-sign");
      m.append("text").attr("class", "moon-label");
      m.on("click.moon", (ev, x) => {
        if (ev.metaKey || ev.ctrlKey || pressed) return; // those still pick the session
        ev.stopPropagation();
        pickMoon(d, x.a?.session_key || null);
      });
      return m;
    }, u => u, x => x.classed("gone", true).transition().duration(stillMotion.matches ? 0 : 900).style("opacity", 0).remove());
    sel.each(function (m) {
      const s = d3.select(this), stop = m.a ? moonLook(m.a) : "";
      const sign = m.more ? `+${m.more}` : stop === "wait" ? "!" : stop === "error" ? "×" : "";
      s.attr("class", `moon ${stop} ${m.more ? "more" : ""} ${m.a && moonPick === m.id ? "on" : ""}`);
      s.select(".moon-body").attr("r", m.more ? 7.5 : sign ? MOONS.sign : MOONS.r)
        .style("fill", m.more || stop ? null : css(providerOf(m.a.provider || d.provider).fill))
        .style("stroke", (stop === "idle" || stop === "unknown") && moonPick !== m.id ? css(providerOf(m.a.provider || d.provider).fill) : null);
      s.select(".moon-sign").text(sign);
      s.select(".moon-label").text(m.more ? `${m.more} more under way` : moonText(m.a));
    });
    d.moonItems = items;
  });
  placeMoons(0);
  wakeMoons();
}
let moonFrame = 0, moonLast = 0;
function wakeMoons() { if (!moonFrame && !stillMotion.matches) { moonLast = 0; moonFrame = requestAnimationFrame(moonTick); } }
function moonTick(now) {
  moonFrame = 0;
  const dt = moonLast ? Math.min(0.1, (now - moonLast) / 1000) : 0;
  moonLast = now;
  if (placeMoons(dt) && !stillMotion.matches) moonFrame = requestAnimationFrame(moonTick);
  if (!waveFrame && waveMode === "water") wakeWaves(); // a moving moon may have come on screen, or started again
}
// Move each orbit on by dt seconds. Moving moons keep evenly apart, easing to their new places as others come and go;
// a stopped one keeps its place, unless another stopped one or the session's badges are already there. Returns whether any moon moves.
function placeMoons(dt) {
  let moving = false;
  nodeSel?.each(function (d) {
    const items = d.moonItems;
    if (!items?.length) { d.moonGo = []; return; }
    const go = items.filter(m => m.more || !moonLook(m.a)), halt = items.filter(m => m.a && moonLook(m.a));
    d.moonGo = go; // the moving ones, in order, for the Water look's wake (moonArcs)
    if (go.length) moving = true;
    const full = Math.PI * 2, round = x => ((x + Math.PI) % full + full) % full - Math.PI;
    if (d.moonTurn == null) d.moonTurn = d3.sum(d.id, c => c.charCodeAt(0)) % 63 / 10; // so orbits aren't all in step
    if (!d.moonHold && !stillMotion.matches) d.moonTurn = (d.moonTurn + dt * full / MOONS.turn) % full;
    const kept = d.moonHold && items.every(m => moonAt.has(m.id)); // held: no moon changes place
    if (!kept) go.forEach((m, i) => {
      const want = d.moonTurn + i * full / go.length, at = moonAt.get(m.id);
      moonAt.set(m.id, at == null || stillMotion.matches ? want : at + round(want - at) * Math.min(1, dt * 4));
    });
    const taken = stillMotion.matches ? go.map(m => moonAt.get(m.id)) : [];
    // The session's own badges sit up and to the right; a stopped moon beside them would read as one more.
    const badge = d.unread || d.waiting ? -Math.PI / 4 : null, near = at => badge != null && Math.abs(round(badge - at)) < 1;
    if (!kept) for (const m of halt) {
      let at = moonAt.get(m.id) ?? -Math.PI * 0.75;
      for (let i = 0; i < 12 && (near(at) || taken.some(t => Math.abs(round(t - at)) < MOONS.apart)); i++) at += MOONS.apart;
      moonAt.set(m.id, at); taken.push(at);
    }
    const R = orbitOf(d);
    d3.select(this).select(".moons").selectAll("g.moon:not(.gone)").each(function (m) {
      const a = moonAt.get(m.id), x = Math.cos(a) * R, y = Math.sin(a) * R, left = x < 0;
      this.setAttribute("transform", `translate(${x.toFixed(2)},${y.toFixed(2)})`);
      // Its name, shown under the pointer, reads outward from the session.
      const t = this.querySelector(".moon-label");
      t.setAttribute("x", left ? -12 : 12); t.style.textAnchor = left ? "end" : "start";
    });
  });
  return moving;
}
stillMotion.addEventListener("change", () => { placeMoons(0); wakeMoons(); });
// A picked moon selects its session, with its row marked in the panel; the "+n" bead opens the list.
function pickMoon(d, id) {
  if (picked.size) setPicked(new Set(), false);
  select({ type: "node", d });
  moonPick = id;
  // The list opens for it, and so does each agent above it, so its row shows.
  moonsHeld = d.id;
  const path = (as, k) => { for (const a of as) { if (a.session_key === k) return []; const p = path(a.kids, k); if (p) return [a.session_key, ...p]; } return null; };
  for (const k of (id && path(d.moons || [], id)) || []) moonKids.set(k, true);
  select(selected);
  panel.querySelector(id ? `[data-moon="${CSS.escape(id)}"]` : ".moon-list")?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
}
// A session's spawned agents in its panel: the running ones, then the finished ones, each with its own agents under it.
const span = ms => { const m = ms / 60000; return m < 1 ? `${Math.max(1, Math.round(ms / 1000))} s` : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`; };
// The list opens and closes from its heading, as last left in this browser; until then it's open while any agent
// runs or needs you. An agent with agents of its own opens to them in place, like a conversation to its threads;
// as last left, else open when one under it needs you. Both are kept across redraws, which don't ease them again.
let moonsSaved = null;
try { moonsSaved = localStorage.getItem("moon-list"); } catch (e) {}
let moonsHeld = null;     // the session whose list a picked moon opened, until another is selected
const moonKids = new Map(); // agent key: its own agents open (true) or closed (false)
const kidsOpen = a => moonKids.has(a.session_key) ? moonKids.get(a.session_key) : !!kidNeeding(a);
function moonList(d) {
  if (!opts.spawned || !d.moons?.length) return "";
  const now = Date.now(), done = a => !!a.ended_at, flat = as => as.flatMap(a => [a, ...flat(a.kids)]);
  const num = { run: 0, wait: 0, error: 0, idle: 0, unknown: 0, over: 0 };
  for (const a of flat(d.moons)) num[done(a) ? "over" : moonStop(a) || "run"]++;
  const open = moonsHeld === d.id || (moonsSaved ? moonsSaved === "open" : num.run + num.wait + num.error > 0);
  let n = 0;
  const item = a => {
    const stop = done(a) ? "" : moonStop(a), began = tms(a.started_at), k = esc(a.session_key);
    const state = done(a) ? `${moonEnded(a)} ${ago((now - tms(a.ended_at)) / 60000)}${began ? `, ran ${span(tms(a.ended_at) - began)}` : ""}`
      : `${moonDoing(a)}${began ? `, started ${ago((now - began) / 60000)}` : ""}`;
    const name = `<i aria-hidden="true"></i>${esc(a.label || "Spawned agent")}`, kids = a.kids.length, id = `moon-kids-${n++}`, on = kids && kidsOpen(a);
    return `<li class="moon-item"><div class="moon-row ${done(a) ? `done ${moonEnded(a)}` : stop} ${moonPick === a.session_key ? "traced" : ""}" data-moon="${k}">${kids
      ? `<button type="button" class="conv-toggle" data-moon-kids="${k}" aria-expanded="${on}" aria-controls="${id}">${name}</button>`
      : `<span class="moon-name">${name}</span>`}<span class="moon-kind">${esc(a.kind || "")}</span><span class="sub">${esc(state)}</span></div>${kids
      ? `<ul class="list thread-list moon-kids" id="${id}"${on ? "" : " hidden"}>${a.kids.map(item).join("")}</ul>` : ""}</li>`;
  };
  return `<div class="moon-list"><button type="button" class="conv-toggle moon-head" data-moons aria-expanded="${open}" aria-controls="moon-body"><span class="eyebrow">Spawned agents</span></button><p class="note">${[num.run && `${num.run} running`, num.wait && `${num.wait} waiting on you`, num.error && `${num.error} with an error`, num.idle && `${num.idle} idle`, num.unknown && `${num.unknown} in a state not known`, num.over && `${num.over} ended`].filter(Boolean).join(", ")}</p>
    <ul class="list moon-body" id="moon-body"${open ? "" : " hidden"}>${[...d.moons].sort((a, b) => done(a) - done(b)).map(item).join("")}</ul></div>`;
}
// Opens or closes a list under its chevron: the chevron turns now, the list eases open or shut.
function disclose(b, el, open) {
  if (!el) return;
  b.setAttribute("aria-expanded", open);
  el.getAnimations().forEach(a => a.cancel());
  el.style.overflow = "";
  if (open) { el.hidden = false; ease(el, "height", 0, el.scrollHeight); return; }
  ease(el, "height", el.getBoundingClientRect().height, 0, () => { if (b.getAttribute("aria-expanded") === "false") el.hidden = true; });
}

// Dragging a picked session moves every picked session, keeping their spacing; each is pinned where it lands.
function togglePick(d) { const p = basePick(); p.has(d) ? p.delete(d) : p.add(d); setPicked(p); }

// On a touch screen there's no Cmd-click, so holding a finger still on a session toggles it in the pick.
// Moving the finger first makes it an ordinary drag; the click that may follow the press is swallowed.
const LONG_MS = 500, LONG_SLOP = 8;
function endPress() { if (press) { clearTimeout(press.timer); press = null; } }
addEventListener("pointermove", e => { if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > LONG_SLOP) endPress(); });
addEventListener("pointerup", e => { if (press && e.pointerId === press.id) endPress(); });
addEventListener("pointercancel", endPress);
function longPress(sel) {
  sel.on("pointerdown.long", (e, d) => {
    if (e.pointerType !== "touch" || !e.isPrimary) return endPress();
    endPress(); pressed = false;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY,
      timer: setTimeout(() => { press = null; pressed = true; togglePick(d); }, LONG_MS) };
  })
    // iOS would otherwise open its own menu on a long press.
    .on("contextmenu.long", e => { if (pressed || press) e.preventDefault(); });
}

function drag() {
  let group = [];
  return d3.drag()
    .filter(e => !e.ctrlKey && !e.button && !spaceHeld)
    .on("start", (e, d) => {
      if (!e.active) sim.alphaTarget(0.3).restart();
      group = (picked.has(d) ? [...picked].filter(n => vNodes.includes(n)) : [d]).map(n => ({ n, dx: n.x - d.x, dy: n.y - d.y }));
      group.forEach(({ n }) => { n.fx = n.x; n.fy = n.y; });
      // A mouse only: touch has no hover fading, so a finger's drag doesn't start any.
      if (e.sourceEvent instanceof MouseEvent) { held = d; highlight(d); }
    })
    .on("drag", e => { group.forEach(({ n, dx, dy }) => { n.fx = e.x + dx; n.fy = e.y + dy; }); })
    .on("end", e => {
      if (!e.active) sim.alphaTarget(0);
      group.forEach(({ n }) => { n.pinned = true; }); updateNodes(); saveLayout();
      // Let go: keep the fading only if the pointer is still over a session.
      if (held) {
        held = null;
        const over = document.elementFromPoint(e.sourceEvent.clientX, e.sourceEvent.clientY)?.closest(".node");
        highlight(over ? d3.select(over).datum() : null);
      }
    });
}

// Hovering a session fades what isn't connected to it. Hovering one in a box selection fades what isn't
// connected to any selected session.
function highlight(d) {
  lit = d?.id ?? null;
  const lt = lighting();
  nodeSel.classed("dimmed", n => !!lt && !lt.near.has(n.id));
  for (const s of [linkSel, headSel]) s.classed("dimmed", l => !!lt && lt.dimLink(l));
}

// ---------- live data ----------
function liveState(n) {
  if (!n.handle) return "unnamed"; // can't receive mail, so no reachability ring
  if (n.reachable && n.detached) return "detached";
  if (n.reachable) return "reachable";
  return "stored";
}
function fromLive(n) {
  return {
    ...n, project: n.group, groupLabel: n.group_label, named: !!n.handle,
    // kaiusap lists a stopped session with no handle only while it still holds open mail.
    holdsMail: !n.handle && n.where === "not_running",
    state: liveState(n), reason: n.why_not || (n.where === "not_running" ? "not running" : n.where === "unknown" ? "state unknown" : null),
    unread: n.unread || 0,
    // A turn waiting on the user, from kaiusap's activity: what it waits on.
    waiting: n.activity?.state === "blocked" ? (n.activity.waiting_on?.length ? n.activity.waiting_on : ["user"]) : null,
  };
}
// Lines from `messages`: one per pair of sessions on the map. A handle that has mail but isn't in `who`
// or `sessions` has been released or changed. Its mail stays with the session it was on: the session whose
// kaiusap `formerly` lists it (for an older kaiusap, the session its newest mail came
// from), when that session is still on the map under a new handle or none. That mail is drawn on that session's
// node, which lists the old handle under "Formerly"; the messages keep the handles they were sent with. A released
// handle whose session isn't on the map gets a faded node of its own in "released handles". Either way its
// mail leaves the map once its newest message is RELEASED_DAYS old.
// Who owes a reply follows kaiusap's answerable_by (mail belongs to the persona, so a reply owed under
// an old handle is answered under the new one), falling back to the node holding `to` when it's null, off the
// map, or missing (an older kaiusap).
// A message names its two personas by session key:
// from_persona_session_key sent it, to_persona_session_key owes it. A line joins those nodes, whatever handle
// either now holds or whoever took it since; the handle rules above apply only to an end whose key is missing
// or not on the map.
const RELEASED_DAYS = 7;
// "old-handle (changed, 11 Nov)": how and when kaiusap says the binding ended, when it says.
const formerText = f => esc(f.handle) + (f.how ? ` (${esc(f.how)}${f.at ? ", " + new Date(f.at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : ""})` : "");
function ghost(h, sessionKey) {
  return { id: h, handle: h, provider: Object.hasOwn(PROVIDERS, (sessionKey || "").split(":")[0]) ? sessionKey.split(":")[0] : "claude",
    session_key: null, project: "(released)", groupLabel: "released handles", named: true, released: true,
    state: "stored", reason: "released; no longer a handle", unread: 0, dir: null };
}
function buildLive(rawNodes, msgs, spawned) {
  const ns = rawNodes.map(fromLive);
  attachMoons(ns, spawned);
  const ids = new Set(ns.map(n => n.id));
  const now = Date.now(), pairs = new Map();
  const bySession = new Map(ns.filter(n => n.session_key).map(n => [n.session_key, n]));
  // The node of each end's persona, when kaiusap names it and it's on the map.
  const persona = (m, side) => bySession.get(m[side + "_persona_session_key"])?.id;
  // Each released handle's newest message, and the session it was on then.
  const lastSeen = new Map();
  const seen = (h, key, at) => { if (!ids.has(h) && !(lastSeen.get(h)?.at >= at)) lastSeen.set(h, { at, key }); };
  for (const m of msgs) {
    if (!m.from || !m.to || m.from === m.to) continue;
    const at = tms(m.at);
    if (!persona(m, "from")) seen(m.from, m.from_session_key, at);
    if (!persona(m, "to")) seen(m.to, m.to_session_key, at);
  }
  const gone = new Set([...lastSeen].filter(([, v]) => now - v.at > RELEASED_DAYS * 86400000).map(([h]) => h));
  const alias = new Map(); // old handle -> the node now holding its session
  // kaiusap's own record first: the newest ending of each handle no one holds now.
  const ended = new Map();
  for (const n of ns) for (const f of n.formerly || []) {
    if (!ids.has(f.handle) && !(tms(ended.get(f.handle)?.at) >= tms(f.at))) ended.set(f.handle, { at: f.at, node: n });
  }
  for (const [h, v] of ended) if (!gone.has(h)) alias.set(h, v.node.id);
  for (const n of ns) n.former = Array.isArray(n.formerly) ? n.formerly : [];
  for (const [h, v] of lastSeen) {
    if (gone.has(h) || alias.has(h)) continue;
    const holder = bySession.get(v.key);
    if (holder && !Array.isArray(holder.formerly)) { alias.set(h, holder.id); holder.former.push({ handle: h }); } // an older kaiusap
    else { ids.add(h); ns.push(ghost(h, v.key)); }
  }
  const at_ = h => alias.get(h) ?? h;
  // Each message's two nodes, set on it for the cards and the packets: fromNode sent it, toNode received it.
  for (const m of msgs) {
    m.fromNode = persona(m, "from") ?? (gone.has(m.from) ? null : at_(m.from));
    m.toNode = persona(m, "to") ?? (gone.has(m.to) ? null : at_(m.to));
  }
  const owner = m => persona(m, "to") ?? (m.answerable_by && ids.has(m.answerable_by) ? m.answerable_by : m.toNode);
  for (const m of msgs) {
    if (!m.fromNode || !m.toNode) continue; // a handle is the same at both ends only across two personas
    const [a, b] = [m.fromNode, m.toNode].sort();
    if (a === b) continue; // mail between a session's old and new handles
    let l = pairs.get(a + ">" + b);
    if (!l) pairs.set(a + ">" + b, l = { source: a, target: b, count: 0, lastAt: 0, open: null, openAt: 0, owers: new Set(), messages: [] });
    const at = tms(m.at);
    l.count++;
    l.lastAt = Math.max(l.lastAt, at);
    l.messages.push({ ...m, atMs: at, ago: (now - at) / 60000 });
    if (m.owed) { const o = owner(m), end = o === a || o === b ? o : m.toNode; l.owers.add(end); if (at >= l.openAt) { l.open = end; l.openAt = at; } }
  }
  const ls = [...pairs.values()];
  ls.forEach(l => { l.last = (now - l.lastAt) / 60000; });
  const owes = new Set(msgs.filter(m => m.owed).map(owner));
  ns.forEach(n => { n.owes = owes.has(n.id); });
  return { ns, ls };
}
// Ages are minutes before now; refresh them so fading and "x min ago" stay true.
function refreshAges() {
  const now = Date.now();
  for (const l of links) {
    if (!l.lastAt) continue;
    l.last = (now - l.lastAt) / 60000;
    l.messages.forEach(m => { m.ago = (now - m.atMs) / 60000; });
  }
}

// Merge new rows into the existing node objects so positions and pins survive a poll.
function applyNodes(incoming, newLinks = []) {
  const old = byId;
  const before = new Set(old.keys());
  nodes = incoming.map(n => {
    const prev = old.get(n.id);
    if (!prev) return n;
    for (const k of Object.keys(prev)) if (!(k in n) && !["x", "y", "vx", "vy", "fx", "fy", "pinned", "index", "moonTurn", "moonHold"].includes(k)) delete prev[k];
    return Object.assign(prev, n);
  });
  byId = new Map(nodes.map(n => [n.id, n]));
  links = newLinks;
  nodes.forEach(n => { n.r = radius(n); });
  const added = nodes.filter(n => !before.has(n.id));
  const removed = [...before].some(id => !byId.has(id));
  const fresh = seedPositions(added);
  if (selected?.type === "node") selected = byId.has(selected.d.id) ? { type: "node", d: byId.get(selected.d.id) } : null;
  if (selected?.type === "link") {
    const k = key(selected.d), l = links.find(x => key(x) === k);
    selected = l ? { type: "link", d: l } : null;
  }
  // Restored nodes only settle gently; a node with no saved place needs a real layout pass.
  render(fresh ? 0.6 : added.length || removed ? 0.1 : 0.05);
  select(selected);
}
// ---------- layout memory ----------
// Positions and pins are kept by the server, one layout for phones and one for everything else, so every
// open map of the same kind starts from the same layout; a pin, a pinned move or an unpin in one follows in
// the others. Each page sends only the sessions that changed, and nothing when nothing did. The zoom stays
// in this browser. This browser's localStorage keeps a copy too, used when the server doesn't keep layouts
// (an older one) and for the example data, which stays in the browser. Stored as pixels from the map's
// centre at a zoom of 1, so a layout keeps its shape and spacing in any window; fit and zoom see to the
// window's size. (Before 0.5.5 places were fractions of the window's map, so each window stretched the
// layout to its own shape and the physics spread it further each time; those are converted once, by the
// first page to load them.) Demo and live layouts are kept apart. Entries unseen for 30 days are dropped.
const LAYOUT_DAYS = 30;
const PHONE = matchMedia("(pointer: coarse) and (max-width: 760px)");
const screenKind = () => PHONE.matches ? "phone" : "desktop";
let kind = screenKind();
// This page's own id, so the server doesn't send its own pin changes back to it.
const tabId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
let serverLayout = false;  // the server keeps this page's layout
let switching = false;     // the screen changed kind: take the other layout's places as well as its pins
let sent = {};             // each session as the server has it, from this page or from the server
const layoutKey = () => demo ? "layout-demo" : "layout";
// Fractions of this page's map, as places were kept before 0.5.5, as pixels from its centre.
function fromFractions(entries) {
  const out = {};
  for (const [id, v] of Object.entries(entries || {})) out[id] = { ...v, x: +((v.x - 0.5) * W).toFixed(1), y: +((v.y - 0.5) * H).toFixed(1) };
  return out;
}
function loadLayout() {
  let l;
  try { l = JSON.parse(localStorage.getItem(layoutKey())); } catch (e) {}
  if (!l) return { nodes: {}, units: "px" };
  if (l.units !== "px") l = { ...l, nodes: fromFractions(l.nodes), units: "px" };
  return l;
}
let layout = { nodes: {} };
function saveLayout(leaving) {
  if (!nodes.length) return;
  const now = Date.now(), keep = {};
  for (const [id, v] of Object.entries(layout.nodes || {})) if (now - (v.t || 0) < LAYOUT_DAYS * 864e5) keep[id] = v;
  for (const n of nodes) if (n.x != null) keep[n.id] = { x: +(n.x - W / 2).toFixed(1), y: +(n.y - H / 2).toFixed(1), pinned: !!n.pinned, t: now };
  const t = d3.zoomTransform(svg.node());
  // The view's x is kept from the left edge of the strip between the panes (viewRect), as it was from the map's own
  // left edge before the map ran under the panes, so a view saved either way opens where it was.
  layout = { nodes: keep, units: "px", zoom: { x: Math.round(t.x - viewX0), y: Math.round(t.y), k: +t.k.toFixed(3) } };
  try { localStorage.setItem(layoutKey(), JSON.stringify(layout)); } catch (e) {}
  postLayout(keep, leaving === true);
}
// Send the server the sessions that differ from what it has: pinned or unpinned, or moved more than 2px.
// A pin change goes at once. The live map never quite settles (each update nudges it), so free sessions'
// places go at most every FREE_POST ms, and when the page is hidden or closed: other maps only read them
// when they load.
const FREE_POST = 30000;
let freePosted = 0;
function postLayout(entries, leaving = false) {
  if (!serverLayout || demo) return;
  const out = {};
  let pins = false;
  for (const [id, v] of Object.entries(entries)) {
    // The server refuses a whole save with a place it won't keep (a million pixels away), so leave those out.
    if (!(Math.abs(v.x) <= 1e6 && Math.abs(v.y) <= 1e6) || id.length > 200) continue;
    const s = sent[id], pinned = !!v.pinned;
    const moved = !s || Math.abs(v.x - s.x) > 2 || Math.abs(v.y - s.y) > 2;
    if (s && s.pinned === pinned && !moved) continue;
    out[id] = { x: v.x, y: v.y, pinned };
    if (s ? s.pinned !== pinned || pinned : pinned) pins = true;
  }
  const ids = Object.keys(out);
  if (!ids.length || (!pins && !leaving && Date.now() - freePosted < FREE_POST)) return;
  freePosted = Date.now();
  const was = {};
  for (const id of ids) { was[id] = sent[id]; sent[id] = out[id]; }
  const body = JSON.stringify({ key: kind, tab: tabId, units: "px", nodes: out });
  // keepalive lets a save made as the tab closes finish; it's limited to 64 KB. A save that didn't arrive
  // is sent again with the next one; one the server refused (4xx) isn't, since it would be refused again.
  const undo = () => { for (const id of ids) if (sent[id] === out[id]) { if (was[id]) sent[id] = was[id]; else delete sent[id]; } };
  fetch("api/layout", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60000 })
    .then(r => { if (r.status >= 500) undo(); }, undo);
}
// The server's layout for this page's kind of screen: all of it when the page connects, else other pages'
// pin changes. Pins are taken; free sessions keep settling here, so open maps never tug at each other.
function onLayout(m) {
  if (m.key !== kind || demo) return;
  serverLayout = true;
  const now = Date.now(), stamp = e => { const o = {}; for (const [id, v] of Object.entries(e)) o[id] = { ...v, t: now }; return o; };
  if (m.push) {
    Object.assign(sent, m.nodes);
    Object.assign(layout.nodes, stamp(m.nodes));
    return adoptPins(m.nodes, false);
  }
  if (!layoutLoaded) {
    // The page's first: no sessions yet. A new server layout starts from the one the server kept before 0.5.5,
    // converted by this page's map, else from this browser's own.
    layoutLoaded = true;
    const local = loadLayout();
    if (m.empty && m.legacy) local.nodes = stamp(fromFractions(m.legacy));
    layout = m.empty ? local : { nodes: stamp(m.nodes), units: "px", zoom: local.zoom };
    restoreZoom();
    sent = m.empty ? {} : { ...m.nodes };
    if (m.empty) postLayout(layout.nodes || {}, true);
    return;
  }
  // A reconnect, or the screen changed kind.
  sent = { ...m.nodes };
  Object.assign(layout.nodes, stamp(m.nodes));
  if (m.empty) {
    // The other kind's layout from before 0.5.5, converted, then saved as this page's.
    if (m.legacy) { const conv = fromFractions(m.legacy); Object.assign(layout.nodes, stamp(conv)); adoptPins(conv, switching); }
    switching = false; return saveLayout(true);
  }
  adoptPins(m.nodes, switching);
  switching = false;
}
// Take others' pins; with places, the free sessions' places too.
function adoptPins(entries, places) {
  let moved = false, freed = false;
  for (const n of nodes) {
    const v = entries[n.id];
    if (!v) continue;
    const x = W / 2 + v.x, y = H / 2 + v.y;
    if (v.pinned) {
      if (!n.pinned || Math.abs(x - n.fx) > 1 || Math.abs(y - n.fy) > 1) { n.x = n.fx = x; n.y = n.fy = y; n.pinned = true; moved = true; }
      continue;
    }
    if (n.pinned) { n.fx = n.fy = null; n.vx = n.vy = 0; n.pinned = false; freed = true; }
    if (places) { n.x = x; n.y = y; moved = true; }
  }
  if (!moved && !freed) return;
  updateNodes(); ticked();
  // Unpinning moves nothing, as it doesn't here.
  if (moved) sim.alpha(Math.max(sim.alpha(), 0.3)).restart();
}
// A phone turned wide, or a window narrowed on a touch screen: switch to the other layout.
PHONE.addEventListener("change", () => {
  if (screenKind() === kind) return;
  saveLayout(true);
  kind = screenKind();
  if (!serverLayout) return;
  serverLayout = false; switching = true; sent = {};
  if (es) { es.close(); es = null; connect(); }
});
function restoreZoom() {
  const z = layout.zoom;
  // Saved from the strip's left edge (saveLayout); with none, the layout's box (0..W) starts there too, not under the
  // left pane.
  const x0 = viewRect().x0;
  svg.call(zoom.transform, z ? d3.zoomIdentity.translate(x0 + z.x, z.y).scale(z.k) : d3.zoomIdentity.translate(x0, 0));
}
// Put a node back where it was last seen; true when it had a saved place.
function restorePosition(n) {
  const v = layout.nodes?.[n.id];
  if (!v) return false;
  n.x = W / 2 + v.x; n.y = H / 2 + v.y;
  if (v.pinned) { n.fx = n.x; n.fy = n.y; n.pinned = true; }
  return true;
}
sim.on("end.layout", () => saveLayout());
setInterval(() => { if (sim.alpha() > sim.alphaMin() && !document.hidden) saveLayout(); }, 5000);
addEventListener("pagehide", () => saveLayout(true));
document.addEventListener("visibilitychange", () => { if (document.hidden) saveLayout(true); });

// New nodes go to their saved place, else next to their group, else around a circle by group.
// Returns how many had no saved place.
function seedPositions(added) {
  const groups = [...new Set(nodes.map(n => n.project))];
  const fresh = added.filter(n => !restorePosition(n));
  for (const n of fresh) {
    const mates = nodes.filter(m => m.project === n.project && m.x != null && !added.includes(m));
    if (mates.length) {
      n.x = d3.mean(mates, m => m.x) + (rand() - 0.5) * 40;
      n.y = d3.mean(mates, m => m.y) + (rand() - 0.5) * 40;
    } else {
      const a = groups.indexOf(n.project) / groups.length * Math.PI * 2;
      n.x = W / 2 + Math.cos(a) * W * 0.28 + (rand() - 0.5) * 40;
      n.y = H / 2 + Math.sin(a) * H * 0.28 + (rand() - 0.5) * 40;
    }
  }
  return fresh.length;
}

// ---------- panel ----------
const panel = document.getElementById("panel");
const WHERE = { tmux: "in tmux", not_in_tmux: "running, not in tmux", background: "background session", hosted: "in an app", not_running: "not running", unknown: "unknown" };
// Where a session is, naming its host when kaiusap reports one: "in Claude", not "in an app".
function whereText(d) {
  const h = d.where === "hosted" && hostOf(d);
  return h ? `in ${h.name || "an app"}` : WHERE[d.where];
}
function statusText(d) {
  if (d.released) return "released; no longer a handle, past messages only";
  if (d.holdsMail) return "no handle; not running; holds open messages";
  const act = activityText(d);
  if (!d.named) return `no handle; ${whereText(d) || "state unknown"}${act ? `; ${act}` : ""}`;
  const base = d.state === "reachable" ? "reachable" : d.state === "detached" ? "reachable, detached tmux session"
    : `not reachable (${d.reason || "unknown"})`;
  return act ? `${base}, ${act}` : base;
}
// What a live session is doing, from kaiusap's activity: { state: idle | working | blocked | error, waiting_on:
// [approval, user_input], observed_at }, a snapshot as of observed_at. Null (not live, no signal from the
// provider, or the read failed) says nothing, never idle. Codex and Claude report it; OpenCode doesn't yet. The demo's `waiting`
// is a single word.
const WAIT = { approval: "an approval", user_input: "your input", input: "your input", user: "you" };
const waitList = d => (Array.isArray(d.waiting) ? d.waiting : d.waiting ? [d.waiting] : []);
const waitText = d => waitList(d).map(w => WAIT[w] || w.replace(/_/g, " ")).join(" and ");
function activityText(d) {
  if (waitList(d).length) return `waiting on ${waitText(d)}`;
  return { idle: "idle", working: "turn running", error: "the provider reports an error" }[d.activity?.state] || "";
}
function pill(d) {
  if (d.released) return `<span class="pill stored">released</span>`;
  // A turn waiting on you outranks how mail reaches the session, or that it has no handle: the status line
  // still says those.
  if (waitList(d).length) return `<span class="pill need">waiting on ${waitList(d).map(w => w === "approval" ? "approval" : w === "user" ? "you" : "input").join(" and ")}</span>`;
  if (!d.named) return `<span class="pill detached">no handle</span>`;
  if (d.state === "stored") return `<span class="pill stored">stored only</span>`;
  if (d.state === "detached") return `<span class="pill detached">detached</span>`;
  return `<span class="pill ok">reachable</span>`;
}
// Re-selecting the same thing (a poll, a minute tick) keeps the panel's scroll position.
let shown = null;
// `from` is the session whose panel opened this conversation; its panel offers a way back to it.
let backTo = null;
const selKey = s => !s ? "" : s.type === "node" ? `node:${s.d.id}` : s.type === "pick" ? "pick" : `link:${key(s.d)}`;
// Phones show one of Session and This machine at a time (see the dock, below). A session reached from the
// open dock's cards or lists keeps the dock open; one picked anywhere else opens Session.
let fromDock = false;
function select(s, from = null) {
  const same = shown !== null && selKey(s) === shown;
  if (!same) { focusMsg.clear(); backTo = from; traced = null; moonPick = null; moonsHeld = null; }
  if (!same && shown !== null && !fromDock) setMachine(!s);
  const top = panel.scrollTop;
  selected = s;
  shown = selKey(s);
  document.body.classList.toggle("nosel", !s); // a phone shows the sessions alone until one is picked
  updateNodes();
  if (!s) overview();
  else if (s.type === "node") sessionPanel(s.d);
  else if (s.type === "pick") pickPanel();
  else linkPanel(s.d);
  renderDock();
  if (treeReady) renderMachine();
  updateCentre();
  if (s) keyYields();
  if (same) panel.scrollTop = top;
}
// The machine summary always sits in a collapsible dock at the bottom of the panel,
// so it stays in one place (and in thumb's reach on a phone) whatever is selected.
// The sessions behind each summary card, in the order a click on the card visits them: unread by most
// mail, owed by the longest-waiting request, the others by handle.
function statSessions(kind) {
  const named = nodes.filter(n => n.named && !n.released), byId = (a, b) => d3.ascending(a.id, b.id);
  const owedSince = n => d3.min(links.filter(l => l.open === n.id), l => l.openAt || 0);
  const list = kind === "reach" ? named.filter(n => n.state !== "stored").sort(byId)
    : kind === "unread" ? named.filter(n => n.unread).sort((a, b) => b.unread - a.unread || byId(a, b))
    : kind === "owed" ? nodes.filter(n => n.owes).sort((a, b) => owedSince(a) - owedSince(b) || byId(a, b))
    : kind === "unnamed" ? nodes.filter(n => !n.named).sort(byId) : [];
  return list.filter(n => vNodes.includes(n));
}
// ---------- disclosure motion ----------
// Every chevron-led disclosure opens and closes the same way: height (and opacity, to or from nothing)
// eases over the dock's 0.22s --ease-out. No motion under prefers-reduced-motion.
const easeOut = () => getComputedStyle(document.documentElement).getPropertyValue("--ease-out").trim() || "ease-out";
function ease(el, prop, from, to, done) {
  if (reduced || !el) { done?.(); return null; }
  const fade = prop === "height" && (from === 0 || to === 0);
  const k = f => ({ [prop]: f + "px", ...(fade ? { opacity: f ? 1 : 0 } : {}) });
  el.style.overflow = "hidden";
  const a = el.animate([k(from), k(to)], { duration: 220, easing: easeOut() });
  a.onfinish = () => { el.style.overflow = ""; done?.(); };
  return a;
}
function goTo(n) {
  if (picked.size) setPicked(new Set(), false);
  select({ type: "node", d: n });
  focusBox(n.x - n.r - 10, n.y - n.r - 10, n.x + n.r + 10, n.y + n.r + 28);
}
// A tap on a card's body gives a brief sign it landed: the card presses in and its tint flashes. The dock
// redraws on the step, so this finds the new card. Under reduced motion only the tint flashes.
function tapped(kind) {
  const card = [...document.querySelectorAll(`[data-step="${kind}"]`)].find(b => b.getClientRects().length)?.closest(".stat");
  if (!card) return;
  const cs = getComputedStyle(card), rest = cs.backgroundColor, tint = cs.getPropertyValue("--stat-tint").trim();
  // brightness too, so the flash shows on a card already filled with its tint
  const frames = [{ backgroundColor: tint || rest, filter: "brightness(0.92)", ...(reduced ? {} : { transform: "scale(0.96)" }) },
    { backgroundColor: rest, filter: "none", ...(reduced ? {} : { transform: "none" }) }];
  card.animate(frames, { duration: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--dur-base")) || 240, easing: easeOut() });
}
// A click on a card's body selects and centres the next of its sessions after the one selected, wrapping round.
function stepStat(kind) {
  const list = statSessions(kind);
  if (!list.length) return;
  const i = selected?.type === "node" ? list.indexOf(selected.d) : -1;
  goTo(list[(i + 1) % list.length]);
}
// The card's chevron lists its sessions under the cards (kaiusap-DS "Summary card lists"): one list at a time,
// remembered per viewer. The session the cycling has reached is marked in it; a row jumps there.
let statOpen = null;
try { statOpen = localStorage.getItem("stat-list") || null; } catch (e) {}
const minsAgo = t => (Date.now() - t) / 60000;
function statSub(kind, n) {
  if (kind === "unread") {
    const at = d3.min(links.filter(l => l.source === n || l.target === n).flatMap(l => l.messages),
      m => m.state === "unread" && (m.toNode === n.id || m.answerable_by === n.id) ? m.atMs : undefined);
    return `${n.unread} unread${at ? ` · oldest ${ago(minsAgo(at))}` : ""}`;
  }
  if (kind === "owed") {
    const ls = links.filter(l => l.open === n.id).sort((a, b) => (a.openAt || 0) - (b.openAt || 0)), l = ls[0];
    if (!l) return "";
    return `owed to ${other(l, n.id).id}${ls.length > 1 ? ` +${ls.length - 1}` : ""}${l.openAt ? ` · since ${ago(minsAgo(l.openAt))}` : ""}`;
  }
  if (kind === "unnamed") return `${n.groupLabel || ""} · ${whereText(n) || "state unknown"}`;
  return `${n.groupLabel || ""} · ${statusText(n)}`;
}
// A 14px chevron, not the ▸ character: its direction reads at a glance. It turns down when the list is open.
const CHEVRON = `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 2.75L9.25 7 5 11.25"/></svg>`;
function statList(kind) {
  const cur = selected?.type === "node" ? selected.d : null;
  return `<ul class="list stat-list" id="stat-list">${statSessions(kind).map(n => `<li${n === cur ? ` class="current" aria-current="true"` : ""}><button type="button" class="peer" data-goto="${esc(n.id)}">${esc(label(n))}</button>${rowAct(n)}<span class="sub">${esc(statSub(kind, n))}</span></li>`).join("")}</ul>`;
}
document.addEventListener("click", e => {
  const step = e.target.closest("[data-step]"), list = e.target.closest("[data-list]"), go = e.target.closest("[data-goto]");
  fromDock = !!e.target.closest("#dock");
  if (step) { stepStat(step.dataset.step); tapped(step.dataset.step); }
  else if (list) {
    const next = statOpen === list.dataset.list ? null : list.dataset.list;
    const old = document.getElementById("stat-list"), oldH = old ? old.getBoundingClientRect().height : 0;
    const apply = () => {
      statOpen = next;
      try { statOpen ? localStorage.setItem("stat-list", statOpen) : localStorage.removeItem("stat-list"); } catch (e) {}
      renderDock();
      document.querySelector(`[data-list="${list.dataset.list}"]`)?.focus();
    };
    if (!next && old) {
      document.querySelector(`[data-list="${list.dataset.list}"]`)?.setAttribute("aria-expanded", "false"); // the chevron turns now
      ease(old, "height", oldH, 0, apply);
    } else {
      apply();
      const nu = document.getElementById("stat-list");
      if (nu) ease(nu, "height", oldH, nu.scrollHeight); // from nothing, or from the list it replaces
    }
  } else if (go) { const n = nodes.find(x => x.id === go.dataset.goto); if (n) goTo(n); }
  fromDock = false;
});
// The count line and the cards follow the map's filters (Last active, Unnamed sessions): each counts the
// sessions the map shows, and a card's count is the number of sessions its step-through and funnel visit.
function statCounts() {
  return Object.fromEntries(["reach", "unread", "owed", "unnamed"].map(k => [k, statSessions(k).length]));
}
function countLine() {
  const isNamed = n => n.named && !n.released, all = nodes.filter(isNamed).length;
  const named = vNodes.filter(isNamed);
  // The repositories those named sessions are in: the title counts nothing else.
  const groups = new Set(named.map(n => n.project));
  const some = named.length < all;
  return `${some ? `${named.length} of ${all}` : named.length} named session${(some ? all : named.length) === 1 ? "" : "s"} in ${groups.size} ${groups.size === 1 ? "repository" : "repositories"}`
    + (range === "all" ? "" : `, active in ${rangeWords()}${opts.near ? " and those they've talked to" : ""}`);
}
function summary() {
  const { reach, unread, owed, unnamed } = statCounts();
  // Each card's border echoes the mark it counts on the map; a count of zero keeps the plain border.
  // A card with sessions on the map steps through them when its body is clicked; its chevron lists them.
  const stat = (n, label, kind, short) => {
    const go = statSessions(kind).length, what = label === "replies owed" ? "session that owes a reply" : label + " session";
    const body = `<b>${n}</b><span>${label}</span>`;
    if (short) return `<div class="stat${n ? ` lit is-${kind}` : ""}" role="group" aria-label="${n} ${label}">${go
      ? `<button type="button" class="stat-step" data-step="${kind}" title="Show each ${what} in turn" aria-label="Show the next ${what} (${n} ${label})">${body}</button>`
      : `<div class="stat-step">${body}</div>`}</div>`;
    return `<div class="stat${n ? ` lit is-${kind}` : ""}${go && statOpen === kind ? " listing" : ""}" role="group" aria-label="${n} ${label}">${go
      ? `<button type="button" class="stat-step" data-step="${kind}" title="Show each ${what} in turn" aria-label="Show the next ${what} (${n} ${label})">${body}</button>`
      : `<div class="stat-step">${body}</div>`}<button type="button" class="stat-toggle" data-list="${kind}" aria-expanded="${go && statOpen === kind}" aria-controls="stat-list" aria-label="List the ${what}s" title="List them"${go ? "" : " disabled"}>${CHEVRON}</button></div>`;
  };
  const title = countLine();
  const stats = `<div class="stats">
      ${stat(reach, "reachable", "reach")}
      ${stat(unread, "unread", "unread")}
      ${stat(owed, "replies owed", "owed")}
      ${demo ? "" : stat(unnamed, "unnamed", "unnamed")}
    </div>${statOpen && statSessions(statOpen).length ? statList(statOpen) : ""}`;
  const mini = stat(reach, "reachable", "reach", true) + stat(unread, "unread", "unread", true)
    + stat(owed, "replies owed", "owed", true) + (demo ? "" : stat(unnamed, "unnamed", "unnamed", true));
  const tally = demo ? "" : `${liveMessages.length} message${liveMessages.length === 1 ? "" : "s"} in ${links.length} conversation${links.length === 1 ? "" : "s"}.${lastUpdate ? ` Updated ${new Date(lastUpdate).toLocaleTimeString()}.` : ""}`;
  return { title, stats, tally, mini };
}
// With nothing selected, the panel shows a session card's shape with no session in it: the same heading, pill and
// fields as sessionPanel, dimmed, with "—" for each value, so the panel keeps one layout and shows what a click
// will fill in. The hint sits where a session's way back goes.
const TEMPLATE_FIELDS = ["Handle", "Name", "Directory", "Status", "Where", "Unread", "Session"];
function overview() {
  const note = (narrow() ? "Select a session or a line to see its messages, or pick one from the list below."
    : "Select a session or a line to see its messages, or pick one in the sessions pane.")
    + (demo ? " Everything here is made up to show the idea." : "");
  const badge = `<svg class="title-mark" width="22" height="22" viewBox="-11 -11 22 22" aria-hidden="true"><circle r="9.25" fill="none" stroke="${css("--color-text-dim")}" stroke-width="1.5" stroke-dasharray="2 3"/></svg>`;
  panel.innerHTML = `
    <div class="panel-head session-head template"><div class="eyebrow">Session</div>
      <h2 class="with-mark">${badge}<span>No session selected</span></h2>
      <div class="pill-row template" aria-hidden="true"><span class="pill stored">status</span></div>
      <div class="getback"><p class="note">${esc(note)}</p></div></div>
    <dl class="kv template" aria-label="Session details, empty until a session is selected">
      ${TEMPLATE_FIELDS.map(f => `<dt>${f}</dt><dd>—</dd>`).join("")}
    </dl>`;
}
const dockEl = document.getElementById("dock"), miniEl = document.getElementById("dock-mini");
// The folded dock's short cards sit in one row, number beside label, where all four fit, else stacked.
let miniW = 0;
function fitMini(force) {
  const w = miniEl.clientWidth;
  if (!w || (!force && w === miniW)) return;
  miniW = w;
  miniEl.classList.remove("stack");
  if (miniEl.scrollWidth > w + 1) miniEl.classList.add("stack");
}
new ResizeObserver(() => fitMini()).observe(miniEl);
function renderDock() {
  // On a phone the sessions pane's contents are the dock's body (placeMachine), and its folded line is one button.
  if (treeReady && narrow()) {
    placeMachine();
    const html = foldedLine();
    if (miniEl.dataset.html !== html) { miniEl.innerHTML = html; miniEl.dataset.html = html; miniEl.classList.remove("stack"); }
    return;
  }
  const { title, stats, tally, mini } = summary();
  document.getElementById("dock-body").innerHTML = `<p class="dock-title">${esc(title)}</p>${stats}${tally ? `<p class="note">${esc(tally)}</p>` : ""}`;
  if (miniEl.dataset.html !== mini) { miniEl.innerHTML = mini; miniEl.dataset.html = mini; fitMini(true); }
}
function renderLegend() {
  // Four groups, set apart by space and a faint rule: sessions, whether mail reaches them,
  // what needs you, and the lines and layout.
  document.getElementById("legend-body").innerHTML = [
    `
      ${swatch(`<circle r="9" fill="${css("--color-provider-claude")}"/><g style="color:${css("--color-text-on-provider")}">${markSvg("anthropic", 9.9)}</g>`)}<span>Claude session</span>
      ${swatch(`<circle r="9" fill="${css("--color-provider-codex")}"/><g style="color:${css("--color-text-on-provider")}">${markSvg("openai", 9.9)}</g>`)}<span>Codex session</span>
      ${swatch(`<circle r="9" fill="${css("--color-provider-opencode")}"/><g style="color:${css("--color-text-on-provider")}">${markSvg("opencode", 9.9)}</g>`)}<span>OpenCode session</span>
      ${swatch(`<circle r="9" fill="${css("--color-provider-opencode2")}"/><g style="color:${css("--color-text-on-provider")}">${markSvg("opencode", 9.9)}</g>`)}<span>OpenCode 2 session</span>
      <span></span><span class="lg-note">Colour is the harness. Logo is the model provider.</span>
      ${swatch(SWATCH.unnamed())}<span>Open session with no handle</span>
`,
    `
      ${swatch(SWATCH.reach())}<span>Reachable: message will awaken</span>
      ${swatch(`<circle r="9" fill="none" stroke="${css("--color-text-mid")}" stroke-width="2" stroke-dasharray="3 3"/>`)}<span>Detached tmux session</span>
      ${swatch(`<circle r="7" fill="${css("--color-provider-claude")}" opacity="0.38"/>`)}<span>Not reachable: messages will be stored</span>
      ${swatch(`<circle r="8" fill="none" stroke="${css("--color-text-dim")}" stroke-width="1.5" stroke-dasharray="2 3"/>`)}<span>Released handle: past messages only</span>
`,
    `
      ${swatch(`<circle r="7" fill="${css("--color-secondary")}"/><text x="0" y="3.5" font-size="9" fill="${css("--color-text-on-secondary")}" text-anchor="middle">!</text>`)}<span>Turn waiting on your approval or input</span>
      ${swatch(`<circle r="5" fill="${css("--color-provider-claude")}"/><circle class="lg-wring" r="6.5" fill="none" stroke="${css("--color-text-mid")}" stroke-width="2"/><g class="lg-still" opacity="0.7">${[-5, 0, 5].map(x => `<circle cx="${x}" cy="9.5" r="1.5" fill="${css("--color-text-mid")}"/>`).join("")}</g>`)}<span>Turn running</span>
      ${swatch(SWATCH.moon())}<span>Spawned agent: a moon of its session, moving while it runs</span>
      ${swatch(SWATCH.moon("wait"))}<span>Stopped moon: waiting on you (!) or an error (×)</span>
      ${swatch(SWATCH.unread("2"))}<span>Unread messages waiting for that session</span>
      ${swatchWide(SWATCH.owed())}<span>Reply owed: runs to the session that owes, then hooks back towards the asker</span>
`,
    `
      ${swatch(`<path d="M-10 2L5.04 2L2.36 4.23A1 1 0 0 0 3.64 5.77L9.64 0.77A1 1 0 0 0 9.64 -0.77L3.64 -5.77A1 1 0 0 0 2.36 -4.23L5.04 -2L-10 -2Z" fill="${css("--color-text-dim")}" fill-opacity="0.85"/>`)}<span>Message traffic; thicker is more busy, darker is more recent, arrowhead shows last direction</span>
      ${swatch(`<line x1="-10" x2="10" stroke="${css("--color-primary")}" stroke-width="3" stroke-opacity="0.85"/>`)}<span>Blue: messaging in the last hour</span>
      ${swatch(`<rect x="-10" y="-7" width="20" height="14" rx="7" fill="${css("--color-surface-sunken")}" stroke="${css("--color-border")}"/>`)}<span>Shaded island: sessions in the same repository</span>
      ${swatch(`<circle r="8" fill="${css("--color-provider-codex")}"/><circle cx="-5.6" cy="-5.6" r="2.6" fill="${css("--color-text")}"/>`)}<span>Pinned where you dropped it; double-click to release</span>
`].map(g => `<div class="legend">${g}</div>`).join("");
}
let order = "newest";
try { if (localStorage.getItem("order") === "oldest") order = "oldest"; } catch (e) {}
function orderControl() {
  return `<div class="seg" role="group" aria-label="Message order">
    <button type="button" data-order="newest" aria-pressed="${order === "newest"}">Newest first</button>
    <button type="button" data-order="oldest" aria-pressed="${order === "oldest"}">Oldest first</button></div>`;
}
panel.addEventListener("click", e => {
  const c = e.target.closest("[data-copy]");
  if (c) {
    // Each copy button names what it copies (data-label); the command's says "Copy command".
    const label = c.dataset.label || "Copy command", title = c.title;
    navigator.clipboard?.writeText(c.dataset.copy).then(() => {
      c.innerHTML = COPIED_ICON; c.title = "Copied"; c.setAttribute("aria-label", "Copied");
      setTimeout(() => { c.innerHTML = COPY_ICON; c.title = title; c.setAttribute("aria-label", label); }, 1200);
    }, () => {});
    return;
  }
  const b = e.target.closest("[data-order]");
  if (!b) return;
  order = b.dataset.order;
  try { localStorage.setItem("order", order); } catch (err) {}
  select(selected);
});
// Legend marks drawn from code. Functions, so the colours follow the theme each time they're drawn.
const SWATCH = {
  moon: stop => `<circle r="4.5" fill="${css("--color-provider-claude")}"/><circle r="8" fill="none" stroke="${css("--color-text-dim")}" stroke-width="1" stroke-dasharray="1 3"/>${stop
    ? `<circle cx="5" cy="-5" r="5" fill="${css("--color-secondary")}"/><text x="5" y="-2" font-size="8" text-anchor="middle" fill="${css("--color-text-on-secondary")}">!</text>`
    : `<circle cx="5.7" cy="-5.7" r="3.2" fill="${css("--color-provider-claude")}"/>`}`,
  reach: () => `<circle r="9" fill="none" stroke="${css("--color-success")}" stroke-width="2.5"/>`,
  unread: (n = "") => `<circle r="7.5" fill="${css("--color-primary")}"/><text x="0" y="3.5" font-size="9" fill="${css("--color-text-on-primary")}" text-anchor="middle">${n}</text>`,
  // Twice as wide as the other swatches, with fine dashes, so the hook reads at Key size: dashes run from the asker
  // (the arrowhead) to the session that owes and turn just past it; the reply still owed arcs back as dashes that
  // slow, shrink to dots and fade at an outlined arrowhead. The sending dashes are the reply's starting dashes; a
  // 3 + 2.5 dash repeats every 5.5, so the flow's -11 offset loops cleanly.
  owed: () => `<path class="lg-flow" d="M-20 -2.5L12 -2.5A2.5 2.5 0 0 1 12 2.5" fill="none" stroke="${css("--color-primary")}" stroke-width="1.5" stroke-dasharray="3 2.5" stroke-linecap="round" opacity="0.9"/><g class="lg-flow-dots" stroke="${css("--color-primary")}" stroke-width="1.5" stroke-linecap="round">${[0, 0.6, 1.2, 1.8].map(b => `<line x1="-1.5" x2="1.5" opacity="0"><animateMotion dur="2.4s" begin="-${b}s" repeatCount="indefinite" rotate="auto" path="M12 2.5Q2.9 4.2 -6.2 4" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines="0.5 1 0.89 1"/><animate attributeName="x1" values="-1.5;0" dur="2.4s" begin="-${b}s" repeatCount="indefinite"/><animate attributeName="x2" values="1.5;0" dur="2.4s" begin="-${b}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.9;0" dur="2.4s" begin="-${b}s" repeatCount="indefinite"/></line>`).join("")}</g><g class="lg-still" stroke="${css("--color-primary")}" stroke-width="1.5" stroke-linecap="round"><line x1="10.5" y1="2.6" x2="13.5" y2="2.4" opacity="0.9"/><line x1="2.9" y1="3.7" x2="5.1" y2="3.5" opacity="0.68"/><line x1="-2.4" y1="4" x2="-1" y2="4" opacity="0.45"/><line x1="-5.5" y1="4" x2="-4.7" y2="4" opacity="0.23"/></g><polygon points="-13.7,3.5 -6,1 -6.4,7" fill="${css("--color-bg")}" stroke="${css("--color-primary")}" stroke-width="1" stroke-linejoin="round" opacity="0.6"/><circle cx="17.5" r="4" fill="${css("--color-provider-claude")}"/>`,
  unnamed: () => `<circle r="6" fill="${css("--color-provider-claude")}" opacity="0.55" stroke="${css("--color-surface")}" stroke-width="2" stroke-dasharray="1 2"/>`,
};
// The session's circle beside its title in the panel: the node's fill and mark, or a released node's dashed outline.
function titleBadge(d) {
  const body = d.released
    ? `<circle r="9.25" fill="none" stroke="${css("--color-text-dim")}" stroke-width="1.5" stroke-dasharray="2 3"/>`
    : `<circle r="10" fill="${css(providerOf(d.provider).fill)}"/>`;
  const m = d.released ? "" : markOf(d);
  return `<svg class="title-mark" width="22" height="22" viewBox="-11 -11 22 22" aria-hidden="true">${body}${m ? `<g style="color:${css("--color-text-on-provider")}">${markSvg(m, 11)}</g>` : ""}</svg>`;
}
function swatch(inner) { return `<svg width="22" height="22" viewBox="-11 -11 22 22" aria-hidden="true">${inner}</svg>`; }
function swatchWide(inner) { return `<svg width="44" height="22" viewBox="-22 -11 44 22" aria-hidden="true">${inner}</svg>`; }
// Bring a session's terminal window forward (Ghostty or Terminal.app); the server does the work
// and says what happened, which stays under the button until the next try.
const focusMsg = new Map();
// The app hosting a session, from kaiusap's hosts: the first entry that's an app
// with a bundle id, or null. Today that's the Claude desktop app's Code sessions. The server's HostMac backend
// opens it, through the same /api/focus. These checks match the server's (focus.py host_of), so the button never
// promises more than it will do: a link the server won't hand to the app makes it "Open", not "Show in".
const BUNDLE_ID = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/, HOST_LINK = /^([a-z][a-z0-9+.-]{0,31}):[\x21-\x7e]{1,480}$/;
const REFUSED_SCHEMES = new Set(["file", "http", "https", "javascript", "data", "about", "ftp", "blob", "vbscript"]);
// Where the server opens an app by its link alone (Windows, focus.py CLAUDE_LINK), only a Claude app link to a session.
const CLAUDE_LINK = /^claude:\/\/(resume\?session=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|code\/continue\?session=[A-Za-z0-9_.~-]{1,128}(&[A-Za-z0-9_.~-]{1,64}=[A-Za-z0-9_.~-]{0,128}){0,8})$/;
function hostOf(d) {
  if (appByLink) {
    const h = (d.hosts || []).find(h => h && h.kind === "app" && typeof h.link === "string" && CLAUDE_LINK.test(h.link));
    return h ? { ...h } : null;
  }
  const h = (d.hosts || []).find(h => h && h.kind === "app" && BUNDLE_ID.test(h.app_id || ""));
  if (!h) return null;
  const m = typeof h.link === "string" && HOST_LINK.exec(h.link);
  return { ...h, link: m && !REFUSED_SCHEMES.has(m[1]) ? h.link : null };
}
// How the map can bring a session forward, or null. One answer for the session rows, the right-click menu and the
// panel button, so they never disagree: its words and its glyph. Its host app first, even over a tmux pane, and
// even once the session has ended, since the app reopens it from its link: "Show in Claude" when the link lands on
// the session, "Open Claude" when it only brings the app forward. Else a terminal when the session has an attached tmux
// pane, or runs outside tmux (the server looks for its title in Ghostty), or is a Codex thread kaiusap can't place
// ("unknown") that may still be open in a terminal when it's reachable. When the server has no way to bring windows
// forward, the answer carries `off`, the reason, and every place shows the action greyed out with that reason.
function bringForward(d) {
  const fwd = bringForwardHere(d), off = fwd?.kind === "app" ? noApp : noFocus;
  if (!fwd || !off) return fwd;
  const lead = fwd.kind === "app" ? `${d.where === "not_running" ? "Last run" : "Running"} in ${fwd.app}. `
    : d.where === "not_in_tmux" ? "Running outside tmux, so there's nothing to attach to. " : "";
  return { ...fwd, off, note: lead + off };
}
function bringForwardHere(d) {
  if (d.demo || d.released) return null;
  const h = hostOf(d);
  if (h) {
    // text, row and tip go into HTML as they are, so they carry the escaped name; the note is escaped where it's shown.
    const raw = h.name || "its app", app = esc(raw), on = !!h.link && h.link_opens === "session";
    const say = name => on ? `Show in ${name}` : `Open ${name}`;
    return { kind: "app", app: raw, text: say(app), note: `${d.where === "not_running" ? "Last run" : "Running"} in ${raw}: use ${say(raw)}.`,
      row: name => on ? `Show ${name} in ${app}` : `Open ${app}, where ${name} runs`,
      tip: name => on ? `Bring ${app} to the front on ${name}` : `Bring ${app} to the front`, icon14: HOST_ICON_14, icon16: HOST_ICON_16 };
  }
  const panes = d.tmux_panes || [];
  if (panes.some(p => p.attached) || d.where === "not_in_tmux" || (d.provider === "codex" && d.where === "unknown" && d.state !== "stored"))
    return { kind: "terminal", text: "Show in terminal", note: "Running outside tmux, so there's nothing to attach to: use Show in terminal.",
      row: name => `Show ${name} in its terminal`, tip: name => `Bring ${name}'s terminal window to the front`, icon14: TERM_ICON_14, icon16: TERM_ICON_16 };
  return null;
}
function focusable(d) { return !!bringForward(d); }
// The live processes running a session, from kaiusap's `surfaces` (in no set order), oldest first. Null when there
// are none, or kaiusap can't tell (an older kaiusap, a Codex or OpenCode session): every place then goes on as before.
// While one is open, each is its own way back and the map offers no command that starts a process: only a surface's
// own `command`, which attaches to it (claude attach for one in the background, tmux attach for a tmux pane).
// A surface's tmux_pane and host are its own, and complete: never looked up in the row's tmux_panes or hosts.
// process_started_at is UTC to the second, so its text sorts as its time; an unknown start counts as the oldest.
const startOf = s => s.process_started_at || "";
function surfacesOf(d) {
  if (d.released || !Array.isArray(d.surfaces)) return null;
  const list = d.surfaces.filter(s => s && typeof s === "object").sort((a, b) => startOf(a) < startOf(b) ? -1 : startOf(a) > startOf(b) ? 1 : 0);
  return list.length ? list : null;
}
// A tmux surface kaiusap knows no terminal is attached to (attached false; null is unknown, and goes as attached).
const detachedPane = s => s.kind === "terminal" && !!s.tmux_pane?.tmux_session && s.tmux_pane.attached === false;
// A surface's words (escaped, for HTML) and glyph. One in the background, or in a tmux session no terminal is attached
// to, has no window to bring forward, so it's never a target: its command, when it has one, is its way back, as a
// line of its own in the command column (attachLines) and a Copy command item in the right-click menu.
function surfaceLook(s) {
  if (s.kind === "background") return { text: "Background", icon14: null, go: false, note: s.command
    ? "Running in the background, so there's no window to bring forward: its attach line opens it in a terminal."
    : "Running in the background: there's no window to bring forward." };
  if (s.kind === "app") return { text: esc(s.host?.name || "its app"), icon14: HOST_ICON_14, go: true };
  if (detachedPane(s)) return { text: `tmux ${esc(s.tmux_pane.tmux_session)}`, icon14: TERM_ICON_14, go: false, note: s.command
    ? "Not attached to any terminal, so there's no window to bring forward: its attach line opens it in a terminal."
    : "Not attached to any terminal, so there's no window to bring forward." };
  if (s.tmux_pane?.tmux_session) return { text: `tmux ${esc(s.tmux_pane.tmux_session)}`, icon14: TERM_ICON_14, go: true };
  return { text: `Terminal${s.tty ? " " + esc(s.tty.replace(/^\/dev\//, "")) : ""}`, icon14: TERM_ICON_14, go: true };
}
// Why the server can't bring this surface forward on its machine, or null: an app's and a terminal's can differ
// (Windows). Where an app opens by its link alone, an app surface without a Claude link to the session can't open.
const surfaceOff = s => s.kind !== "app" ? noFocus : noApp
  || (appByLink && !hostOf({ hosts: [s.host] }) ? "kaiusap gives no link that opens this session in the app, so the map can't open it." : null);
// Which process to bring forward, for the server: the session alone doesn't say once there are several.
const surfaceRef = s => esc(JSON.stringify({ pid: s.pid ?? null, process_started_at: s.process_started_at ?? null }));
const surfaceOf = el => { try { return el.dataset.surface ? JSON.parse(el.dataset.surface) : null; } catch (e) { return null; } };
// The one place a single button goes (a session row): the newest surface with a window.
const newestSurface = list => list.filter(s => surfaceLook(s).go).at(-1) || null;
// The way back when no surface has a window: the newest windowless surface's command (in the background, or in a
// detached tmux session), which attaches to it.
const attachCmd = list => list.filter(s => !surfaceLook(s).go && s.command).at(-1)?.command || null;
// A session nothing has open (kaiusap's surfaces is []) that the Claude desktop app started at least once: kaiusap's
// open_in_app, the app to reopen it in, beside the command line. Offered only with a link that lands on the session and
// that the server will hand to the app (the same checks as hostOf); kaiusap gives none for a session id that isn't a
// UUID. Never while a surface is open, or kaiusap can't tell (null): reopening it then could start a second process.
function inApp(d) {
  if (d.released || !Array.isArray(d.surfaces) || d.surfaces.length || !d.open_in_app || typeof d.open_in_app !== "object") return null;
  const h = hostOf({ hosts: [d.open_in_app] });
  if (!h || !h.link || h.link_opens !== "session") return null;
  const raw = h.name || "its app", app = esc(raw);
  return { app: raw, text: `Open in ${app}`, row: name => `Open ${name} in ${app}`, tip: name => `Reopen ${name} in ${app}`, off: noApp };
}
async function requestFocus(id, surface = null, reopen = false) {
  let res;
  try {
    const body = reopen ? { id, open_in_app: true } : surface ? { id, surface } : { id };
    const r = await fetch("api/focus", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    res = r.ok ? await r.json()
      : r.status === 501 || r.status === 404 ? { ok: false, short: "Restart the server", message: "The map server is older than this page; restart it to use this." }
      : { ok: false, short: "Refused", message: `The map server refused (${r.status}).` };
  } catch (e) { res = { ok: false, short: "No server", message: "The map server isn't answering." }; }
  res.short ||= res.ok ? "Shown" : "Failed";
  return res;
}
async function showTerminal(id, btn, surface = null, reopen = false) {
  btn.disabled = true;
  const res = await requestFocus(id, surface, reopen);
  focusMsg.set(id, res);
  if (selected?.type === "node" && selected.d.id === id) select(selected);
  else btn.disabled = false;
}
// The message is about the last click only: drop it when the browser gets focus back (you've been
// to the terminal and returned) or when another session or line is selected.
function clearFocusMsg() {
  if (!focusMsg.size) return;
  focusMsg.clear();
  panel.querySelectorAll(".focus-msg").forEach(el => { el.textContent = ""; el.title = ""; el.classList.remove("bad"); });
}
addEventListener("focus", clearFocusMsg);
const COPY_ICON = `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="4.25" y="4.25" width="7.5" height="7.5" rx="1.2"/><path d="M9.75 4.25V3.2c0-.66-.54-1.2-1.2-1.2H3.2C2.54 2 2 2.54 2 3.2v5.35c0 .66.54 1.2 1.2 1.2h1.05"/></svg>`;
// Session row actions (kaiusap-DS "Session row actions"): every list row that names a session ends with one
// right-aligned button, a sibling of its link. Terminal when its window can come forward; else copy kaiusap's
// command; else the copy glyph marked unavailable (aria-disabled, so it stays focusable), whose tap says why.
// Both glyphs are 14px at a 1.3px stroke. Feedback replaces the glyph for 1.2s.
const TERM_ICON_14 = `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.49" stroke-linecap="round" stroke-linejoin="round"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M4.5 6.5 6.5 8l-2 1.5M8 10h3.5"/></svg>`;
const TERM_ICON_16 = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M4.5 6.5 6.5 8l-2 1.5M8 10h3.5"/></svg>`;
// The desktop-app button's glyph (kaiusap-DS, chosen 2026-11-16): the terminal glyph's frame with a sidebar and two
// lines, the usual layout of the Claude and Codex desktop apps. Shown for a session whose host is an app.
const HOST_ICON_14 = `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.49" stroke-linecap="round" stroke-linejoin="round"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M5.75 2.75v10.5M8 6.5h4M8 9h2.5"/></svg>`;
const HOST_ICON_16 = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M5.75 2.75v10.5M8 6.5h4M8 9h2.5"/></svg>`;
function rowAct(n) {
  if (!n || typeof n !== "object") return "";
  const name = esc(label(n)), open = surfacesOf(n);
  if (open) return surfaceRowAct(n, open, name);
  // Nothing has it open: the app rather than the command, since it starts no process in a terminal.
  const a = inApp(n);
  if (a) return a.off
    ? `<button type="button" class="icon row-act" aria-disabled="true" data-rwhy="${esc(a.off)}" aria-label="${a.row(name)}: unavailable. ${esc(a.off)}" title="${esc(a.off)}">${HOST_ICON_14}</button>`
    : `<button type="button" class="icon row-act" data-rfocus="${esc(n.id)}" data-in-app="1" aria-label="${a.row(name)}" title="${a.tip(name)}">${HOST_ICON_14}</button>`;
  const fwd = bringForward(n);
  if (fwd && !fwd.off) return `<button type="button" class="icon row-act" data-rfocus="${esc(n.id)}" aria-label="${fwd.row(name)}" title="${fwd.tip(name)}">${fwd.icon14}</button>`;
  const back = getBack(n);
  if (back.cmd) return `<button type="button" class="icon row-act" data-rcopy="${esc(back.cmd)}" aria-label="Copy ${name}'s command" title="Copy: ${esc(back.cmd)}">${COPY_ICON}</button>`;
  if (fwd) return `<button type="button" class="icon row-act" aria-disabled="true" data-rwhy="${esc(fwd.off)}" aria-label="${fwd.row(name)}: unavailable. ${esc(fwd.off)}" title="${esc(fwd.off)}">${fwd.icon14}</button>`;
  const why = back.note || "There's no command to get back to this session.";
  return `<button type="button" class="icon row-act" aria-disabled="true" data-rwhy="${esc(why)}" aria-label="Copy ${name}'s command: unavailable. ${esc(why)}" title="${esc(why)}">${COPY_ICON}</button>`;
}
// A session with surfaces open: the button goes to the newest with a window the server can bring forward (else the
// newest with one), and says how many are open when it's one of several (the panel and the right-click menu list them
// all). Greyed out, with the reason, when the server can't bring windows forward or no surface has a window (each in
// the background or in a detached tmux session); with no window anywhere, one with a command copies that command.
function surfaceRowAct(n, open, name) {
  const cmd = !newestSurface(open) && attachCmd(open);
  if (cmd) return `<button type="button" class="icon row-act" data-rcopy="${esc(cmd)}" aria-label="Copy ${name}'s command" title="Copy: ${esc(cmd)}">${COPY_ICON}</button>`;
  // The newest the server can bring forward here (on Windows an app's, before a newer terminal's), else the newest.
  const s = newestSurface(open.filter(x => !surfaceOff(x))) || newestSurface(open), look = s && surfaceLook(s), why = !s ? surfaceLook(open[0]).note : surfaceOff(s);
  const of = open.length < 2 ? "" : s === newestSurface(open) ? ` (the newest of ${open.length} open)` : ` (one of ${open.length} open)`;
  if (why) return `<button type="button" class="icon row-act" aria-disabled="true" data-rwhy="${esc(why)}" aria-label="Show ${name}: unavailable. ${esc(why)}" title="${esc(why)}">${look?.icon14 || TERM_ICON_14}</button>`;
  return `<button type="button" class="icon row-act" data-rfocus="${esc(n.id)}" data-surface="${surfaceRef(s)}" aria-label="Show ${name} in ${look.text}${of}" title="Bring ${name} forward in ${look.text}${of}">${look.icon14}</button>`;
}
// The 1.2s feedback: a glyph and a title in place of the button's own, and, for a failed focus, the message in place
// of the row's status line.
function rowFlash(b, icon, text, line = false) {
  if (b.dataset.flashing) return;
  b.dataset.flashing = "1";
  const was = { html: b.innerHTML, title: b.title }, sub = line ? b.parentElement.querySelector(":scope > .sub") : null, subWas = sub?.textContent;
  if (icon) b.innerHTML = icon;
  b.title = text;
  if (sub) { sub.textContent = text; sub.setAttribute("role", "status"); }
  setTimeout(() => {
    delete b.dataset.flashing; b.innerHTML = was.html; b.title = was.title;
    if (sub) { sub.textContent = subWas; sub.removeAttribute("role"); }
  }, 1200);
}
// The unavailable button's reason (kaiusap-DS) takes the row's status line until the button is tapped again
// or focus leaves the row: a sentence needs longer than 1.2s.
function toggleWhy(b, show = !b.dataset.why) {
  const li = b.parentElement, sub = li.querySelector(":scope > .sub");
  if (!sub) return;
  if (show) {
    b.dataset.why = sub.textContent;
    sub.textContent = b.dataset.rwhy; sub.setAttribute("role", "status");
    const away = e => { if (!li.contains(e.relatedTarget)) { li.removeEventListener("focusout", away); toggleWhy(b, false); } };
    li.addEventListener("focusout", away);
  } else if (b.dataset.why !== undefined) {
    sub.textContent = b.dataset.why; sub.removeAttribute("role"); delete b.dataset.why;
  }
}
document.addEventListener("click", async e => {
  const b = e.target.closest(".row-act");
  if (!b) return;
  if (b.dataset.rcopy) navigator.clipboard?.writeText(b.dataset.rcopy).then(() => rowFlash(b, COPIED_ICON, "Copied"), () => rowFlash(b, null, "Couldn't copy"));
  else if (b.dataset.rwhy) toggleWhy(b);
  else if (b.dataset.rfocus && !b.dataset.flashing) {
    const res = await requestFocus(b.dataset.rfocus, surfaceOf(b), !!b.dataset.inApp);
    rowFlash(b, res.ok ? COPIED_ICON : CLEAR_ICON, res.message || res.short, !res.ok);
  }
});
// Right-click on a session (desktop): a one-item menu with the same action as its list rows. Show in terminal when its
// window can come forward; else copy kaiusap's command; else the copy item, unavailable, with the reason beside it.
// With surfaces open, one item for each that has a window instead.
// Shift+F10 or the menu key on a focused session opens it there.
const ctxEl = document.getElementById("ctx"), ctxStatus = document.getElementById("ctx-status");
let ctxFrom = null, ctxTimer = 0;
function openCtx(d, e) {
  clearTimeout(ctxTimer); ctxStatus.textContent = "";
  const name = esc(label(d)), fwd = bringForward(d), back = fwd && !fwd.off ? null : getBack(d), open = surfacesOf(d);
  const a = !open && inApp(d);
  ctxEl.innerHTML = open ? surfaceItems(d, open) : a ? inAppItems(d, a) : !back
    ? `<button type="button" role="menuitem" data-cfocus="${esc(d.id)}">${fwd.icon14}<span class="ctx-text">${fwd.text}</span></button>`
    : fwd && !back.cmd
      ? `<button type="button" role="menuitem" aria-disabled="true" title="${esc(fwd.off)}">${fwd.icon14}<span class="ctx-text">${fwd.text}<small>${esc(fwd.off)}</small></span></button>`
    : back.cmd
      ? `<button type="button" role="menuitem" data-ccopy="${esc(back.cmd)}" title="${esc(back.cmd)}">${COPY_ICON}<span class="ctx-text">Copy command<code>${esc(back.cmd)}</code></span></button>`
      : (n => `<button type="button" role="menuitem" aria-disabled="true" title="${n}">${COPY_ICON}<span class="ctx-text">No command to copy<small>${n}</small></span></button>`)(esc(back.note || "There's no command to get back to this session."));
  ctxEl.setAttribute("aria-label", `${label(d)}`);
  ctxFrom = e.currentTarget;
  ctxEl.hidden = false;
  // From the keyboard the event has no pointer position: open by the session instead.
  let x = e.clientX, y = e.clientY;
  if (!x && !y) { const r = ctxFrom.getBoundingClientRect(); x = r.right; y = r.top + r.height / 2; }
  const w = ctxEl.offsetWidth, h = ctxEl.offsetHeight;
  ctxEl.style.left = `${Math.max(8, Math.min(x + 2, innerWidth - w - 8))}px`;
  ctxEl.style.top = `${Math.max(8, Math.min(y + 2, innerHeight - h - 8))}px`;
  ctxEl.querySelector("button").focus({ preventScroll: true });
}
// Nothing has it open, and the app can reopen it: the app first, then the command, as in the panel.
function inAppItems(d, a) {
  const cmd = getBack(d).cmd;
  return (a.off
    ? `<button type="button" role="menuitem" aria-disabled="true" title="${esc(a.off)}">${HOST_ICON_14}<span class="ctx-text">${a.text}<small>${esc(a.off)}</small></span></button>`
    : `<button type="button" role="menuitem" data-cfocus="${esc(d.id)}" data-in-app="1">${HOST_ICON_14}<span class="ctx-text">${a.text}</span></button>`)
    + (cmd ? `<button type="button" role="menuitem" data-ccopy="${esc(cmd)}" title="${esc(cmd)}">${COPY_ICON}<span class="ctx-text">Copy command<code>${esc(cmd)}</code></span></button>` : "");
}
// One item per surface with a window; a windowless surface's command (one in the background, or a detached tmux
// surface's attach line) is a Copy command item of its own, never a Show item, each command once. With no window
// and no command anywhere, why there's nothing to offer.
function surfaceItems(d, open) {
  const go = open.filter(s => surfaceLook(s).go), copy = c => `<button type="button" role="menuitem" data-ccopy="${esc(c)}" title="${esc(c)}">${COPY_ICON}<span class="ctx-text">Copy command<code>${esc(c)}</code></span></button>`;
  const cmds = [...new Set(open.filter(s => !surfaceLook(s).go && s.command).map(s => s.command))];
  if (!go.length && !cmds.length) { const look = surfaceLook(open[0]); return `<button type="button" role="menuitem" aria-disabled="true" title="${esc(look.note)}">${look.icon14 || TERM_ICON_14}<span class="ctx-text">${look.text}<small>${esc(look.note)}</small></span></button>`; }
  return go.map(s => { const look = surfaceLook(s), off = surfaceOff(s); return off
    ? `<button type="button" role="menuitem" aria-disabled="true" title="${esc(off)}">${look.icon14}<span class="ctx-text">Show in ${look.text}<small>${esc(off)}</small></span></button>`
    : `<button type="button" role="menuitem" data-cfocus="${esc(d.id)}" data-surface="${surfaceRef(s)}">${look.icon14}<span class="ctx-text">Show in ${look.text}</span></button>`; }).join("")
    + cmds.map(copy).join("");
}
function closeCtx(back = false) {
  clearTimeout(ctxTimer);
  if (ctxEl.hidden) return;
  ctxEl.hidden = true;
  if (back) ctxFrom?.focus({ preventScroll: true });
  ctxFrom = null;
}
// Feedback stays in the item: a tick that closes the menu shortly after, or the failure, until you dismiss it. It's
// also said through #ctx-status, a live region that's always in the page, so a screen reader announces it. Opening
// or closing a menu cancels a pending close, so it can't close the next one.
function ctxFlash(b, icon, text, close) {
  b.innerHTML = `${icon}<span class="ctx-text ctx-flash">${esc(text)}</span>`;
  b.title = text;
  ctxStatus.textContent = text;
  if (close) ctxTimer = setTimeout(() => closeCtx(), 700);
}
ctxEl.addEventListener("click", async e => {
  const b = e.target.closest("button");
  if (!b || b.dataset.busy) return;
  if (b.dataset.ccopy) navigator.clipboard?.writeText(b.dataset.ccopy).then(() => ctxFlash(b, COPIED_ICON, "Copied", true), () => ctxFlash(b, CLEAR_ICON, "Couldn't copy", false));
  else if (b.dataset.cfocus) {
    b.dataset.busy = "1";
    const res = await requestFocus(b.dataset.cfocus, surfaceOf(b), !!b.dataset.inApp);
    ctxFlash(b, res.ok ? COPIED_ICON : CLEAR_ICON, res.ok ? (b.dataset.inApp ? "Opened" : "Shown") : (res.message || res.short), res.ok);
  }
});
ctxEl.addEventListener("keydown", e => {
  if (e.key === "Escape") { e.stopPropagation(); closeCtx(true); }
  else if (e.key === "Tab") { e.preventDefault(); closeCtx(true); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") { // a menu of several surfaces
    e.preventDefault();
    const bs = [...ctxEl.querySelectorAll("button")], i = bs.indexOf(document.activeElement);
    bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus();
  }
});
document.addEventListener("pointerdown", e => { if (!e.target.closest?.("#ctx")) closeCtx(); }, true);
addEventListener("blur", () => closeCtx());
addEventListener("resize", () => closeCtx());
addEventListener("wheel", () => closeCtx(), { passive: true });
const COPIED_ICON = `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2.75 7.25 5.5 10l5.75-6"/></svg>`;
// How to get back to a session. kaiusap's `command` is the whole answer: tmux attach, a resume with its cd, or
// claude attach for a background session. The map shows it as given; kaiusap's note, and the map's own when there's
// no command, go on the panel's button for the way back, or under the heading when there's no button.
function getBack(d, quiet = false) {
  if (d.released) return { note: "Released: this handle no longer points to a session, and the session it was on isn't on the map." };
  const held = d.holdsMail ? "It has no handle but still holds open messages: resume it to read or answer them, or mark a message moot from a shell with kaiusap moot <id>." : "";
  // Open somewhere already: the way back is a surface, never the row's command (kaiusap gives none then either).
  if (surfacesOf(d)) return { note: [d.note, held].filter(Boolean).join(" ") };
  // Beside the panel's Open in Claude button, kaiusap's note ("Open in the Claude desktop app") only repeats it, so
  // quiet leaves it out of the command's copy button's tooltip.
  if (d.command) return { cmd: d.command, note: [quiet ? "" : d.note, held,
    d.where === "background" ? "Running in the background: this opens it in this terminal; it keeps running when you leave (← or Ctrl+Z)." : ""].filter(Boolean).join(" ") };
  if (held) return { note: [d.note, held].filter(Boolean).join(" ") };
  // Outside tmux (or in a desktop app) the way back is the button, and its own note says which (the panel drops
  // that one, since the button already says it).
  const fwd = bringForward(d);
  return { note: d.note || (d.demo ? "Example data has no real sessions."
    : fwd && (fwd.kind === "app" || d.where === "not_in_tmux") ? fwd.note
    : d.where === "unknown" ? "kaiusap can't tell whether this session is open somewhere, so it gives no command: resuming it could open the same session in a second process."
    : d.where === "background" ? "Running in the background: claude agents lists it, and claude attach <job> opens it in a terminal."
    : "kaiusap gives no command to reopen this session.") };
}
// Several sessions picked with the box: who they are, and what can be done to all of them.
// The selection panel reuses the pin box's glyphs, so the two never drift apart.
const ICON = {
  pin: () => document.querySelector("#btn-pin svg").outerHTML,
  unpin: () => document.querySelector("#btn-unpin svg").outerHTML,
  tidy: () => document.querySelector("#btn-tidy svg").outerHTML,
};
const CLEAR_ICON = `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3.75 3.75l6.5 6.5M10.25 3.75l-6.5 6.5"/></svg>`;
function actBtn(attr, icon, title, disabled = false) {
  return `<button type="button" class="icon" ${attr} aria-label="${esc(title)}" title="${esc(title)}" ${disabled ? "disabled" : ""}>${icon}</button>`;
}
function pickPanel() {
  const ps = [...picked].filter(n => nodes.includes(n)).sort((a, b) => label(a).localeCompare(label(b)));
  const pinned = ps.filter(n => n.pinned).length;
  panel.innerHTML = `
    <div class="panel-head"><div class="eyebrow">Selection</div><h2>${ps.length} sessions selected</h2></div>
    <ul class="list picks">${ps.map(n => `<li><button type="button" class="peer" data-node="${esc(n.id)}">${esc(label(n))}</button>${rowAct(n)}<span class="sub">${esc(n.groupLabel || "")} · ${esc(statusText(n))}${n.pinned ? " · pinned" : ""}</span></li>`).join("")}</ul>
    <div class="actions">${actBtn("data-pick-pin", ICON.pin(), pinned < ps.length ? `Pin ${ps.length - pinned} unpinned (P)` : "All selected are pinned", pinned === ps.length)}${actBtn("data-pick-unpin", ICON.unpin(), pinned ? `Unpin ${pinned} pinned, without moving them (U)` : "None selected is pinned", !pinned)}${actBtn("data-pick-tidy", ICON.tidy(), "Tidy: re-run the layout so unpinned sessions settle (T)")}${actBtn("data-pick-clear", CLEAR_ICON, "Clear selection (Esc)")}</div>
    <p class="note">Drag any selected session to move them all. Pin and Unpin keep them where they are; Tidy re-runs the layout. Cmd- or Ctrl-click, or a long press, adds or removes one; Esc clears.</p>`;
  panel.querySelectorAll("[data-node]").forEach(b => b.addEventListener("click", () => { const n = byId.get(b.dataset.node); if (n) select({ type: "node", d: n }); }));
  panel.querySelector("[data-pick-pin]").addEventListener("click", () => pinAll(true));
  panel.querySelector("[data-pick-unpin]").addEventListener("click", () => pinAll(false));
  panel.querySelector("[data-pick-tidy]").addEventListener("click", tidy);
  panel.querySelector("[data-pick-clear]").addEventListener("click", () => setPicked(new Set()));
}
// Context in use, from kaiusap's `context` (absent from an older kaiusap). A meter only when the
// provider reports the window (Codex); Claude's limit isn't recorded, so it shows the count alone.
const ktok = n => n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(n);
function contextRow(d) {
  const c = d.context;
  if (!c || !Number.isFinite(c.used)) return "";
  const asOf = c.at ? ` · as of ${ago((Date.now() - tms(c.at)) / 60000)}` : "";
  const sub = `${c.model ? esc(c.model) : ""}${asOf}`.replace(/^ · /, "");
  if (c.limit_source === "provider" && c.limit > 0) {
    const pct = Math.min(100, Math.round(c.used / c.limit * 100));
    return `<dt>Context</dt><dd class="readout">${ktok(c.used)} of ${ktok(c.limit)} tokens (${pct}%)
      <span class="meter" role="meter" aria-valuemin="0" aria-valuemax="${c.limit}" aria-valuenow="${c.used}" aria-label="Context in use"><span style="width:${pct}%"></span></span>
      <span class="ctx-sub">${sub}</span></dd>`;
  }
  return `<dt>Context</dt><dd class="readout" title="The provider doesn't report this session's context limit, so there's no meter.">${ktok(c.used)} tokens<span class="ctx-sub">${sub}</span></dd>`;
}
function sessionPanel(d) {
  const mine = links.filter(l => l.source === d || l.target === d).sort((a, b) => order === "newest" ? a.last - b.last : b.last - a.last);
  const panes = d.tmux_panes || [];
  // An attached tmux session has a window already: the terminal button replaces the attach command.
  // Outside tmux the server looks for the session's title in Ghostty; a Codex thread kaiusap can't place
  // ("unknown") may still be open in a terminal when it's reachable.
  // With surfaces open, a button for each stands in for the one button.
  // Nothing has it open and the app can reopen it: an Open in button beside the command takes the one button's place.
  const open = surfacesOf(d), app = !open && inApp(d), fwd = open || app ? null : bringForward(d);
  const back = getBack(d, !!app);
  // No line under the buttons: what the note adds to them goes in a button's tooltip instead (the command's copy
  // button, else the app's, the one button's or each surface's), so the heading keeps its height. The one button's
  // own note only repeats it, and is dropped. With no button at all the note stays, as the only word on the way back,
  // in the button row: that row (.getback) is always drawn, holding a button's height even when empty (index.html),
  // so the heading is as tall with no buttons as with them.
  const extra = back.note && back.note !== fwd?.note ? back.note : "";
  const tipOn = back.cmd ? "cmd" : app ? "app" : fwd ? "fwd" : open ? "open" : "", more = t => extra ? `${t} ${extra}` : t;
  // The command lines (kaiusap's command, or each background or detached tmux surface's attach line) go in a column of their own,
  // beside the title, status and buttons, so a session with a command is no taller than one without; on a narrow
  // panel the column drops below them (index.html). Beside them, a line too long for the column trails off with "…"
  // (clampCmds); stacked, it wraps in full. Either way it shows whole on hover, and its copy button copies all of it.
  const cmds = (open ? attachLines(open) : "") + (back.cmd ? `<div class="cmd"><code title="${esc(back.cmd)}">${esc(back.cmd)}</code><button type="button" class="icon" data-copy="${esc(back.cmd)}" aria-label="Copy command" title="${esc(extra ? `Copy. ${extra}` : "Copy")}">${COPY_ICON}</button></div>` : "");
  // A redraw replaces the chevrons; one that had focus gets it back.
  const had = panel.contains(document.activeElement) ? document.activeElement : null;
  const refocus = had?.matches("[data-moons]") ? "[data-moons]" : had?.dataset.moonKids ? `[data-moon-kids="${CSS.escape(had.dataset.moonKids)}"]` : null;
  panel.innerHTML = `
    <div class="panel-head session-head"><div class="head-main"><div class="eyebrow">${providerOf(d.provider).name} session</div>
      <h2 class="with-mark">${titleBadge(d)}<span>${esc(label(d))}</span></h2>
    <div class="pill-row">${pill(d)}${fwd ? `<button type="button" class="icon" data-focus="${esc(d.id)}" ${fwd.off
        ? `aria-disabled="true" aria-label="${fwd.text}: unavailable. ${esc(fwd.off)}" title="${esc(tipOn === "fwd" ? more(fwd.off) : fwd.off)}"`
        : `aria-label="${fwd.text}" title="${fwd.tip("this session")}${tipOn === "fwd" && extra ? esc(`. ${extra}`) : ""}"`}>
        ${fwd.icon16}</button>` : ""}
      <span class="focus-msg ${focusMsg.get(d.id)?.ok === false ? "bad" : ""}" role="status" title="${esc(focusMsg.get(d.id)?.message || "")}">${esc(focusMsg.get(d.id)?.short || "")}</span></div>
    <div class="getback">${open ? openInList(d, open, tipOn === "open" ? extra : "") : ""}${app ? inAppButton(app, tipOn === "app" ? extra : "") : ""}${!tipOn && back.note ? `<p class="note">${esc(back.note)}</p>` : ""}</div></div>${cmds ? `<div class="head-back">${cmds}</div>` : ""}</div>
    <dl class="kv">
      ${d.named ? `<dt>Handle</dt><dd>${esc(d.id)}</dd>` : ""}
      <dt>Name</dt><dd>${esc(d.name || "—")}</dd>
      <dt>Directory</dt><dd>${esc(d.dir)}</dd>
      <dt>Status</dt><dd class="readout"${d.activity?.observed_at ? ` title="Activity as of ${esc(new Date(d.activity.observed_at).toLocaleTimeString())}"` : ""}>${esc(statusText(d))}</dd>
      ${runningText(d) ? `<dt>Harness</dt><dd title="The app and version running this session now, which can be older than the version installed">${esc(runningText(d))}</dd>` : ""}
      ${d.former?.length ? `<dt>Formerly</dt><dd title="Handles this session held before; their messages are drawn here, under the names they were sent to">${d.former.map(formerText).join(", ")}</dd>` : ""}
      ${contextRow(d)}
      ${d.where ? `<dt>Where</dt><dd>${esc(whereText(d) || d.where)}</dd>` : ""}
      ${panes.length ? `<dt>tmux</dt><dd>${panes.map(p => `${esc(p.tmux_session)} (${p.attached ? "attached" : "detached"}${p.trusted === false ? ", not yet trusted" : ""})`).join("<br>")}</dd>` : ""}
      <dt>Unread</dt><dd class="readout">${d.unread}</dd>
      ${d.session_key ? `<dt>Session</dt><dd class="with-copy"><span>${esc(d.session_key)}</span>${d.session_id ? `<button type="button" class="icon kv-copy" data-copy="${esc(d.session_id)}" data-label="Copy session id" aria-label="Copy session id" title="Copy session id: ${esc(d.session_id)}">${COPY_ICON}</button>` : ""}</dd>` : ""}
      ${d.owes ? `<dt>Owes</dt><dd>a reply to ${esc(links.find(l => l.open === d.id) ? other(links.find(l => l.open === d.id), d.id).id : "")}</dd>` : ""}
    </dl>
    ${moonList(d)}
    ${mine.length ? `<div><div class="row"><div class="eyebrow">Conversations</div>${orderControl()}</div><ul class="list">${mine.map(l => {
      const p = other(l, d.id), k = key(l), open = openConv === k;
      return `<li class="conv"><button type="button" class="peer conv-toggle" data-conv="${esc(k)}" aria-expanded="${open}">${esc(p.id)}</button><span>${l.count} msg${l.count === 1 ? "" : "s"}</span>${rowAct(p)}<span class="sub">last ${ago(l.last)}${l.open ? " · reply owed by " + esc(l.open) : ""}</span>${open ? `<ul class="list thread-list">${threadItems(l)}</ul>` : ""}</li>`;
    }).join("")}</ul></div>` : ""}`;
  if (refocus) panel.querySelector(refocus)?.focus({ preventScroll: true });
  panel.querySelector("[data-moons]")?.addEventListener("click", e => {
    const b = e.currentTarget, open = b.getAttribute("aria-expanded") !== "true";
    moonsHeld = null; moonsSaved = open ? "open" : "closed";
    try { localStorage.setItem("moon-list", moonsSaved); } catch (err) {}
    disclose(b, panel.querySelector("#moon-body"), open);
  });
  panel.querySelectorAll("[data-moon-kids]").forEach(b => b.addEventListener("click", () => {
    const open = b.getAttribute("aria-expanded") !== "true";
    moonKids.set(b.dataset.moonKids, open);
    disclose(b, document.getElementById(b.getAttribute("aria-controls")), open);
  }));
  // A conversation opens in place under its row, closing any other; the panel redraws with it open or closed.
  // The redraw replaces the button, so a keyboard user (click detail 0) gets focus back on it.
  panel.querySelectorAll("[data-conv]").forEach(b => b.addEventListener("click", e => {
    const k = b.dataset.conv, was = openConv;
    const oldList = was ? panel.querySelector(`[data-conv="${CSS.escape(was)}"]`)?.closest("li")?.querySelector(".thread-list") : null;
    const oldH = oldList ? oldList.getBoundingClientRect().height : 0;
    if (traced?.k === k || was === k) { traced = null; updateNodes(); }
    if (was === k) { // closing: the chevron turns now, the threads ease shut, then the panel redraws
      b.setAttribute("aria-expanded", "false");
      ease(oldList, "height", oldH, 0, () => { openConv = null; select(selected); panel.querySelector(`[data-conv="${CSS.escape(k)}"]`)?.focus(); });
      return;
    }
    openConv = k;
    select(selected);
    // The new threads ease open while the one they replace eases shut, held open by its row's margin.
    const nu = panel.querySelector(`[data-conv="${CSS.escape(k)}"]`)?.closest("li")?.querySelector(".thread-list");
    if (nu) ease(nu, "height", 0, nu.scrollHeight);
    if (was && oldH) ease(panel.querySelector(`[data-conv="${CSS.escape(was)}"]`)?.closest("li"), "marginBottom", oldH, 0);
    if (e.detail === 0) panel.querySelector(`[data-conv="${CSS.escape(k)}"]`)?.focus();
  }));
  // A message in the open conversation lights its line on the map; the session stays selected.
  panel.querySelectorAll(".thread-list [data-msg]").forEach(li => li.addEventListener("click", e => {
    if (e.target.closest("button, a, code")) return;
    const k = li.closest("li.conv")?.querySelector("[data-conv]")?.dataset.conv, id = li.dataset.msg;
    if (!k) return;
    traced = traced?.k === k && traced.id === id ? null : { k, id };
    panel.querySelectorAll(".thread-list [data-msg]").forEach(x => x.classList.toggle("traced", !!traced && x === li));
    updateNodes();
  }));
  // Greyed out: a tap says why under the button, without asking the server.
  panel.querySelector("[data-focus]")?.addEventListener("click", e => {
    if (!fwd.off) return showTerminal(d.id, e.currentTarget);
    focusMsg.set(d.id, { ok: false, short: "Not available", message: fwd.off });
    select(selected);
  });
  panel.querySelector("[data-afocus]")?.addEventListener("click", e => {
    if (!app.off) return showTerminal(d.id, e.currentTarget, null, true);
    focusMsg.set(d.id, { ok: false, short: "Not available", message: app.off });
    select(selected);
  });
  panel.querySelectorAll("[data-sfocus]").forEach(b => b.addEventListener("click", e => {
    const off = b.dataset.off;
    if (!off) return showTerminal(d.id, e.currentTarget, surfaceOf(b));
    focusMsg.set(d.id, { ok: false, short: "Not available", message: off });
    select(selected);
  }));
  clampCmds();
}
// Beside the title, the command column (.head-back) ends at the bottom of the button row (drawn even with no buttons,
// a button tall or as tall as its note, so that bottom is always there) and may reach up to the title's top, no
// further: index.html takes it out of the row's height, and this fits the lines to that space.
// Each command gets as many whole lines as it needs while they fit; when they don't, a short command keeps its own
// and the rest share what's left evenly, at least one line each, each clamped one ending in "…".
// Stacked (a narrow panel) nothing is clamped. Run on each redraw and whenever the panel changes size.
function clampCmds() {
  const back = panel.querySelector(".session-head > .head-back"), codes = back ? [...back.querySelectorAll(".cmd code")] : [];
  if (!codes.length) return;
  codes.forEach(c => c.style.webkitLineClamp = "");
  if (getComputedStyle(back.parentElement).display !== "grid") return;
  // The line height is measured, as one clamped line, since it's "normal" in the CSS; padding and border are a box's own.
  const cs = getComputedStyle(codes[0]), pv = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const pad = pv + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth), gap = parseFloat(getComputedStyle(back).rowGap) || 0;
  const need = codes.map(c => c.scrollHeight - pv);
  codes[0].style.webkitLineClamp = "1";
  const lh = codes[0].clientHeight - pv;
  codes[0].style.webkitLineClamp = "";
  if (!(lh > 0)) return;
  need.forEach((h, i) => need[i] = Math.max(1, Math.round(h / lh)));
  const top = back.parentElement.querySelector("h2")?.getBoundingClientRect().top ?? back.getBoundingClientRect().top;
  let left = Math.floor((back.getBoundingClientRect().bottom - top - gap * (codes.length - 1) - pad * codes.length) / lh);
  // Shortest first: each takes what it needs while that's within an even share of what's left; from the first that
  // isn't, the rest are all clamped to that same share, so the clamped boxes match.
  const give = new Array(codes.length);
  let share = 0;
  need.map((n, i) => i).sort((a, b) => need[a] - need[b]).forEach((i, k, all) => {
    share ||= need[i] > Math.floor(left / (all.length - k)) ? Math.max(1, Math.floor(left / (all.length - k))) : 0;
    give[i] = share || need[i];
    left -= give[i];
  });
  codes.forEach((c, i) => { if (give[i] < need[i]) c.style.webkitLineClamp = String(give[i]); });
}
new ResizeObserver(() => clampCmds()).observe(panel);
document.fonts?.ready.then(() => clampCmds());
// Every surface running the session, oldest first, each a button to it, with no label above them: the buttons say
// where. One in the background, or in a detached tmux session, is shown but isn't a button: its command, when it has
// one, is in the command column beside the row. The result of a
// focus shows beside the status pill, as the one button's does. `extra`, the session's note when no command line
// carries it, ends each tooltip.
function openInList(d, open, extra = "") {
  const tip = t => esc(extra ? `${t} ${extra}` : t);
  return `<div class="open-in"><div class="surfaces">${open.map(s => {
    const look = surfaceLook(s), at = s.process_started_at ? `, since ${new Date(s.process_started_at).toLocaleString()}` : "";
    // A windowless surface's way back is its command beside the row, so here it's named, not a second copy button.
    if (!look.go) return `<span class="surface" title="${tip(look.note)}">${look.icon14 || ""}${look.icon14 ? `<span>${look.text}</span>` : look.text}</span>`;
    const off = surfaceOff(s);
    // look.text is escaped already, so the title is built from parts: escape the rest, not it twice.
    return `<button type="button" data-sfocus data-surface="${surfaceRef(s)}" ${off
      ? `aria-disabled="true" data-off="${esc(off)}" title="${tip(off)}"` : `title="Bring this session forward in ${look.text}${esc(at)}${extra ? esc(`. ${extra}`) : ""}"`}>${look.icon14}<span>${look.text}</span></button>`;
  }).join("")}</div></div>`;
}
// The app a session nothing has open can be reopened in, as a button in the surface buttons' style; the command
// sits beside it. `extra`, the session's note when there's no command line to carry it, ends its tooltip.
function inAppButton(a, extra = "") {
  return `<div class="open-in"><div class="surfaces"><button type="button" data-afocus ${a.off
    ? `aria-disabled="true" title="${esc(extra ? `${a.off} ${extra}` : a.off)}"` : `title="${a.tip("this session")}${extra ? esc(`. ${extra}`) : ""}"`}>${HOST_ICON_14}<span>${a.text}</span></button></div></div>`;
}
// A surface's own attach command, as the copyable line the map shows for kaiusap's command: kaiusap's, not built.
// One in the background has claude attach; a tmux surface has tmux attach, except one a terminal is attached to
// (attached true): its button brings that terminal forward, so the map doesn't also offer a second way in. Detached
// (false) and unknown (null) keep the line. Each command once, oldest surface's first.
function attachLines(open) {
  const cmds = [...new Set(open.filter(s => s.command && (s.kind === "background" || (s.tmux_pane && s.tmux_pane.attached !== true))).map(s => s.command))];
  return cmds.map(c => `<div class="cmd"><code title="${esc(c)}">${esc(c)}</code><button type="button" class="icon" data-copy="${esc(c)}" aria-label="Copy command" title="Copy">${COPY_ICON}</button></div>`).join("");
}
// One word per state, so every pill in a thread list is the same width; the full state is on hover.
function msgPill(m) {
  // offer_pending: held until the user answers kaiusap's offer of this handle.
  const held = m.state === "unread" && m.reason_code === "offer_pending" ? "held: kaiusap has offered this handle to a new session and is waiting for your answer" : "";
  // Held wins over owed: the recipient can't reply to mail that hasn't reached it, so the user is the blocker.
  const full = held ? held + (m.owed ? "; owed: a reply is expected once it's delivered" : "")
    : m.owed ? "owed: a reply is expected" : m.state === "unread" && m.outcome ? `unread, ${m.outcome}` : m.state;
  const word = held ? "held" : m.owed ? "owed" : String(m.state || "").split(",")[0];
  const cls = held ? "held" : m.owed ? "primary" : m.state === "answered" ? "ok" : m.state === "moot" ? "stored"
    : m.state === "unread" ? (m.outcome === "stored" ? "stored" : "primary") : "detached";
  return `<span class="pill msg ${cls}" title="${esc(full)}">${esc(word)}</span>`;
}
// Threads follow in_reply_to (chain_id is kaiusap's loop-limit chain).
function threads(msgs) {
  const byMsg = new Map(msgs.map(m => [m.id, m]));
  const rootOf = m => { const seen = new Set(); while (m.in_reply_to && byMsg.has(m.in_reply_to) && !seen.has(m.id)) { seen.add(m.id); m = byMsg.get(m.in_reply_to); } return m.id; };
  const groups = d3.groups(msgs, rootOf).map(([, ms]) => ms.sort((a, b) => a.atMs - b.atMs));
  const latest = g => d3.max(g, m => m.atMs);
  return groups.sort((a, b) => order === "newest" ? latest(b) - latest(a) : latest(a) - latest(b));
}
// Conversation header: a way back to the session it was opened from, and each end opens its session.
function linkHead(l) {
  const a = nid(l.source), b = nid(l.target), end = id => `<button type="button" class="peer" data-node="${esc(id)}">${esc(id)}</button>`;
  return `${backTo ? `<div class="back-wrap"><button type="button" class="back" data-back>‹ ${esc(label(backTo))}</button></div>` : ""}
    <div class="panel-head"><div class="eyebrow">Conversation</div><h2>${end(a)} and ${end(b)}</h2></div>`;
}
function wireLinkHead() {
  panel.querySelector("[data-back]")?.addEventListener("click", goBack);
  panel.querySelectorAll("[data-node]").forEach(btn => btn.addEventListener("click", () => { const n = byId.get(btn.dataset.node); if (n) select({ type: "node", d: n }); }));
}
function goBack() {
  if (!backTo || !nodes.includes(backTo)) return false;
  const n = backTo, from = selected?.type === "link" ? key(selected.d) : null;
  select({ type: "node", d: n });
  ([...panel.querySelectorAll("[data-link]")].find(b => b.dataset.link === from) || panel.querySelector("[data-link]"))?.focus();
  return true;
}
// The start of a message's text (kaiusap messages --preview), muted and labelled by the field
// it came from, so it isn't taken for the whole message.
const PREVIEW_FROM = { body: "Reply", request: "Request", context: "Context" };
function previewLine(m) {
  if (m.preview == null || m.preview === "") return "";
  return `<span class="preview"><span class="preview-from">${esc(PREVIEW_FROM[m.preview_field] || m.preview_field || "Text")}:</span> ${esc(m.preview)}</span>`;
}
// The one conversation open in a session panel, by link key; it stays open across updates.
let openConv = null;
// A conversation's messages as list items: threads with their replies, or (example data) newest or oldest first.
function threadItems(l) {
  const on = (m, i) => `data-msg="${esc(m.id ?? i)}"${traced?.k === key(l) && traced.id === String(m.id ?? i) ? ' class="traced"' : ""}`;
  if (demo) return l.messages.slice().sort((a, b) => order === "newest" ? a.ago - b.ago : b.ago - a.ago).map((m, i) => `
      <li ${on(m, i)}><span>${esc(m.subject)}</span>${msgPill(m)}
      <span class="sub">${esc(m.from)} → ${esc(m.to)} · ${ago(m.ago)}${m.replyNeeded ? " · answer expected" : ""}</span></li>`).join("");
  const time = m => new Date(m.atMs).toLocaleString();
  return threads(l.messages).map(t => t.map((m, i) => `
      <li class="${i ? "reply" : "thread-start"}${traced?.k === key(l) && traced.id === m.id ? " traced" : ""}" data-msg="${esc(m.id)}"><span>${i ? "↳ " : ""}${esc(m.subject)}</span>${msgPill(m)}${previewLine(m)}
      <span class="sub" title="${esc(time(m))} · ${esc(m.id)}">${esc(m.from)} → ${esc(m.to)} · ${ago(m.ago)}${m.reply_needed ? " · answer expected" : ""}</span></li>`).join("")).join("");
}
function liveLinkPanel(l) {
  const ts = threads(l.messages);
  panel.innerHTML = `
    ${linkHead(l)}
    <dl class="kv"><dt>Messages</dt><dd>${l.count} in ${ts.length} thread${ts.length === 1 ? "" : "s"}</dd><dt>Last</dt><dd>${ago(l.last)}</dd>
      ${l.open ? `<dt>Waiting</dt><dd>${esc(l.open)} owes a reply</dd>` : ""}</dl>
    <div class="row"><div class="eyebrow">Threads</div>${orderControl()}</div>
    <ul class="list">${threadItems(l)}</ul>
    <p class="note">Each message shows only the start of its text, from <code>kaiusap messages --preview</code>, which marks nothing read. The whole message is read with <code>kaiusap read</code> in the recipient's session.</p>`;
  wireLinkHead();
}
function linkPanel(l) {
  if (!demo) return liveLinkPanel(l);
  panel.innerHTML = `
    ${linkHead(l)}
    <dl class="kv"><dt>Messages</dt><dd>${l.count}</dd><dt>Last</dt><dd>${ago(l.last)}</dd>
      ${l.open ? `<dt>Waiting</dt><dd>${esc(l.open)} owes a reply</dd>` : ""}</dl>
    <div class="row"><div class="eyebrow">Messages</div>${orderControl()}</div>
    <ul class="list">${threadItems(l)}</ul>`;
  wireLinkHead();
}

// ---------- example mail (demo only) ----------
const packets = [];
document.getElementById("btn-mail").addEventListener("click", () => {
  const pool = vLinks;
  if (!pool.length) return;
  const l = pool[Math.floor(Math.random() * pool.length)];
  const fwd = Math.random() > 0.5;
  const from = fwd ? l.source : l.target, to = fwd ? l.target : l.source;
  const m = { from: from.id, to: to.id, subject: subjects[Math.floor(Math.random() * subjects.length)], ago: 0, state: to.state === "stored" ? "stored, not read" : "unread", replyNeeded: true };
  l.messages.forEach(x => x.ago += 1);
  l.messages.unshift(m); l.count++; l.last = 0; l.open = to.id;
  to.unread++; to.owes = true;
  if (from.owes && links.every(x => x.open !== from.id || x === l)) from.owes = false;
  packets.push({ l, from, to, t0: performance.now() });
  render();
  select(selected);
});
// d3.timer passes the time since the timer started, not performance.now(), which t0 is measured on.
d3.timer(() => {
  const now = performance.now(), dur = reduced ? 1 : 1100;
  const live = packets.filter(p => now - p.t0 < dur);
  packets.length = 0; packets.push(...live);
  const at = p => d3.easeCubicInOut(Math.max(0, Math.min(1, (now - p.t0) / dur)));
  gPacket.selectAll("circle").data(live).join("circle").attr("class", "packet").attr("r", 5)
    .attr("cx", p => p.from.x + (p.to.x - p.from.x) * at(p))
    .attr("cy", p => p.from.y + (p.to.y - p.from.y) * at(p));
});

// ---------- controls ----------
try { if (localStorage.getItem("show-unnamed") === "0") { opts.unnamed = false; document.getElementById("opt-unnamed").checked = false; } } catch (e) {}
document.getElementById("opt-unnamed").addEventListener("change", e => { opts.unnamed = e.target.checked; try { localStorage.setItem("show-unnamed", opts.unnamed ? "1" : "0"); } catch (err) {} render(); select(selected); });
document.getElementById("opt-spawned").addEventListener("change", e => { opts.spawned = e.target.checked; render(); select(selected); });
document.querySelectorAll("#range [data-range]").forEach(b => b.addEventListener("click", () => setRange(b.dataset.range)));
const nearEl = document.getElementById("opt-near");
try { if (localStorage.getItem("range-near") === "1") nearEl.checked = opts.near = true; } catch (e) {}
nearEl.addEventListener("change", e => { opts.near = e.target.checked; try { localStorage.setItem("range-near", opts.near ? "1" : "0"); } catch (err) {} render(0.1); select(selected); });
document.getElementById("empty").addEventListener("click", e => { if (e.target.closest("#range-all")) setRange("all"); });
// Theme: System follows the OS; Light or Dark overrides it (index.html sets data-theme before paint).
const themeButtons = document.querySelectorAll("#theme [data-theme-choice]");
const showTheme = () => themeButtons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.themeChoice === window.kaiusapTheme.get())));
themeButtons.forEach(b => b.addEventListener("click", () => { window.kaiusapTheme.set(b.dataset.themeChoice); showTheme(); }));
showTheme();
// Panes: how see-through the two panes are over the map, Opaque, Light or Strong (index.html sets it before paint).
const paneButtons = document.querySelectorAll("#panes [data-panes]");
const showPanes = () => paneButtons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.panes === document.documentElement.dataset.panes)));
paneButtons.forEach(b => b.addEventListener("click", () => {
  document.documentElement.dataset.panes = b.dataset.panes; showPanes();
  try { localStorage.setItem("panes", b.dataset.panes); } catch (e) {}
}));
showPanes();
// Every segmented control: the arrow keys move to the next or previous choice and pick it, as in a radio group.
document.addEventListener("keydown", e => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], b = e.target.closest?.(".seg button");
  if (!d || !b) return;
  const bs = [...b.parentElement.querySelectorAll("button:not(:disabled)")], n = bs[(bs.indexOf(b) + d + bs.length) % bs.length];
  if (!n) return;
  e.preventDefault(); n.focus(); n.click();
});
// Scrolling: Automatic, or one answer for both the wheel and the trackpad.
const scrollButtons = document.querySelectorAll("#scrolling [data-scroll]");
const showScroll = () => scrollButtons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.scroll === scrolling)));
scrollButtons.forEach(b => b.addEventListener("click", () => {
  scrolling = b.dataset.scroll; showScroll();
  try { localStorage.setItem("scrolling", scrolling); } catch (e) {}
}));
showScroll();
// ---------- pins and layout ----------
// Pin and Unpin act on the selection (a box selection, or the session open in the panel), else on every
// session; neither moves anything. Tidy is the one that moves: it re-runs the layout so unpinned sessions settle.
function pinScope() {
  if (selected?.type === "pick") { const ps = [...picked].filter(n => vNodes.includes(n)); return { ns: ps, what: `${ps.length} selected` }; }
  if (selected?.type === "node" && vNodes.includes(selected.d)) return { ns: [selected.d], what: label(selected.d) };
  return { ns: vNodes, what: "all" };
}
function pinAll(on) {
  const { ns } = pinScope();
  ns.forEach(n => {
    if (on) { n.fx = n.x; n.fy = n.y; n.pinned = true; }
    else { n.fx = n.fy = null; n.vx = n.vy = 0; n.pinned = false; }
  });
  saveLayout();
  if (selected?.type === "pick") select(selected); else updateNodes();
}
function tidy() { sim.alpha(0.6).restart(); }
function showPinControls() {
  const pin = document.getElementById("btn-pin"), unpin = document.getElementById("btn-unpin");
  if (!pin) return;
  const { ns, what } = pinScope(), on = ns.filter(n => n.pinned).length, off = ns.length - on;
  const set = (b, n, verb, key) => { b.disabled = !n; const t = n ? `${verb} ${what}${what === "all" || ns.length > 1 ? ` (${n})` : ""} (${key})` : `Nothing to ${verb.toLowerCase()}`; b.title = t; b.setAttribute("aria-label", t); };
  set(pin, off, "Pin", "P");
  set(unpin, on, "Unpin", "U");
}
document.getElementById("btn-pin").addEventListener("click", () => pinAll(true));
document.getElementById("btn-unpin").addEventListener("click", () => pinAll(false));
document.getElementById("btn-tidy").addEventListener("click", tidy);
// P, U and T outside text fields.
document.addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === "p" && !document.getElementById("btn-pin").disabled) pinAll(true);
  else if (k === "u" && !document.getElementById("btn-unpin").disabled) pinAll(false);
  else if (k === "t") tidy();
  else return;
  e.preventDefault();
});

// ---------- search ----------
// Fuzzy find over sessions (handle, session name, session id) and repositories (label, directory), and a plain
// text find over messages (subject and preview). Picking a session selects it and centres it; picking a
// repository fits its group in view and outlines its hull briefly; picking a message opens its conversation.
// Score: exact > prefix > word start > substring > in-order letters (fewer gaps and earlier starts score higher).
function fuzzy(q, text) {
  const t = String(text || "").toLowerCase();
  if (!q || !t) return null;
  if (t === q) return { score: 1000, hits: [[0, q.length]] };
  const i = t.indexOf(q);
  if (i === 0) return { score: 900 - t.length, hits: [[0, q.length]] };
  if (i > 0) {
    const w = /[^a-z0-9]/.test(t[i - 1]);
    return { score: (w ? 800 : 700) - i - t.length / 10, hits: [[i, i + q.length]] };
  }
  let pos = -1, gaps = 0, first = -1;
  const hits = [];
  for (const c of q) {
    const j = t.indexOf(c, pos + 1);
    if (j < 0) return null;
    if (first < 0) first = j;
    if (j !== pos + 1 && pos >= 0) gaps++;
    if (hits.length && hits[hits.length - 1][1] === j) hits[hits.length - 1][1] = j + 1; else hits.push([j, j + 1]);
    pos = j;
  }
  return { score: 400 - gaps * 25 - first * 2 - t.length / 10, hits };
}
function marked(text, hits) {
  if (!hits) return esc(text);
  let out = "", at = 0;
  for (const [a, b] of hits) { out += esc(text.slice(at, a)) + "<mark>" + esc(text.slice(a, b)) + "</mark>"; at = b; }
  return out + esc(text.slice(at));
}
// Sessions the Last active range hides are found too, marked as such; picking one shows all again.
function searchCandidates() {
  const out = [], groups = new Map(), shown = new Set(vNodes);
  for (const n of vBase) {
    const hid = !shown.has(n);
    out.push({ kind: "session", n, name: label(n), alt: [n.name, n.handle, n.dir], sid: n.session_id,
      sub: [n.name && n.name !== label(n) ? n.name : null, n.groupLabel, hid && `not active in ${rangeWords()}`].filter(Boolean).join(" · ") });
    if (hid) continue;
    if (!groups.has(n.project)) groups.set(n.project, { kind: "repo", p: n.project, name: groupLabel(n.project), alt: [n.project, n.dir], sub: (n.project || "").replace(/^\/Users\/[^/]+/, "~"), members: [] });
    groups.get(n.project).members.push(n);
  }
  for (const g of groups.values()) { g.sub = `${g.members.length} session${g.members.length === 1 ? "" : "s"} · ${g.sub}`; out.push(g); }
  // Every message on a line, by its subject and the start of its text (the preview, all the map has).
  for (const l of links) for (const m of l.messages || [])
    out.push({ kind: "message", l, m, name: m.subject || "(no subject)", text: m.preview || "", sub: `${m.from} → ${m.to} · ${ago(m.ago)}` });
  return out;
}
// A message matches only on a run of the typed text, in its subject or its preview: loose in-order letters
// would match almost any sentence. A subject match ranks above a preview match; both below a session or
// repository that matches its name from the start or at a word, so a handle still lands on its session.
const MSG_MIN = 3;
function messageMatch(q, c) {
  if (q.length < MSG_MIN) return null;
  const s = c.name.toLowerCase().indexOf(q);
  if (s >= 0) return { score: 650 - s / 10 - c.m.ago / 1e5, hits: [[s, s + q.length]] };
  const p = c.text.toLowerCase().indexOf(q);
  if (p >= 0) return { score: 600 - p / 100 - c.m.ago / 1e5, hits: null, textAt: p, textLen: q.length };
  return null;
}
function searchRank(qRaw) {
  const q = qRaw.trim().toLowerCase();
  if (!q) return [];
  const res = [];
  for (const c of searchCandidates()) {
    if (c.kind === "message") { const mm = messageMatch(q, c); if (mm) res.push({ ...c, ...mm }); continue; }
    const m = fuzzy(q, c.name);
    let best = m ? { score: m.score + 20, hits: m.hits } : null;
    for (const a of c.alt) { const m2 = fuzzy(q, a); if (m2 && (!best || m2.score > best.score)) best = { score: m2.score, hits: null }; }
    // A session id matches only as a run of 4 or more characters: loose in-order letters would match almost any id.
    const at = q.length >= 4 && c.sid ? c.sid.toLowerCase().indexOf(q) : -1;
    if (at >= 0 && (!best || 750 - at > best.score)) best = { score: 750 - at, hits: null, idAt: at, idLen: q.length };
    if (best) res.push({ ...c, score: best.score + (c.kind === "repo" ? 5 : 0), hits: best.hits, idAt: best.idAt, idLen: best.idLen });
  }
  // Eight results, at most five of them messages, so a busy subject can't push every session and repository out.
  let msgs = 0;
  return res.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .filter(r => r.kind !== "message" || ++msgs <= 5).slice(0, 8);
}
// When the id is what matched, the second line leads with it: its first 8 characters, or from the match on
// when that starts later, with the matched run marked.
function subLine(r) {
  if (r.textAt != null) return esc(r.sub) + " · " + snippet(r.text, r.textAt, r.textLen);
  if (r.idAt == null) return esc(r.sub);
  const id = r.sid, a = r.idAt < 8 ? 0 : r.idAt, b = Math.min(id.length, Math.max(a + 8, r.idAt + r.idLen));
  const frag = (a ? "…" : "") + marked(id.slice(a, b), [[r.idAt - a, r.idAt - a + r.idLen]]) + (b < id.length ? "…" : "");
  return `id ${frag}` + (r.sub ? ` · ${esc(r.sub)}` : "");
}
// A preview match: a few words either side of it, the match marked, on one line.
function snippet(text, at, len) {
  const a = Math.max(0, at - 24), b = Math.min(text.length, at + len + 40);
  const s = text.slice(a, b).replace(/\s+/g, " ");
  const i = text.slice(a, at).replace(/\s+/g, " ").length;
  return (a ? "…" : "") + marked(s, [[i, i + len]]) + (b < text.length ? "…" : "");
}
const qEl = document.getElementById("q"), qList = document.getElementById("q-results");
let qRes = [], qIdx = 0;
function showResults() {
  qRes = searchRank(qEl.value);
  qIdx = 0;
  const open = qEl.value.trim() !== "";
  qList.hidden = !open;
  qEl.setAttribute("aria-expanded", String(open));
  if (!open) { qEl.removeAttribute("aria-activedescendant"); return; }
  qList.innerHTML = qRes.length ? qRes.map((r, i) => `<li role="option" id="q-${i}" aria-selected="${i === qIdx}">
      <span class="name">${marked(r.name, r.hits)}</span><span class="kind">${r.kind}</span><span class="sub">${subLine(r)}</span></li>`).join("")
    : `<li class="none" role="option" aria-disabled="true">No match</li>`;
  markActive();
}
function markActive() {
  qList.querySelectorAll("li[role=option][id]").forEach((li, i) => li.setAttribute("aria-selected", String(i === qIdx)));
  if (qRes.length) { qEl.setAttribute("aria-activedescendant", `q-${qIdx}`); document.getElementById(`q-${qIdx}`)?.scrollIntoView({ block: "nearest" }); }
}
function closeResults() { qList.hidden = true; qEl.setAttribute("aria-expanded", "false"); qEl.removeAttribute("aria-activedescendant"); }
// Animate to a transform (instant under reduced motion), then remember it.
function zoomTo(t) {
  if (reduced) { svg.call(zoom.transform, t); saveLayout(); }
  else svg.transition().duration(450).ease(d3.easeCubicOut).call(zoom.transform, t).on("end", saveLayout);
}
// Centre the box [x0,y0,x1,y1] (map coordinates) in the canvas. Keep the current zoom if the box fits at it;
// zoom out only as far as needed when it doesn't. Never zooms in.
function focusBox(x0, y0, x1, y1) {
  const pad = 60, k0 = d3.zoomTransform(svg.node()).k;
  const fit = Math.min((W - pad * 2) / Math.max(1, x1 - x0), (H - pad * 2) / Math.max(1, y1 - y0));
  const k = Math.max(kMin, Math.min(k0, fit));
  const m = viewMid();
  zoomTo(d3.zoomIdentity.translate(m.x - k * (x0 + x1) / 2, m.y - k * (y0 + y1) / 2).scale(k));
}
// A search pick selects: a session is selected and centred; a repository's sessions are all selected and
// fitted in view. With Cmd or Ctrl the pick is added to the current selection.
function pick(r, add = false) {
  if (!r) return;
  closeResults();
  qEl.blur();
  if (r.kind === "message") return pickMessage(r);
  if (r.kind === "session" && !vNodes.includes(r.n)) setRange("all");
  const ns = r.kind === "session" ? [r.n] : r.members.filter(n => vNodes.includes(n));
  if (add) setPicked(new Set([...basePick(), ...ns]));
  else if (ns.length > 1) setPicked(new Set(ns));
  else { if (picked.size) setPicked(new Set(), false); select({ type: "node", d: ns[0] }); }
  // Frame everything now selected (an added pick brings the earlier ones along).
  const all = picked.size ? [...picked].filter(n => vNodes.includes(n)) : ns;
  focusBox(d3.min(all, n => n.x - n.r) - 10, d3.min(all, n => n.y - n.r) - 10, d3.max(all, n => n.x + n.r) + 10, d3.max(all, n => n.y + n.r) + 28);
}
// A message pick selects its line, which opens the conversation in the side panel, and frames both ends.
function pickMessage(r) {
  if (!vLinks.includes(r.l)) setRange("all");
  if (picked.size) setPicked(new Set(), false);
  select({ type: "link", d: r.l });
  const ends = [r.l.source, r.l.target].filter(n => typeof n === "object" && n.x != null);
  if (ends.length) focusBox(d3.min(ends, n => n.x - n.r) - 10, d3.min(ends, n => n.y - n.r) - 10, d3.max(ends, n => n.x + n.r) + 10, d3.max(ends, n => n.y + n.r) + 28);
}
qEl.addEventListener("input", showResults);
qEl.addEventListener("focus", () => { if (qEl.value.trim()) showResults(); });
qEl.addEventListener("keydown", e => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (qList.hidden) showResults();
    if (qRes.length) { qIdx = (qIdx + (e.key === "ArrowDown" ? 1 : qRes.length - 1)) % qRes.length; markActive(); }
  } else if (e.key === "Enter") { e.preventDefault(); pick(qRes[qIdx], e.metaKey || e.ctrlKey); }
  else if (e.key === "Escape") { if (!qList.hidden) closeResults(); else { qEl.value = ""; qEl.blur(); } }
});
qEl.addEventListener("blur", () => setTimeout(closeResults, 120));
qList.addEventListener("mousedown", e => {
  const li = e.target.closest("li[id]");
  if (li) { e.preventDefault(); pick(qRes[+li.id.slice(2)], e.metaKey || e.ctrlKey); }
});
// "/" focuses the search from anywhere outside a text field.
document.addEventListener("keydown", e => {
  if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && !document.activeElement?.isContentEditable) {
    e.preventDefault(); qEl.focus(); qEl.select();
  }
});

// ---------- zoom bar ----------
// Looked up on each call: a zoom event can fire before this part of the script has run.
function showZoom(k) { const el = document.getElementById("z-pct"); if (el) el.textContent = `${Math.round(k * 100)}%`; }
// Scale about the centre of the canvas, so what is in the middle stays there.
function zoomAbout(k) {
  const t0 = d3.zoomTransform(svg.node()), k1 = Math.max(kMin, Math.min(2.5, k));
  const m = viewMid(), cx = (m.x - t0.x) / t0.k, cy = (m.y - t0.y) / t0.k;
  zoomTo(d3.zoomIdentity.translate(m.x - k1 * cx, m.y - k1 * cy).scale(k1));
}
// Fit everything drawn (sessions, labels, repository groups and their names) in the canvas.
function fitAll() {
  if (!vNodes.length) return;
  // The sessions and their repository outlines only, in map coordinates before the zoom transform:
  // nothing in flight or half-drawn (a message dot, the selection box) can stretch the fit.
  const bs = [gHull, gNode].filter(g => g.node().childElementCount).map(g => g.node().getBBox());
  const x0 = d3.min(bs, b => b.x), y0 = d3.min(bs, b => b.y);
  const x1 = d3.max(bs, b => b.x + b.width), y1 = d3.max(bs, b => b.y + b.height);
  // The canvas's real size: W and H have a floor for the layout, which a phone's map can be smaller than.
  // Only the strip between the panes counts (viewRect).
  const v = viewRect(), w = v.x1 - v.x0, h = v.y1 - v.y0;
  const pad = 24, k = Math.min(2.5, (w - pad * 2) / Math.max(1, x1 - x0), (h - pad * 2) / Math.max(1, y1 - y0));
  // Below 40% only when nothing larger fits it all; zooming out by hand then stops there too.
  kMin = Math.min(0.4, k);
  zoom.scaleExtent([kMin, 2.5]);
  zoomTo(d3.zoomIdentity.translate(v.x0 + w / 2 - k * (x0 + x1) / 2, v.y0 + h / 2 - k * (y0 + y1) / 2).scale(k));
}
// The middle of what's selected: a session, the box around a pick of several, or a line's midpoint.
function selectionCentre() {
  const ns = picked.size ? [...picked].filter(n => vNodes.includes(n))
    : selected?.type === "node" && vNodes.includes(selected.d) ? [selected.d]
    : selected?.type === "link" && vNodes.includes(selected.d.source) && vNodes.includes(selected.d.target) ? [selected.d.source, selected.d.target] : [];
  if (!ns.length) return null;
  return { x: (d3.min(ns, n => n.x) + d3.max(ns, n => n.x)) / 2, y: (d3.min(ns, n => n.y) + d3.max(ns, n => n.y)) / 2 };
}
// Move the selection to the middle of the canvas, at the zoom it's at.
function centreSelected() {
  const c = selectionCentre();
  if (!c) return;
  const m = viewMid(), k = d3.zoomTransform(svg.node()).k;
  zoomTo(d3.zoomIdentity.translate(m.x - k * c.x, m.y - k * c.y).scale(k));
}
// Looked up on each call, like the zoom level: select() can run before this part of the script has.
function updateCentre() {
  const btn = document.getElementById("z-centre"), has = !!selectionCentre();
  btn.disabled = !has;
  btn.title = has ? "Centre the selection (Shift+2)" : "Select a session to centre it";
}
const ZSTEP = 1.25;
document.getElementById("z-in").addEventListener("click", () => zoomAbout(d3.zoomTransform(svg.node()).k * ZSTEP));
document.getElementById("z-out").addEventListener("click", () => zoomAbout(d3.zoomTransform(svg.node()).k / ZSTEP));
document.getElementById("z-reset").addEventListener("click", () => zoomAbout(1));
document.getElementById("z-fit").addEventListener("click", fitAll);
document.getElementById("z-centre").addEventListener("click", centreSelected);
// Escape clears a pick of several sessions.
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || !menuEl.hidden || !picked.size) return;
  setPicked(new Set()); e.preventDefault();
});
// Escape in a conversation opened from a session goes back to that session.
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || !menuEl.hidden) return;
  if (selected?.type === "link" && goBack()) e.preventDefault();
});
// Keys, outside text fields: + and − step, Shift+0 is 100%, Shift+1 fits, Shift+2 centres the
// selection.
document.addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  const k = d3.zoomTransform(svg.node()).k;
  if (e.key === "+" || e.key === "=") zoomAbout(k * ZSTEP);
  else if (e.key === "-" || e.key === "_") zoomAbout(k / ZSTEP);
  else if (e.code === "Digit0" && e.shiftKey) zoomAbout(1);
  else if (e.code === "Digit1" && e.shiftKey) fitAll();
  else if (e.code === "Digit2" && e.shiftKey) centreSelected();
  else return;
  e.preventDefault();
});
showZoom(d3.zoomTransform(svg.node()).k);

// ---------- filter panel ----------
// The clock's panel, a disclosure like View options: closes on Escape, an outside click or focus leaving it. The
// sessions pane's clock opens the same panel, moved under it, so the two can't disagree: one range, one panel.
const filterBtn = document.getElementById("btn-filter"), filterEl = document.getElementById("filter");
const treeRangeBtn = document.getElementById("tree-range"), filterHome = filterEl.parentElement;
let filterOwner = filterBtn; // the clock the panel is open from
const inFilter = el => el?.closest?.("#filter, #btn-filter, #tree-range");
function setFilter(open, refocus, owner = filterOwner) {
  if (open && owner !== filterOwner) {
    // Under the pane's tools, or back beside the canvas's clock (wherever placeFilter has put it).
    (owner === treeRangeBtn ? treeRangeBtn.closest(".tree-tools") : filterHome).appendChild(filterEl);
    filterOwner = owner;
  }
  filterEl.hidden = !open;
  for (const b of [filterBtn, treeRangeBtn]) b.setAttribute("aria-expanded", String(open && b === filterOwner));
  if (open) filterEl.querySelector('[aria-pressed="true"]')?.focus();
  else if (refocus) filterOwner.focus();
}
for (const b of [filterBtn, treeRangeBtn])
  b.addEventListener("click", () => setFilter(filterEl.hidden || filterOwner !== b, false, b));
// The clock goes last in the canvas's control row while the row has room for it; otherwise (a narrow phone,
// where the other seven already fill the row) it sits alone in the canvas's top right corner. Checked whenever
// the canvas changes size or the clock's label does: put it in the row, and move it out if it wrapped.
const ctlRow = document.querySelector(".mapctl"), filterCtl = document.getElementById("filterctl");
function placeFilter() {
  if (filterCtl.parentElement !== ctlRow) { ctlRow.insertBefore(filterCtl, document.getElementById("key")); filterCtl.classList.remove("corner"); }
  const top = el => Math.round(el.getBoundingClientRect().top);
  if (Math.abs(top(filterCtl) - top(ctlRow.firstElementChild)) > 2) { stageEl.appendChild(filterCtl); filterCtl.classList.add("corner"); }
}
filterPlaced = true;
new ResizeObserver(placeFilter).observe(stageEl);
filterEl.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); setFilter(false, true); } });
document.addEventListener("pointerdown", e => { if (!filterEl.hidden && !inFilter(e.target)) setFilter(false); });
filterEl.addEventListener("focusout", e => { if (!filterEl.hidden && e.relatedTarget && !inFilter(e.relatedTarget)) setFilter(false); });

// ---------- view options menu ----------
// A disclosure, not an ARIA menu: it holds checkboxes and a switch. Closes on Escape, outside click or focus leaving it.
const menuBtn = document.getElementById("btn-menu"), menuEl = document.getElementById("menu");
function setMenu(open, refocus) {
  menuEl.hidden = !open;
  menuBtn.setAttribute("aria-expanded", String(open));
  if (open) menuEl.querySelector("input, button")?.focus();
  else if (refocus) menuBtn.focus();
}
menuBtn.addEventListener("click", () => setMenu(menuEl.hidden));
menuEl.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); setMenu(false, true); } });
document.addEventListener("pointerdown", e => { if (!menuEl.hidden && !e.target.closest(".menu-wrap")) setMenu(false); });
menuEl.addEventListener("focusout", e => { if (!menuEl.hidden && e.relatedTarget && !e.relatedTarget.closest(".menu-wrap")) setMenu(false); });

// ---------- panel resizing ----------
const asideEl = document.querySelector("aside"), resizer = document.getElementById("resizer"), mainEl = document.querySelector("main");
const narrow = () => matchMedia("(max-width: 760px)").matches;
function setPanel(px, save = true) {
  const m = mainEl.getBoundingClientRect(), tall = narrow();
  const v = tall ? Math.max(120, Math.min(m.height - 160, px)) : Math.max(260, Math.min(Math.min(760, m.width - 280), px));
  holdMap(() => document.documentElement.style.setProperty(tall ? "--panel-h" : "--panel-w", v + "px"));
  if (save) try { localStorage.setItem(tall ? "panel-h" : "panel-w", v); } catch (e) {}
}
// While the sizer is dragged, the map isn't laid out again; it keeps its middle in the middle (holdMap).
let sizing = false;
try {
  const w = localStorage.getItem("panel-w"), h = localStorage.getItem("panel-h");
  if (w) document.documentElement.style.setProperty("--panel-w", w + "px");
  if (h) document.documentElement.style.setProperty("--panel-h", h + "px");
} catch (e) {}
const toggleBtn = document.getElementById("panel-toggle");
function setCollapsed(c, save = true) {
  mainEl.classList.toggle("collapsed", c);
  toggleBtn.setAttribute("aria-expanded", String(!c));
  const lbl = c ? "Show the side panel" : "Hide the side panel";
  toggleBtn.setAttribute("aria-label", lbl); toggleBtn.title = lbl;
  toggleBtn.classList.toggle("shut", c); // the chevron points the way the panel will move
  if (save) try { localStorage.setItem("panel-collapsed", c ? "1" : "0"); } catch (e) {}
}
toggleBtn.addEventListener("pointerdown", e => e.stopPropagation());
toggleBtn.addEventListener("dblclick", e => e.stopPropagation());
// The panel slides out of and back into its edge: a negative margin as wide (or, on a narrow screen, as tall)
// as the panel, so its contents keep their layout while the map grows. The map settles once, at the end.
let panelAnim = null;
function slidePanel(c, save = true) {
  if (reduced) { holdMap(() => setCollapsed(c, save)); return; }
  if (!narrow()) return slideRight(c, save);
  const prop = "marginBottom";
  const cur = panelAnim ? parseFloat(getComputedStyle(asideEl)[prop]) || 0 : null;
  panelAnim?.cancel();
  if (!c) setCollapsed(false, save); // shown before it slides in, so it can be measured
  const size = asideEl.getBoundingClientRect().height;
  toggleBtn.setAttribute("aria-expanded", String(!c));
  toggleBtn.classList.toggle("shut", c);
  sizing = true;
  panelAnim = asideEl.animate([{ [prop]: (cur ?? (c ? 0 : -size)) + "px" }, { [prop]: (c ? -size : 0) + "px" }], { duration: 220, easing: easeOut() });
  // The map stays where it is: no new layout once the panel is in or out, which would set every session drifting.
  panelAnim.onfinish = () => { panelAnim = null; if (c) setCollapsed(true, save); resize(); sizing = false; };
}
// On a wide screen the panel slides out of the right edge frame by frame, so the map can keep its middle in the
// middle (holdMap) in the same frame; a CSS animation would leave it a frame behind. The map isn't laid out again.
function slideRight(c, save) {
  const cur = panelAnim ? parseFloat(asideEl.style.marginRight) || 0 : null;
  panelAnim?.cancel();
  if (!c) setCollapsed(false, save); // shown before it slides in, so it can be measured
  const size = asideEl.getBoundingClientRect().width;
  const from = cur ?? (c ? 0 : -size), to = c ? -size : 0, t0 = performance.now();
  if (!c) asideEl.style.marginRight = from + "px";
  toggleBtn.setAttribute("aria-expanded", String(!c));
  toggleBtn.classList.toggle("shut", c);
  sizing = true;
  let f = 0;
  const tick = now => {
    const k = Math.min(1, (now - t0) / 220), e = 1 - Math.pow(1 - k, 3);
    holdMap(() => { asideEl.style.marginRight = from + (to - from) * e + "px"; });
    if (k < 1) { f = requestAnimationFrame(tick); return; }
    panelAnim = null;
    holdMap(() => { asideEl.style.marginRight = ""; if (c) setCollapsed(true, save); });
    resize(); sizing = false;
  };
  panelAnim = { cancel: () => cancelAnimationFrame(f) };
  f = requestAnimationFrame(tick);
}
toggleBtn.addEventListener("click", () => slidePanel(!mainEl.classList.contains("collapsed")));
try { setCollapsed(localStorage.getItem("panel-collapsed") === "1"); } catch (e) { setCollapsed(false); }
matchMedia("(max-width: 760px)").addEventListener("change", () => setCollapsed(mainEl.classList.contains("collapsed"), false));
resizer.addEventListener("pointerdown", e => {
  if (mainEl.classList.contains("collapsed")) return;
  e.preventDefault(); resizer.setPointerCapture(e.pointerId); resizer.classList.add("active"); sizing = true;
  // One resize per frame, however fast the pointer reports.
  let last = null, frame = 0;
  const at = ev => { const m = mainEl.getBoundingClientRect(); return narrow() ? m.bottom - ev.clientY : m.right - ev.clientX; };
  const move = ev => { last = at(ev); frame ||= requestAnimationFrame(() => { frame = 0; setPanel(last, false); }); };
  const up = ev => {
    cancelAnimationFrame(frame); frame = 0;
    if (last !== null) setPanel(at(ev));
    resizer.classList.remove("active"); sizing = false;
    ["pointermove", "pointerup", "pointercancel"].forEach((t, i) => resizer.removeEventListener(t, i ? up : move));
  };
  resizer.addEventListener("pointermove", move); resizer.addEventListener("pointerup", up); resizer.addEventListener("pointercancel", up);
});
resizer.addEventListener("keydown", e => {
  if (e.target !== resizer || mainEl.classList.contains("collapsed")) return;
  const r = asideEl.getBoundingClientRect(), step = e.shiftKey ? 60 : 20;
  if (!narrow() && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); setPanel(r.width + (e.key === "ArrowLeft" ? step : -step)); }
  if (narrow() && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); setPanel(r.height + (e.key === "ArrowUp" ? step : -step)); }
});
resizer.addEventListener("dblclick", () => {
  if (mainEl.classList.contains("collapsed")) return; holdMap(() => document.documentElement.style.removeProperty(narrow() ? "--panel-h" : "--panel-w")); try { localStorage.removeItem(narrow() ? "panel-h" : "panel-w"); } catch (e) {} });

// ---------- sessions pane ----------
// This machine, moved out of the side panel to a pane on the left, over every session as a tree: repository >
// session > spawned agent. A machine level goes above the repositories once kaiusap reports other machines; until
// then the pane's title names this one. The tree shows what the map shows (Last active and Unnamed sessions apply),
// narrowed by a card and by the text filter; a match keeps the levels above it. Sorting is within each level.
// Selecting is shared with the map both ways. What a closed branch hides that needs you shows on its row.
const leftEl = document.getElementById("left"), treeEl = document.getElementById("tree"), treeSortEl = document.getElementById("tree-sort");
const treeStore = (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
const treeGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
let treeSort = treeGet("tree-sort") || "active", treeRev = treeGet("tree-rev") === "1", treeCard = null, treeSel = null, treeGroups = [];
const treeShut = new Set(JSON.parse(treeGet("tree-shut") || "[]")); // repositories closed
const treeOpen = new Set(JSON.parse(treeGet("tree-open") || "[]"));  // sessions whose agents are shown
treeSortEl.value = treeSort;
const shortAgo = m => m === Infinity || m == null || isNaN(m) ? "—" : m < 1 ? "now" : m < 60 ? `${Math.round(m)}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
function treeTalk() {
  const talk = new Map();
  for (const l of links) for (const id of [nid(l.source), nid(l.target)]) talk.set(id, Math.min(talk.get(id) ?? Infinity, l.last));
  return talk;
}
const flatAgents = (as, deep = 2) => as.flatMap(a => [{ a, deep }, ...flatAgents(a.kids, deep + 1)]);
const agentLook = a => a.ended_at ? "done" : moonStop(a) || "run";
// What needs you on a session or under it: waiting or error (its own, then its agents'), unread, owes.
function needs(n) {
  const ag = flatAgents(n.moons || []).map(x => x.a).filter(a => !a.ended_at);
  return { wait: waitList(n).length ? 1 : 0, agentWait: ag.filter(a => moonStop(a) === "wait").length,
    error: (n.activity?.state === "error" ? 1 : 0) + ag.filter(a => moonStop(a) === "error").length, unread: n.unread || 0, owes: n.owes ? 1 : 0 };
}
function signs(t) {
  const w = t.wait + t.agentWait;
  return `<span class="t-signs">${w ? `<span class="t-sign wait" title="${w} waiting on you">!</span>` : ""}${t.error ? `<span class="t-sign error" title="${t.error} with an error">×</span>` : ""}${t.unread ? `<span class="t-sign unread" title="${t.unread} unread">${t.unread}</span>` : ""}${t.owes ? `<span class="t-sign owes" title="Owes a reply"></span>` : ""}</span>`;
}
const addNeeds = ts => ts.reduce((s, t) => { for (const k in t) s[k] = (s[k] || 0) + t[k]; return s; }, {});
function renderTree() {
  if (!treeEl) return;
  const talk = treeTalk(), cur = selected?.type === "node" ? selected.d : null;
  const card = treeCard ? new Set(statSessions(treeCard)) : null;
  const shown = vNodes.filter(n => !card || card.has(n));
  const mins = new Map(shown.map(n => [n, sinceActive(n, talk)]));
  const started = n => n.started_at ? tms(n.started_at) : -Infinity;
  const cmp = {
    active: (a, b) => mins.get(a) - mins.get(b) || d3.ascending(label(a), label(b)),
    name: (a, b) => d3.ascending(label(a).toLowerCase(), label(b).toLowerCase()),
    started: (a, b) => started(b) - started(a) || d3.ascending(label(a), label(b)),
    harness: (a, b) => d3.ascending(providerOf(a.provider).name, providerOf(b.provider).name) || d3.ascending(label(a), label(b)),
  }[treeSort], dir = treeRev ? -1 : 1;
  const groups = d3.groups(shown, n => n.project).map(([p, ns]) => {
    const keep = ns.map(n => {
      const ags = flatAgents(n.moons || []);
      return { n, ags, open: treeOpen.has(n.id) && ags.length };
    }).sort((a, b) => dir * cmp(a.n, b.n));
    return { p, label: ns[0].groupLabel || p, keep };
  }).filter(g => g.keep.length);
  const gkey = g => treeSort === "name" || treeSort === "harness" ? 0 : treeSort === "active" ? d3.min(g.keep, x => mins.get(x.n)) : -d3.max(g.keep, x => started(x.n));
  groups.sort((a, b) => (a.p === "(released)") - (b.p === "(released)") || (a.p === "(unknown)") - (b.p === "(unknown)") || dir * (gkey(a) - gkey(b) || d3.ascending(a.label, b.label)));
  const html = groups.map(g => {
    const open = !treeShut.has(g.p) || !!card;
    const t = addNeeds(g.keep.map(x => needs(x.n)));
    return `<li class="t-group" role="treeitem" aria-expanded="${open}"><div class="t-row" data-tg="${esc(g.p)}" tabindex="0" title="${esc(g.label)}"><span class="t-tw"></span><span></span><span class="t-name">${esc(g.label)}</span>${open ? "<span></span>" : signs(t)}<span class="t-when">${g.keep.length}</span><span></span></div>
      <ul role="group"${open ? "" : " hidden"}>${g.keep.map(({ n, ags, open: ao }) => {
        const t = needs(n), fill = css(providerOf(n.provider).fill), live = ags.filter(x => !x.a.ended_at).length;
        const sess = `<div class="t-row${n === cur ? " current" : ""}${n.state === "stored" || n.released ? " dim" : ""}" style="--deep:1" data-node="${esc(n.id)}" tabindex="0" title="${esc(`${label(n)} · ${providerOf(n.provider).name} · ${statusText(n)}`)}"${n === cur ? ` aria-current="true"` : ""}>
          <span class="t-tw${ags.length ? "" : " none"}" data-ta="${esc(n.id)}"></span><span class="t-dot ${n.named ? "" : "unnamed"} ${n.state === "stored" ? "stored" : ""}${n.activity?.state === "working" ? " work" : ""}" style="background:${fill}"></span>
          <span class="t-name">${esc(label(n))}${live && !ao ? ` <small class="t-when" title="${live} spawned agent${live === 1 ? "" : "s"} under way">· ${live}</small>` : ""}</span>${signs(ao ? { ...t, agentWait: 0, error: n.activity?.state === "error" ? 1 : 0 } : t)}<span class="t-when">${shortAgo(mins.get(n))}</span>${rowAct(n)}</div>`;
        const kids = ags.map(({ a, deep }) => {
          const look = agentLook(a);
          return `<li role="treeitem"><div class="t-row t-agent${moonPick === a.session_key ? " current" : ""}" style="--deep:${deep}" data-moon="${esc(a.session_key)}" data-of="${esc(n.id)}" tabindex="0" title="${esc(moonText(a))}">
            <span class="t-tw none"></span><span class="t-dot agent ${look}"></span><span class="t-name">${esc(a.label || a.kind || "Spawned agent")}</span><span></span><span class="t-when">${a.ended_at ? shortAgo((Date.now() - tms(a.ended_at)) / 60000) : look === "run" ? "now" : ""}</span><span></span></div></li>`;
        }).join("");
        return `<li role="treeitem"${ags.length ? ` aria-expanded="${!!ao}"` : ""}>${sess}${ags.length ? `<ul role="group"${ao ? "" : " hidden"}>${kids}</ul>` : ""}</li>`;
      }).join("")}</ul></li>`;
  }).join("");
  treeGroups = groups.map(g => g.p);
  showAllToggle();
  if (treeEl.dataset.html !== html) { slideTree(() => { treeEl.innerHTML = html; }); treeEl.dataset.html = html; stepDots(); }
  const hidden = nodes.length - vNodes.length, n = d3.sum(groups, g => g.keep.length);
  const { tally } = summary();
  document.getElementById("tree-foot").textContent = [!n && "No sessions to show.", hidden && `${hidden} hidden by the map's filters.`, tally].filter(Boolean).join(" ");
  // A session selected on the map is brought into view in the tree, once per selection.
  const key = cur?.id ?? null;
  if (key !== treeSel) { treeSel = key; treeEl.querySelector(".t-row.current")?.scrollIntoView({ block: "nearest" }); }
}
// A redraw makes the rows afresh, which would start their turn-running rings over: put each back in step with its
// session's ring on the map. One that's only just starting there has no start time yet, and the row's starts with it.
function stepDots() {
  if (stillMotion.matches || !nodeSel) return;
  const at = new Map();
  nodeSel.each(function (d) {
    if (d.activity?.state === "working") at.set(d.id, this.querySelector(".wring")?.getAnimations()[0]?.startTime);
  });
  for (const dot of treeEl.querySelectorAll(".t-dot.work")) {
    const t = at.get(dot.parentNode.dataset.node);
    if (t != null) for (const a of dot.getAnimations({ subtree: true })) a.startTime = t;
  }
}
// When the tree redraws, each row that moved slides from where it was to where it is now, and a row that wasn't
// shown fades in; under reduced motion they just move. Focus stays on the row it was on.
const rowKey = r => r.dataset.tg != null ? "g:" + r.dataset.tg : r.dataset.node ? "s:" + r.dataset.node : "a:" + r.dataset.moon;
function slideTree(redraw) {
  const shownRows = () => [...treeEl.querySelectorAll(".t-row")].filter(r => r.getClientRects().length);
  const was = new Map(shownRows().map(r => [rowKey(r), r.getBoundingClientRect().top]));
  const focused = treeEl.contains(document.activeElement) ? rowKey(document.activeElement.closest(".t-row") || document.activeElement) : null;
  redraw();
  if (focused) shownRows().find(r => rowKey(r) === focused)?.focus({ preventScroll: true });
  if (stillMotion.matches || !was.size) return;
  for (const r of shownRows()) {
    const from = was.get(rowKey(r));
    if (from == null) r.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: easeOut() });
    else {
      const dy = from - r.getBoundingClientRect().top;
      if (Math.abs(dy) > 1) r.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 360, easing: easeOut() });
    }
  }
}
function renderMachine() {
  const { title } = summary();
  // Sorting by start time needs kaiusap to report when sessions started; until it does, the choice is off.
  const opt = treeSortEl.querySelector('[value="started"]'), has = nodes.some(n => n.started_at);
  if (opt.disabled === has) { opt.disabled = !has; opt.title = has ? "" : "kAIusap doesn't report when sessions started yet"; }
  if (!has && treeSort === "started") { treeSort = "active"; treeSortEl.value = treeSort; showFlip(); }
  document.getElementById("mach-count").textContent = title;
  const counts = statCounts();
  const cards = [["reach", "reachable"], ["unread", "unread"], ["owed", "replies owed"], ...(demo ? [] : [["unnamed", "unnamed"]])];
  if (treeCard && !statSessions(treeCard).length) treeCard = null;
  const FUNNEL = `<svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M2 2.75h10L8.25 7.5v4l-2.5-1.25V7.5z"/></svg>`;
  const html = cards.map(([k, l]) => {
    const go = counts[k], what = l === "replies owed" ? "session that owes a reply" : l + " session", on = treeCard === k;
    return `<div class="stat${counts[k] ? ` lit is-${k}` : ""}${treeCard && !on ? " muted" : ""}${on ? " filtering" : ""}" role="group" aria-label="${counts[k]} ${l}">`
      + `<span class="kbody" aria-hidden="true"></span><span class="kcap" aria-hidden="true"><span class="kface"></span></span>`
      + `<button type="button" class="stat-step" data-step="${k}" title="Show each ${what} in turn" aria-label="Show the next ${what} (${counts[k]} ${l})"${go ? "" : " disabled"}><span><i class="led" aria-hidden="true"></i>${l}</span><b>${counts[k]}</b></button>`
      + `<button type="button" class="stat-funnel" data-tcard="${k}" aria-pressed="${on}" title="${on ? "Show all sessions in the list" : `List only the ${what}s`}" aria-label="${on ? "Show all sessions in the list" : `List only the ${what}s`}"${go ? "" : " disabled"}>${FUNNEL}</button></div>`;
  }).join("");
  const el = document.getElementById("mach-stats");
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  renderTree();
}
document.getElementById("mach-stats").addEventListener("click", e => {
  const b = e.target.closest("[data-tcard]");
  if (!b || b.disabled) return;
  treeCard = treeCard === b.dataset.tcard ? null : b.dataset.tcard;
  renderMachine();
  document.querySelector(`#mach-stats [data-tcard="${b.dataset.tcard}"]`)?.focus(); // the cards were redrawn
});
// Collapse all closes every repository and every session's agents; Expand all opens every repository.
const allBtn = document.getElementById("tree-all");
const allShut = () => treeGroups.length > 0 && treeGroups.every(p => treeShut.has(p));
function showAllToggle() {
  // While a card's funnel lists only its sessions, every repository with one is shown open; the button waits.
  allBtn.disabled = !!treeCard;
  const shut = allShut(), lbl = treeCard ? "Collapse all: unavailable while a card filters the list"
    : shut ? "Expand all repositories (Option-click: everything)" : "Collapse all (Option-click: expand everything)";
  if (allBtn.dataset.shut === String(shut) && allBtn.title === lbl) return;
  allBtn.dataset.shut = String(shut);
  allBtn.setAttribute("aria-label", lbl); allBtn.title = lbl;
  allBtn.classList.toggle("shut", shut);
}
// With Option (Alt), it opens the whole tree instead: every repository and every session's agents.
allBtn.addEventListener("click", e => {
  if (e.altKey) { treeShut.clear(); withAgents().forEach(id => treeOpen.add(id)); }
  else if (allShut()) treeShut.clear(); else { treeGroups.forEach(p => treeShut.add(p)); treeOpen.clear(); }
  treeSave();
});
// The sessions with spawned agents, all of them or one repository's: the rows that open to show agents.
const withAgents = p => nodes.filter(n => n.moons?.length && (p === undefined || n.project === p)).map(n => n.id);
function treeSave() {
  treeStore("tree-shut", JSON.stringify([...treeShut])); treeStore("tree-open", JSON.stringify([...treeOpen]));
  renderTree();
}
// A repository and everything under it (Option-click on its row, Option with the left or right arrow): the
// repository and each of its sessions' agents, opened or closed together.
function treeDeep(p, open) {
  if (open) treeShut.delete(p); else treeShut.add(p);
  for (const id of withAgents(p)) open ? treeOpen.add(id) : treeOpen.delete(id);
  treeSave();
}
treeSortEl.addEventListener("change", () => { treeSort = treeSortEl.value; treeStore("tree-sort", treeSort); showFlip(); renderTree(); });
// The order can be reversed, at both levels: sessions within a repository and the repositories themselves. The
// released and unknown groups stay last. The button's title says which way the list runs now.
const FLIP = { active: ["Most recent first", "Oldest first"], name: ["A to Z", "Z to A"], started: ["Newest first", "Oldest first"], harness: ["A to Z", "Z to A"] };
function showFlip() {
  const flipBtn = document.getElementById("tree-flip"); // looked up here: renderMachine can run before this part has
  flipBtn.setAttribute("aria-pressed", String(treeRev));
  flipBtn.title = FLIP[treeSort][treeRev ? 1 : 0];
  flipBtn.setAttribute("aria-label", `Reverse the order (now ${flipBtn.title.toLowerCase()})`);
}
document.getElementById("tree-flip").addEventListener("click", () => { treeRev = !treeRev; treeStore("tree-rev", treeRev ? "1" : undefined); showFlip(); renderTree(); });
showFlip();
function treeToggle(set, k, store, open) {
  open ? set.add(k) : set.delete(k);
  treeStore(store, JSON.stringify([...set]));
  renderTree();
}
function treeAct(row, e) {
  const tg = row.dataset.tg, node = row.dataset.node, moon = row.dataset.moon;
  if (tg != null) return e.altKey ? treeDeep(tg, treeShut.has(tg)) : treeToggle(treeShut, tg, "tree-shut", !treeShut.has(tg));
  if (node) {
    const n = byId.get(node);
    if (e.target.closest("[data-ta]") || (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      if (n?.moons?.length) treeToggle(treeOpen, node, "tree-open", e.key ? e.key === "ArrowRight" : !treeOpen.has(node));
      return;
    }
    if (n) goTo(n);
  }
  if (moon) { const n = byId.get(row.dataset.of); if (n) pickMoon(n, moon); }
}
treeEl.addEventListener("click", e => { const row = e.target.closest(".t-row"); if (row && !e.target.closest(".row-act")) treeAct(row, e); });
treeEl.addEventListener("keydown", e => {
  const row = e.target.closest(".t-row");
  if (!row || e.target.closest(".row-act")) return;
  const rows = [...treeEl.querySelectorAll(".t-row")].filter(r => r.getClientRects().length), i = rows.indexOf(row);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); rows[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus(); }
  else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); treeAct(row, {}); }
  else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && (row.dataset.node || row.dataset.tg != null)) {
    e.preventDefault();
    if (row.dataset.tg != null) (e.altKey ? treeDeep : (p, open) => treeToggle(treeShut, p, "tree-shut", !open))(row.dataset.tg, e.key === "ArrowRight");
    else treeAct(row, e);
    refocusRow(row);
  }
  // * opens every row at the focused one's level (the WAI-ARIA tree pattern): every repository, or every session
  // with agents in this one's repository. It never closes any.
  else if (e.key === "*") {
    e.preventDefault();
    if (row.dataset.tg != null) treeShut.clear();
    else if (row.dataset.node) { const p = byId.get(row.dataset.node)?.project; withAgents(p).forEach(id => treeOpen.add(id)); }
    else return;
    treeSave(); refocusRow(row);
  }
});
// The tree was redrawn: focus the row that had it, as redrawn.
const refocusRow = row => treeEl.querySelector(row.dataset.tg != null ? `[data-tg="${CSS.escape(row.dataset.tg)}"]` : `[data-node="${CSS.escape(row.dataset.node)}"]`)?.focus();
// Hovering a session's row lights it on the map, as hovering its circle does.
treeEl.addEventListener("mouseover", e => { const r = e.target.closest("[data-node]"); if (r && !held) highlight(byId.get(r.dataset.node) || null); });
treeEl.addEventListener("mouseleave", () => { if (!held) highlight(null); });
// On a phone there's no room for a pane: the sessions pane's contents move into the bottom sheet, where This machine
// was, and take turns with the session there. Folded, they're one line saying what needs you; a tap opens them.
const machBody = document.getElementById("mach-body"), machHome = document.getElementById("mach");
// In the wide pane the tree scrolls on its own, below the header (#tree-scroll), so rows brought into view (a
// selection, the arrow keys) can't land under it and nothing here is needed. On a phone the sheet scrolls as a whole
// and the header is sticky in it, from the sheet's very top: the title moves up over the sheet's top padding
// (--stick-top) and the rest goes right under it (--head-top). Rows brought into view stop below the header, not
// under it: the sheet keeps scroll padding as tall as the header, which the cards and the sheet's width can change.
const treeHead = document.querySelector("#mach-body .tree-head");
function padTree() {
  const sc = document.getElementById("dock");
  if (!narrow()) { for (const p of ["--stick-top", "--head-top", "scroll-padding-top"]) sc.style.removeProperty(p); return; }
  const pt = parseFloat(getComputedStyle(sc).paddingTop) || 0;
  sc.style.setProperty("--stick-top", -pt + "px");
  const sumH = sc.querySelector(":scope > summary").getBoundingClientRect().height;
  sc.style.setProperty("--head-top", Math.round(sumH - pt) + "px");
  sc.style.scrollPaddingTop = Math.ceil(sumH + treeHead.getBoundingClientRect().height) + 4 + "px";
}
{ const ro = new ResizeObserver(padTree); [treeHead, document.querySelector("#dock > summary")].forEach(el => ro.observe(el)); }
function placeMachine() {
  const to = narrow() ? document.getElementById("dock-body") : machHome;
  if (machBody.parentElement !== to) {
    if (narrow()) to.replaceChildren(machBody); else { document.getElementById("dock-body").replaceChildren(); to.appendChild(machBody); }
  }
  padTree(); // the scroller changed
}
function foldedLine() {
  const ns = vNodes, t = addNeeds(ns.map(needs)), w = t.wait + t.agentWait, c = statCounts(); // the cards' counts
  const bits = [`${ns.length} session${ns.length === 1 ? "" : "s"}`, w && `${w} waiting`, t.error && `${t.error} with an error`, c.unread && `${c.unread} unread`, c.owed && `${c.owed} owe${c.owed === 1 ? "s" : ""} a reply`].filter(Boolean);
  return `<button type="button" class="mini-line" data-open-machine aria-label="Show all sessions: ${esc(bits.join(", "))}">${CHEVRON}<span>${esc(bits.join(" · "))}</span></button>`;
}
miniEl.addEventListener("click", e => { if (e.target.closest("[data-open-machine]")) setMachine(true); });
matchMedia("(max-width: 760px)").addEventListener("change", () => { placeMachine(); renderDock(); renderMachine(); });
const leftToggle = document.getElementById("left-toggle");
// The pane slides in and out of the left edge, as the side panel does on the right. Each change of its width keeps
// the middle of the map in the middle (recentre), in the same frame.
let leftAnim = null;
function holdMap(step) {
  step();
  recentre();
}
function slideLeft(shut) {
  const w = leftEl.getBoundingClientRect().width || parseFloat(getComputedStyle(leftEl).width) || 300;
  leftAnim?.cancel(); leftAnim = null;
  if (reduced || stillMotion.matches) { holdMap(() => setLeft(shut)); return; }
  if (!shut) holdMap(() => { setLeft(false); leftEl.style.marginLeft = -w + "px"; });
  sizing = true;
  const from = shut ? 0 : -w, to = shut ? -w : 0, t0 = performance.now();
  // Frame by frame rather than a CSS animation, so the map can be held still in the same frame.
  const tick = now => {
    const k = Math.min(1, (now - t0) / 220), e = 1 - Math.pow(1 - k, 3);
    holdMap(() => { leftEl.style.marginLeft = from + (to - from) * e + "px"; });
    if (k < 1) { leftAnim = { cancel: () => cancelAnimationFrame(f) }; f = requestAnimationFrame(tick); return; }
    leftAnim = null;
    holdMap(() => { leftEl.style.marginLeft = ""; if (shut) setLeft(true); });
    resize(); sizing = false;
  };
  let f = requestAnimationFrame(tick);
}
function setLeft(shut, save = true) {
  mainEl.classList.toggle("left-shut", shut);
  leftToggle.classList.toggle("shut", shut);
  leftToggle.setAttribute("aria-expanded", String(!shut));
  const lbl = shut ? "Show the sessions pane" : "Hide the sessions pane";
  leftToggle.setAttribute("aria-label", lbl); leftToggle.title = lbl;
  if (save) treeStore("left-shut", shut ? "1" : "0");
}
leftToggle.addEventListener("click", () => slideLeft(!mainEl.classList.contains("left-shut")));
leftToggle.addEventListener("pointerdown", e => e.stopPropagation());
leftToggle.addEventListener("dblclick", e => e.stopPropagation());
// Its width: dragged on its edge, or with the arrow keys there; a double-click goes back to the default. The map
// is held still while it changes, as when the pane slides.
const leftResizer = document.getElementById("left-resizer");
function setLeftW(px, save = true) {
  const m = mainEl.getBoundingClientRect(), v = Math.round(Math.max(220, Math.min(Math.min(520, m.width - 560), px)));
  holdMap(() => document.documentElement.style.setProperty("--left-w", v + "px"));
  if (save) treeStore("left-w", v);
}
{ const w = treeGet("left-w"); if (w) document.documentElement.style.setProperty("--left-w", w + "px"); }
leftResizer.addEventListener("pointerdown", e => {
  if (mainEl.classList.contains("left-shut") || e.target.closest("#left-toggle")) return;
  e.preventDefault(); leftResizer.setPointerCapture(e.pointerId); leftResizer.classList.add("active"); sizing = true;
  let last = null, frame = 0;
  const at = ev => ev.clientX - mainEl.getBoundingClientRect().left;
  const move = ev => { last = at(ev); frame ||= requestAnimationFrame(() => { frame = 0; setLeftW(last, false); }); };
  const up = ev => {
    cancelAnimationFrame(frame); frame = 0;
    if (last !== null) setLeftW(at(ev));
    leftResizer.classList.remove("active"); resize(); sizing = false;
    ["pointermove", "pointerup", "pointercancel"].forEach((t, i) => leftResizer.removeEventListener(t, i ? up : move));
  };
  leftResizer.addEventListener("pointermove", move); leftResizer.addEventListener("pointerup", up); leftResizer.addEventListener("pointercancel", up);
});
leftResizer.addEventListener("keydown", e => {
  if (e.target !== leftResizer || mainEl.classList.contains("left-shut") || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  e.preventDefault();
  sizing = true; setLeftW(leftEl.getBoundingClientRect().width + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 60 : 20)); resize(); sizing = false;
});
leftResizer.addEventListener("dblclick", e => {
  if (mainEl.classList.contains("left-shut") || e.target.closest("#left-toggle")) return;
  sizing = true; holdMap(() => document.documentElement.style.removeProperty("--left-w")); treeStore("left-w"); resize(); sizing = false;
});
setLeft(treeGet("left-shut") === "1", false);
treeReady = true;
placeMachine();

// ---------- size ----------
const stage = document.getElementById("stage");
// Re-layout only when the map's size really changes; the observer also fires once on load,
// and a restart then would undo the restored layout.
// When the strip between the panes changes (a pane opening, closing or resized, or the window), the map slides
// sideways by as much as the strip's middle moved, half the change, so what was in the middle stays in the middle;
// its zoom stays as it is. The map runs under the panes, so it's the strip that's measured, not the map. Not on a
// phone, whose panel opens from the bottom.
let viewX = null;
function recentre() {
  const v = viewRect(), c = (v.x0 + v.x1) / 2, was = viewX, sw = stageEl.getBoundingClientRect().width;
  viewX = c; viewX0 = v.x0;
  // The map's own controls, hint and empty note keep to the strip.
  const vl = v.x0 + "px", vr = Math.max(0, sw - v.x1) + "px";
  // The hint needs the strip's width beside the control bars; a narrower strip goes without it.
  mainEl.classList.toggle("strip-narrow", v.x1 - v.x0 < 720);
  if (mainEl.style.getPropertyValue("--view-l") !== vl || mainEl.style.getPropertyValue("--view-r") !== vr) {
    mainEl.style.setProperty("--view-l", vl); mainEl.style.setProperty("--view-r", vr);
    // The clock's room in the control row changed with the strip, which the stage's own observer doesn't see.
    if (filterPlaced) placeFilter();
  }
  if (was == null || narrow() || Math.abs(c - was) < 0.5) return;
  svg.call(zoom.translateBy, (c - was) / d3.zoomTransform(svg.node()).k, 0);
}
function resize() {
  recentre();
  const v = viewRect();
  const w = Math.max(300, v.x1 - v.x0), h = Math.max(260, v.y1 - v.y0);
  if (Math.abs(w - W) < 2 && Math.abs(h - H) < 2) return;
  // Places are kept from the map's centre (W/2, H/2), where the physics pulls too. Move every session, pinned or
  // not, with the centre, and the view back by as much, so nothing moves on screen and a pinned session keeps its
  // place from the centre: else a pane resized before a reload left pins half the change out of place.
  const dx = (w - W) / 2, dy = (h - H) / 2;
  W = w; H = h;
  if (!nodes.length) return;
  for (const n of nodes) {
    if (n.x != null) { n.x += dx; n.y += dy; }
    if (n.fx != null) { n.fx += dx; n.fy += dy; }
  }
  svg.call(zoom.translateBy, -dx, -dy);
  ticked();
}
{ const ro = new ResizeObserver(resize); [stage, asideEl, leftEl].forEach(el => ro.observe(el)); }
resize();
renderLegend();
// On a wide screen the dock stays as the viewer left it. On a phone it's one of two sections (see the styles): it
// opens with nothing selected and folds when a session is picked, and a tap on the folded session opens that again.
const dockSaved = () => { try { return localStorage.getItem("dock-open") !== "0"; } catch (e) { return true; } };
dockEl.open = narrow() ? !selected : dockSaved();
dockEl.addEventListener("toggle", () => { if (!narrow()) try { localStorage.setItem("dock-open", dockEl.open ? "1" : "0"); } catch (e) {} });
function setMachine(open) {
  if (!narrow() || open === (dockEl.open && !dockEl.classList.contains("closing"))) return;
  dockEl.querySelector("summary").click(); // the same eased open or close as a tap on its title
}
panel.addEventListener("click", e => { if (narrow() && dockEl.open && !e.target.closest("a, button")) setMachine(false); });
matchMedia("(max-width: 760px)").addEventListener("change", e => { dockEl.classList.remove("closing"); dockEl.open = e.matches ? !selected : dockSaved(); });
// The dock and the legend open and close smoothly: the body's height eases between 0 and its own, over the
// dock's 0.22s --ease-out. The chevron turns at the start either way. No motion under prefers-reduced-motion.
function smoothDetails(el) {
  const sum = el.querySelector("summary"), body = sum.nextElementSibling;
  let anim = null;
  sum.addEventListener("click", e => {
    if (reduced) return;
    e.preventDefault();
    const opening = anim ? el.classList.contains("closing") : !el.open;
    const from = anim || el.open ? body.getBoundingClientRect().height : 0; // a closed body may still report its height
    anim?.cancel();
    el.classList.toggle("closing", !opening);
    if (opening) el.open = true;
    const cap = parseFloat(body.style.maxHeight) || Infinity; // a height set with the grip
    const to = opening ? Math.min(cap, body.scrollHeight) : 0;
    body.style.overflow = "hidden";
    anim = body.animate([{ height: from + "px", opacity: opening ? 0 : 1 }, { height: to + "px", opacity: opening ? 1 : 0 }],
      { duration: 220, easing: getComputedStyle(document.documentElement).getPropertyValue("--ease-out").trim() || "ease-out" });
    anim.onfinish = () => {
      anim = null; body.style.overflow = "";
      if (!opening) { el.open = false; el.classList.remove("closing"); }
    };
  });
}
smoothDetails(dockEl);
// An open dock's grab handle, and its title row, set the most its body may take (max-height, so a body with less
// to show stays short); past that the body scrolls. Up gives the dock more room, down gives the panel more. The
// panel above keeps at least 80px. Dragging the body to its full contents clears the limit, and so does a
// double-click or Home. Kept in localStorage per dock. The title row starts a drag only once the pointer has moved 4px,
// so a click still opens and closes it.
function dockSizer(el, key) {
  const grip = el.querySelector(".grip"), sum = el.querySelector("summary"), body = sum.nextElementSibling;
  const set = (h, save = true) => {
    if (h == null || h >= body.scrollHeight - 1) { body.style.maxHeight = ""; body.classList.remove("sized"); h = null; }
    else { body.style.maxHeight = h + "px"; body.classList.add("sized"); }
    if (save) try { h == null ? localStorage.removeItem(key) : localStorage.setItem(key, Math.round(h)); } catch (e) {}
    values();
  };
  // The separator reports the body's height in px, from the least it can take to its full contents.
  const values = () => {
    grip.setAttribute("aria-valuemin", 48);
    grip.setAttribute("aria-valuemax", Math.round(Math.max(48, body.scrollHeight)));
    grip.setAttribute("aria-valuenow", Math.round(body.getBoundingClientRect().height));
  };
  grip.addEventListener("focus", values);
  el.addEventListener("toggle", values);
  try { const h = +localStorage.getItem(key); if (h) { body.style.maxHeight = h + "px"; body.classList.add("sized"); } } catch (e) {}
  const clamp = (h, from) => Math.max(48, Math.min(h, body.scrollHeight, from + panel.getBoundingClientRect().height - 80));
  let dragged = false;
  const start = (e, src, threshold) => {
    if (!el.open || el.classList.contains("closing") || e.button || (el === dockEl && narrow())) return;
    const y0 = e.clientY, h0 = body.getBoundingClientRect().height;
    let live = !threshold, last = null, frame = 0;
    const begin = () => { live = true; src.setPointerCapture(e.pointerId); grip.classList.add("active"); document.body.style.cursor = "row-resize"; };
    if (live) { e.preventDefault(); begin(); }
    const move = ev => {
      if (!live && Math.abs(ev.clientY - y0) < 4) return;
      if (!live) begin();
      last = clamp(h0 + y0 - ev.clientY, h0);
      frame ||= requestAnimationFrame(() => { frame = 0; set(last, false); });
    };
    const up = () => {
      cancelAnimationFrame(frame); frame = 0;
      if (last !== null) { set(last); dragged = threshold; }
      grip.classList.remove("active"); document.body.style.cursor = "";
      ["pointermove", "pointerup", "pointercancel"].forEach((t, i) => src.removeEventListener(t, i ? up : move));
    };
    src.addEventListener("pointermove", move); src.addEventListener("pointerup", up); src.addEventListener("pointercancel", up);
  };
  grip.addEventListener("pointerdown", e => start(e, grip, false));
  sum.addEventListener("pointerdown", e => start(e, sum, true));
  // A drag that began on the title row doesn't also toggle the dock (caught before smoothDetails sees it).
  el.addEventListener("click", e => { if (dragged && sum.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } dragged = false; }, true);
  grip.addEventListener("dblclick", () => set(null));
  grip.addEventListener("keydown", e => {
    if (e.key === "Home") { e.preventDefault(); set(null); return; } // as a double-click: fit the contents
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const h = body.getBoundingClientRect().height, step = e.shiftKey ? 60 : 20;
    set(clamp(h + (e.key === "ArrowUp" ? step : -step), h));
  });
}
dockSizer(dockEl, "dock-h");

// ---------- the Key ----------
// A card over the map, anchored 8px above the control bars and right-aligned with them, so opening it never takes
// room from the side panel; on a phone, a bottom sheet of at most half the screen (kaiusap-DS "Key card").
// Not a modal. It closes from the Key button, its ×, or Esc inside it, not from a click on the map: it's kept open
// for reference. On a phone only one sheet shows: opening the Key hides the side panel, and selecting a session
// closes the Key and brings the panel back. Open or closed is kept per viewer (legend-open), and so is the height
// set with its grab handle (legend-h). It starts closed for a new viewer, and on a phone always.
const keyEl = document.getElementById("key"), keyBtn = document.getElementById("btn-key"), keyBody = document.getElementById("legend-body");
const keyHead = keyEl.querySelector(".key-head"), keyGrip = keyEl.querySelector(".grip"), mapctlEl = document.querySelector(".mapctl");
var keyOpen = false, keyAnim = null, keyHidPanel = false; // var: select() may ask before this line has run
// The most the card may take: the map area above the bars (12px short of its top), or half the screen on a phone.
const keyCap = () => narrow() ? Math.round(innerHeight * 0.5)
  : Math.max(120, Math.round(mapctlEl.getBoundingClientRect().top - stage.getBoundingClientRect().top - 8 - 12));
// The most the body may take inside that, once the title row and padding are counted.
const keyBodyCap = () => Math.max(48, keyCap() - (keyEl.getBoundingClientRect().height - keyBody.getBoundingClientRect().height));
function fitKey() { keyEl.style.maxHeight = keyCap() + "px"; keyValues(); }
function setKey(open, { save = true, focus = false } = {}) {
  if (open === keyOpen) return;
  keyOpen = open;
  keyBtn.setAttribute("aria-expanded", String(open));
  keyBtn.title = open ? "Hide the Key" : "Show the Key";
  if (save) try { localStorage.setItem("legend-open", open ? "1" : "0"); } catch (e) {}
  keyAnim?.cancel(); keyAnim = null;
  const off = { opacity: 0, transform: `translateY(${narrow() ? 24 : 8}px)` }, on = { opacity: 1, transform: "none" };
  if (open) {
    if (narrow() && !mainEl.classList.contains("collapsed")) { keyHidPanel = true; slidePanel(true, false); } // not kept: the Key's doing
    keyEl.hidden = false; fitKey();
    if (!reduced) { keyAnim = keyEl.animate([off, on], { duration: 220, easing: easeOut() }); keyAnim.onfinish = () => { keyAnim = null; }; }
  } else {
    const done = () => { keyAnim = null; keyEl.hidden = true; };
    if (reduced) done();
    else { keyAnim = keyEl.animate([on, off], { duration: 180, easing: easeOut() }); keyAnim.onfinish = done; }
    if (focus) keyBtn.focus();
    // The side panel comes back if the Key hid it.
    if (keyHidPanel && narrow() && mainEl.classList.contains("collapsed")) slidePanel(false, false);
    keyHidPanel = false;
  }
}
keyBtn.addEventListener("click", () => setKey(!keyOpen));
keyEl.querySelector(".key-close").addEventListener("click", () => setKey(false, { focus: true }));
keyEl.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); setKey(false, { focus: true }); } });
addEventListener("resize", () => { if (keyOpen) fitKey(); });
new ResizeObserver(() => { if (keyOpen) fitKey(); }).observe(stage);
// Bringing the side panel back on a phone closes the Key, and so does selecting something. Closing the Key brings
// back the panel if the Key hid it.
toggleBtn.addEventListener("click", () => { if (narrow() && keyOpen && !mainEl.classList.contains("collapsed")) { keyHidPanel = false; setKey(false, { save: false }); } });
function keyYields() { if (keyOpen && narrow()) setKey(false, { save: false }); }
// Its grab handle and title row set the body's max-height, past which it scrolls, as the docks' do: up gives it
// more, never past its contents or the map area. Double-click or Home fits it again. A phone sheet has none of
// this: its height is its contents, and only its × (or Esc) closes it.
function keyValues() {
  keyGrip.setAttribute("aria-valuemin", 48);
  keyGrip.setAttribute("aria-valuemax", Math.round(Math.max(48, Math.min(keyBody.scrollHeight, keyBodyCap()))));
  keyGrip.setAttribute("aria-valuenow", Math.round(keyBody.getBoundingClientRect().height));
}
function keySize(h, save = true) {
  if (h == null || h >= keyBody.scrollHeight - 1) { keyBody.style.maxHeight = ""; h = null; }
  else keyBody.style.maxHeight = h + "px";
  if (save) try { h == null ? localStorage.removeItem("legend-h") : localStorage.setItem("legend-h", Math.round(h)); } catch (e) {}
  keyValues();
}
try { const h = +localStorage.getItem("legend-h"); if (h) keyBody.style.maxHeight = h + "px"; } catch (e) {}
const keyClamp = h => Math.max(48, Math.min(h, keyBody.scrollHeight, keyBodyCap()));
function keyDrag(e, src, threshold) {
  if (!keyOpen || narrow() || e.button || e.target.closest(".key-close")) return;
  const y0 = e.clientY, h0 = keyBody.getBoundingClientRect().height;
  let live = !threshold, last = null, frame = 0;
  const begin = () => { live = true; src.setPointerCapture(e.pointerId); keyGrip.classList.add("active"); document.body.style.cursor = "row-resize"; };
  if (live) { e.preventDefault(); begin(); }
  const move = ev => {
    if (!live && Math.abs(ev.clientY - y0) < 4) return;
    if (!live) begin();
    last = keyClamp(h0 + y0 - ev.clientY);
    frame ||= requestAnimationFrame(() => { frame = 0; keySize(last, false); });
  };
  const up = () => {
    cancelAnimationFrame(frame); frame = 0;
    keyGrip.classList.remove("active"); document.body.style.cursor = "";
    ["pointermove", "pointerup", "pointercancel"].forEach((t, i) => src.removeEventListener(t, i ? up : move));
    if (last !== null) keySize(last);
  };
  src.addEventListener("pointermove", move); src.addEventListener("pointerup", up); src.addEventListener("pointercancel", up);
}
keyGrip.addEventListener("pointerdown", e => keyDrag(e, keyGrip, false));
keyHead.addEventListener("pointerdown", e => keyDrag(e, keyHead, true));
keyGrip.addEventListener("focus", keyValues);
keyGrip.addEventListener("dblclick", () => keySize(null));
keyGrip.addEventListener("keydown", e => {
  if (e.key === "Home") { e.preventDefault(); keySize(null); return; }
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
  e.preventDefault();
  const h = keyBody.getBoundingClientRect().height, step = e.shiftKey ? 60 : 20;
  keySize(keyClamp(h + (e.key === "ArrowUp" ? step : -step)));
});
// It starts closed until a viewer opens it; after that their choice is kept. A phone always starts closed.
try { if (!narrow() && localStorage.getItem("legend-open") === "1") setKey(true, { save: false }); } catch (e) {}
render();
overview();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { updateNodes(); renderLegend(); select(selected); waveInks(); });
new MutationObserver(() => { updateNodes(); renderLegend(); select(selected); waveInks(); showTune(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

// ---------- connection ----------
const connEl = document.getElementById("conn"), bannerEl = document.getElementById("banner");
// The dot and word say the state; the tooltip says what it means and when the map last changed.
const CONN_TIPS = {
  connecting: "Waiting for the first data from the map server.",
  live: "Connected. The server checks kaiusap every few seconds and sends any change here.",
  error: "Connected, but a kaiusap command failed; the banner says which. The map shows the last good data.",
  retrying: "The map server isn't answering (stopped?). Retrying.",
  paused: "This tab is in the background, so it disconnected and the server stopped checking. It reconnects when you come back.",
};
function setConn(state, text, kind = state) {
  connEl.className = `conn ${state}`; connEl.textContent = text;
  const when = lastUpdate ? ` Last change: ${new Date(lastUpdate).toLocaleTimeString()}.` : "";
  connEl.title = (CONN_TIPS[kind] || "") + when;
}
setConn("", "connecting…", "connecting");
function showBanner(text) { bannerEl.hidden = !text; bannerEl.textContent = text || ""; }

function enterDemo() {
  demo = true;
  document.querySelector(".example").hidden = false;
  document.querySelectorAll(".demo-only").forEach(el => { el.hidden = false; });
  connEl.hidden = true;
  const d = window.kaiusapDemo();
  subjects = d.subjects;
  lastUpdate = Date.now();
  layout = loadLayout(); restoreZoom();
  const spawnStart = Date.now();
  let spawnedWas = "";
  applyNodes(d.nodes, d.links);
  const spawnTick = () => {
    const rows = d.spawned(spawnStart, Date.now()), now = JSON.stringify(rows);
    if (now === spawnedWas) return;
    spawnedWas = now;
    const room = nodes.map(orbitRoom).join();
    attachMoons(nodes, rows);
    if (nodes.map(orbitRoom).join() !== room) render(0.1); else updateNodes();
    if (selected?.type === "node") select(selected);
  };
  spawnTick();
  // The example turns (demo.js): a session's activity is "working" for `on` seconds, then "idle" for `off`, repeating.
  const t0 = performance.now();
  const turnTick = () => {
    const s = (performance.now() - t0) / 1000;
    let moved = false;
    for (const t of d.turns || []) {
      const n = vNodes.find(v => v.id === t.id);
      if (!n) continue;
      const into = s - t.at, state = into >= 0 && into % (t.on + t.off) < t.on ? "working" : "idle";
      if (n.activity?.state !== state) { n.activity = { state }; moved = true; }
    }
    if (moved) updateNodes();
    spawnTick();
  };
  turnTick(); clearInterval(demoTurns); demoTurns = setInterval(turnTick, 250);
}
let demoTurns = 0;

let layoutLoaded = false;
// The summary's title names the machine the server runs on, which matters when the map is opened
// from another device.
function showHost(host) {
  const html = `This machine${host ? `: <span class="host">${esc(host)}</span>` : ""}`;
  document.querySelector("#dock summary").innerHTML = html;
  document.getElementById("mach-title").innerHTML = html;
}
// The menu's last line: the map's version and commit, and kaiusap's ("+" when the files differ from the commit).
function verText(name, version, commit, changed) {
  return `${name} <b>${esc(version || "?")}${commit ? ` · ${esc(commit)}${changed ? "+" : ""}` : ""}</b>`;
}
function showAbout(s) {
  const m = document.getElementById("ver-map"), b = s.build;
  m.innerHTML = verText("map", s.version, b?.commit, b?.modified);
  m.title = `kAIusap map ${s.version || "?"}, ${b ? `commit ${b.commit}${b.modified ? ", with changes not in it" : ""}` : "commit unknown"}`;
  const k = document.getElementById("ver-kaiusap"), v = s.kaiusap;
  k.hidden = !v;
  if (v) { k.innerHTML = verText("kaiusap", v.version, v.commit, v.dirty); k.title = `kAIusap ${v.version}${v.commit ? `, commit ${v.commit}${v.dirty ? ", with changes not in it" : ""}` : ""}`; }
}
// The map this page loaded with, from the first state; a later state naming another means the server was
// upgraded or restarted on different files, and this page still runs the old code.
let loadedBuild = null;
function checkUpdated(s) {
  const id = `${s.version}|${s.build?.commit}|${!!s.build?.modified}`;
  if (loadedBuild == null) { loadedBuild = id; return; }
  const el = document.getElementById("updated");
  el.hidden = id === loadedBuild;
  if (!el.hidden) el.querySelector("span").textContent = `The map was updated${s.version ? ` to ${s.version}` : ""}. Reload to use it.`;
}
document.getElementById("btn-reload").addEventListener("click", () => location.reload());
function onState(s) {
  showHost(s.host);
  showAbout(s);
  checkUpdated(s);
  noFocus = s.focus_unavailable || null;
  noApp = "app_unavailable" in s ? s.app_unavailable || null : noFocus;
  appByLink = s.app_by_link === true;
  if (s.demo) { if (es) es.close(); es = null; return enterDemo(); }
  if (!layoutLoaded) { layoutLoaded = true; layout = loadLayout(); restoreZoom(); }
  lastUpdate = s.updated;
  lastError = s.error;
  const warn = [s.error && `kaiusap: ${s.error}. Showing the last good map.`, ...(s.warnings || [])].filter(Boolean).join(" · ");
  showBanner(warn);
  setConn(s.error ? "error" : "live", s.error ? "kaiusap error" : "live");
  liveMessages = s.messages || [];
  const { ns, ls } = buildLive(s.nodes || [], liveMessages, s.spawned || []);
  applyNodes(ns, ls);
  // A message new since the last update travels along its line.
  const ids = new Set(liveMessages.map(m => m.id));
  if (seenIds) for (const m of liveMessages) {
    if (seenIds.has(m.id)) continue;
    const from = byId.get(m.fromNode), to = byId.get(m.toNode);
    if (from && to && vNodes.includes(from) && vNodes.includes(to)) packets.push({ from, to, t0: performance.now() });
  }
  seenIds = ids;
}
// Once a minute, so lines fade, agents' times stay true and sessions leave the Last active range as they age.
setInterval(() => { if (demo || (!links.length && range === "all" && !nodes.some(n => n.moons?.length))) return; refreshAges(); render(0); select(selected); }, 60000);

// Connect only while the tab is visible; the server polls only while a page is connected.
let es = null;
function connect() {
  if (es || demo) return;
  es = new EventSource(`api/events?layout=${kind}&tab=${tabId}&units=px`);
  es.addEventListener("layout", e => { try { onLayout(JSON.parse(e.data)); } catch (err) { console.error(err); } });
  es.onmessage = e => { try { onState(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  es.onerror = () => { if (!demo) setConn("", "disconnected, retrying…", "retrying"); };
}
function disconnect() { if (es) { es.close(); es = null; setConn("", "paused while hidden", "paused"); } }
document.addEventListener("visibilitychange", () => document.hidden ? disconnect() : connect());
connect();
})();
