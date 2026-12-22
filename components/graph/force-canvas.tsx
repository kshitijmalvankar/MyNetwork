"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type ForceGraphType from "force-graph";
import { LABEL_FONT, LOOSE, MARGIN, MAX_FIT, type Bridge, type Bubble } from "@/lib/group-layout";
import type { GraphLink, GraphNode, NodeKind } from "@/lib/graph-model";

/**
 * Node colors by kind. The first three stay distinguishable, including to
 * color-blind readers, when any two sit side by side (checked with the palette
 * validator against the card in both themes). Places and topics are quiet
 * grays: they bring people together but aren't the point of the map. Shape is
 * a second cue, so color never carries meaning alone.
 */
export const KIND_COLORS: Record<"light" | "dark", Record<NodeKind, string>> = {
  light: { person: "#e0563a", company: "#5b6fd6", event: "#00a080", place: "#a39a92", topic: "#7d756e" },
  dark: { person: "#ec7350", company: "#7f8cf0", event: "#12a886", place: "#8a8178", topic: "#aaa198" },
};

type Theme = { mode: "light" | "dark"; surface: string; text: string; muted: string; line: string; brand: string };

function readTheme(): Theme {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const dark = document.documentElement.classList.contains("dark");
  return {
    mode: dark ? "dark" : "light",
    surface: v("--card", dark ? "#1f1b18" : "#ffffff"),
    text: v("--foreground", dark ? "#fafafa" : "#0a0a0a"),
    muted: v("--muted-foreground", "#737373"),
    line: v("--border", dark ? "#333333" : "#e5e5e5"),
    brand: KIND_COLORS[dark ? "dark" : "light"].person,
  };
}

type SimNode = GraphNode;
type SimLink = Omit<GraphLink, "source" | "target"> & { source: string | SimNode; target: string | SimNode };

export type ForceCanvasHandle = { fit: (ids?: Set<string> | null) => void; zoomBy: (factor: number) => void };

type Props = {
  nodes: GraphNode[];
  links: GraphLink[];
  /** The groups, for the big picture. Null draws the detailed map of companies, events and people. */
  bubbles: Bubble[] | null;
  /** Lines between groups that the same people link. */
  bridges: Bridge[];
  /** Groups the selected person links, drawn as lines from them. */
  reach: string[];
  /** People to draw stronger, because they link groups. */
  connectors: Set<string>;
  selectedId: string | null;
  /** Nodes to keep bright; everything else fades. Null means everything is bright. */
  emphasis: Set<string> | null;
  showSimilar: boolean;
  /** Pixels on the right covered by the details panel. */
  inset: number;
  onSelect: (id: string | null) => void;
  onOpenGroup: (id: string) => void;
};

const endId = (end: string | SimNode) => (typeof end === "string" ? end : end.id);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const FONT = "ui-sans-serif, system-ui, sans-serif";

function drawShape(ctx: CanvasRenderingContext2D, n: SimNode, r: number) {
  const x = n.x ?? 0;
  const y = n.y ?? 0;
  ctx.beginPath();
  if (n.kind === "person") ctx.arc(x, y, r, 0, 2 * Math.PI);
  else if (n.kind === "company") ctx.roundRect(x - r, y - r, r * 2, r * 2, r * 0.35);
  else if (n.kind === "topic") {
    // A hexagon, so topics read differently from every other kind by shape alone.
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      ctx[i === 0 ? "moveTo" : "lineTo"](x + r * 1.1 * Math.cos(a), y + r * 1.1 * Math.sin(a));
    }
    ctx.closePath();
  } else if (n.kind === "place") {
    ctx.moveTo(x, y - r * 1.15);
    ctx.lineTo(x + r * 1.05, y + r * 0.8);
    ctx.lineTo(x - r * 1.05, y + r * 0.8);
    ctx.closePath();
  } else {
    ctx.moveTo(x, y - r * 1.2);
    ctx.lineTo(x + r * 1.2, y);
    ctx.lineTo(x, y + r * 1.2);
    ctx.lineTo(x - r * 1.2, y);
    ctx.closePath();
  }
}

const shorten = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/**
 * The map itself, on a canvas. Either the big picture, with each group as a
 * bubble of people, or the detailed map of one group. Labels are drawn on the
 * canvas too, most important first, skipping any that would overlap.
 */
export const ForceCanvas = forwardRef<ForceCanvasHandle, Props>(function ForceCanvas(props, ref) {
  const { nodes, links, bubbles, bridges, reach, connectors, selectedId, emphasis, showSimilar, inset, onSelect, onOpenGroup } = props;
  const container = useRef<HTMLDivElement>(null);
  const graph = useRef<ForceGraphType<SimNode, SimLink> | null>(null);
  const theme = useRef<Theme | null>(null);
  const state = useRef({ bubbles, bridges, reach, connectors, selectedId, emphasis, showSimilar, inset, hovered: null as string | null, hoveredBubble: null as string | null, near: new Set<string>() });
  const handlers = useRef({ onSelect, onOpenGroup });
  /** The zoom that shows everything; past it, a finger moves the map instead of the page. */
  const camera = useRef({ fitted: 1, moved: false, pending: false });
  const load = useRef<(nodes: GraphNode[], links: GraphLink[]) => void>(() => {});
  /** What to draw once the map code has loaded; the layout can change while it does. */
  const latest = useRef({ nodes, links });
  const frame = useRef<(ids?: Set<string> | null, ms?: number) => void>(() => {});
  // Drawing reads from refs, so tell the graph to repaint after they change.
  const redraw = () => graph.current?.linkWidth(graph.current.linkWidth());

  useEffect(() => {
    handlers.current = { onSelect, onOpenGroup };
  }, [onSelect, onOpenGroup]);

  // Create the graph once.
  useEffect(() => {
    let disposed = false;
    const cleanup: (() => void)[] = [];
    void import("force-graph").then(({ default: ForceGraph }) => {
      if (disposed || !container.current) return;
      theme.current = readTheme();
      const el = container.current;
      const s = () => state.current;
      const zoomedIn = () => g.zoom() > camera.current.fitted * 1.12;

      const radius = (n: SimNode) => {
        if (s().bubbles) return s().connectors.has(n.id) ? 5.4 : 3.6;
        // Never too small to see or tap, however far out the map is.
        const px = 1 / g.zoom();
        if (n.kind === "person") return Math.max(4.5, 3.4 * px);
        if (n.kind === "place" || n.kind === "topic") return Math.max(4 + Math.min(5, Math.sqrt(n.size)), 4 * px);
        return Math.max(5 + Math.min(11, Math.sqrt(n.size) * 1.7), (4.5 + Math.min(4, Math.sqrt(n.size))) * px);
      };
      const isNear = (n: SimNode) => s().selectedId !== null && s().near.has(n.id);
      const isFocused = (n: SimNode) => n.id === s().selectedId || n.id === s().hovered;
      const isFaded = (n: SimNode) => {
        const { emphasis: bright, selectedId: selected } = s();
        if (isFocused(n) || isNear(n)) return false;
        return bright ? !bright.has(n.id) : selected !== null && (s().bubbles !== null || s().near.size > 0);
      };
      const bubbleAt = (event: MouseEvent) => {
        const list = s().bubbles;
        if (!list) return null;
        const box = el.getBoundingClientRect();
        const at = g.screen2GraphCoords(event.clientX - box.left, event.clientY - box.top);
        return list.find((b) => b.id !== LOOSE && Math.hypot(b.x - at.x, b.y - at.y) <= b.r) ?? null;
      };

      const g: ForceGraphType<SimNode, SimLink> = new ForceGraph<SimNode, SimLink>(el)
        .width(el.clientWidth)
        .height(el.clientHeight)
        .backgroundColor("rgba(0,0,0,0)")
        .nodeId("id")
        .nodeLabel(() => "")
        .d3VelocityDecay(0.3)
        .minZoom(0.2)
        .maxZoom(8)
        // Scrolling moves the page; pinching (which arrives as ctrl + wheel) or the buttons zoom.
        .enableZoomInteraction((e) => e.ctrlKey || e.metaKey)
        .enablePanInteraction((e) => {
          const touches = (e as unknown as TouchEvent).touches;
          return !touches || touches.length > 1 || zoomedIn();
        })
        .nodePointerAreaPaint((n, color, ctx) => {
          ctx.fillStyle = color;
          drawShape(ctx, n, radius(n) + (s().bubbles ? 2 : 3));
          ctx.fill();
        })
        .onRenderFramePre((ctx, scale) => {
          const t = theme.current!;
          const { bubbles: list, bridges: pairs, hoveredBubble, selectedId: selected, reach: linked, emphasis: bright } = s();
          if (!list) return;
          const at = new Map(list.map((b) => [b.id, b]));
          ctx.save();
          ctx.lineCap = "round";
          ctx.strokeStyle = t.brand;
          if (!selected && !bright) {
            const most = Math.max(1, ...pairs.map((p) => p.count));
            for (const { a, b, count } of pairs) {
              const [from, to] = [at.get(a), at.get(b)];
              if (!from || !to) continue;
              const active = hoveredBubble === a || hoveredBubble === b;
              ctx.globalAlpha = hoveredBubble && !active ? 0.05 : 0.14 + 0.26 * (count / most) + (active ? 0.15 : 0);
              ctx.lineWidth = 1 + Math.min(5, count - 1) * (count / most);
              ctx.beginPath();
              ctx.moveTo(from.x, from.y);
              ctx.lineTo(to.x, to.y);
              ctx.stroke();
            }
          }
          for (const b of list) {
            const strong = b.id === hoveredBubble || linked.includes(b.id);
            ctx.beginPath();
            ctx.arc(b.x, b.y, b.r, 0, 2 * Math.PI);
            // Solid first, so the lines stop at the edge.
            ctx.globalAlpha = 1;
            ctx.fillStyle = t.surface;
            ctx.fill();
            ctx.globalAlpha = (strong ? 0.2 : selected ? 0.05 : 0.09) * (t.mode === "dark" ? 1.3 : 1);
            ctx.fillStyle = b.id === LOOSE ? t.muted : t.brand;
            ctx.fill();
          }
          const person = selected ? g.graphData().nodes.find((n) => n.id === selected) : undefined;
          if (person?.x !== undefined && person.y !== undefined) {
            ctx.globalAlpha = 0.75;
            ctx.lineWidth = 2 / scale;
            for (const id of linked) {
              const b = at.get(id);
              if (!b) continue;
              const [dx, dy] = [b.x - person.x, b.y - person.y];
              const distance = Math.hypot(dx, dy);
              if (distance <= b.r) continue;
              ctx.beginPath();
              ctx.moveTo(person.x, person.y);
              ctx.lineTo(b.x - (dx / distance) * b.r, b.y - (dy / distance) * b.r);
              ctx.stroke();
            }
          }
          ctx.restore();
        })
        .nodeCanvasObject((n, ctx, scale) => {
          const t = theme.current!;
          const r = radius(n);
          const focused = isFocused(n);
          // In the big picture most people are a tint, so the ones who link groups stand out.
          const quiet = s().bubbles && !focused && !isNear(n) && !s().emphasis && !s().connectors.has(n.id);
          ctx.globalAlpha = isFaded(n) ? (s().bubbles ? 0.18 : 0.12) : quiet ? 0.42 : 1;
          drawShape(ctx, n, focused ? r * 1.35 : r);
          ctx.fillStyle = KIND_COLORS[t.mode][n.kind];
          ctx.fill();
          if (!quiet || focused) {
            ctx.lineWidth = (focused ? 2.5 : 1.5) / scale;
            ctx.strokeStyle = focused ? t.text : t.surface;
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        })
        .onRenderFramePost((ctx, scale) => {
          const t = theme.current!;
          const { bubbles: list, selectedId: selected, emphasis: bright, connectors: strong } = s();
          type Label = { x: number; y: number; lines: { text: string; bold: boolean; muted: boolean }[]; size: number; rank: number; above: boolean };
          const labels: Label[] = [];
          for (const b of list ?? []) {
            const [name, detail] = b.label;
            const lines = [
              { text: name, bold: true, muted: false },
              { text: detail, bold: false, muted: true },
            ];
            labels.push({ x: b.x, y: b.y - b.r - 5 / scale, lines, size: LABEL_FONT, rank: selected || bright ? 2 : -3, above: true });
          }
          for (const n of g.graphData().nodes) {
            if (isFaded(n)) continue;
            const focused = isFocused(n);
            const hub = n.kind !== "person";
            const shown = focused || isNear(n) || (hub ? scale > 0.8 || n.size >= 2 : bright?.has(n.id) ? bright.size <= 40 || scale > 0.9 : list ? scale > (strong.has(n.id) ? 2 : 4) : scale > 1.6);
            if (!shown) continue;
            const r = radius(n) * (focused ? 1.35 : 1);
            const rank = n.id === selected ? -2 : focused ? -1 : isNear(n) ? 1 : hub ? 3 - Math.min(0.9, n.size / 100) : bright ? 3.5 : 4;
            labels.push({ x: n.x ?? 0, y: (n.y ?? 0) + r + 3 / scale, lines: [{ text: shorten(n.label, 28), bold: hub || focused, muted: !hub && !focused }], size: hub ? 12 : 11, rank, above: false });
          }
          labels.sort((a, b) => a.rank - b.rank);
          const taken: [number, number, number, number][] = [];
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.lineJoin = "round";
          for (const l of labels) {
            const height = l.size * 1.25;
            const font = (bold: boolean) => `${bold ? 600 : 500} ${l.size / scale}px ${FONT}`;
            const width = Math.max(
              ...l.lines.map((line) => {
                ctx.font = font(line.bold);
                return ctx.measureText(line.text).width * scale;
              }),
            );
            const x0 = l.x * scale - width / 2;
            const y0 = l.y * scale - (l.above ? height * l.lines.length : 0);
            const box: [number, number, number, number] = [x0 - 2, y0, x0 + width + 2, y0 + height * l.lines.length];
            // Whatever is picked or pointed at is always named.
            if (l.rank >= 0 && taken.some(([a, b, c, d]) => box[0] < c && box[2] > a && box[1] < d && box[3] > b)) continue;
            taken.push(box);
            l.lines.forEach((line, i) => {
              const y = (y0 + i * height) / scale;
              ctx.font = font(line.bold);
              ctx.lineWidth = 3.5 / scale;
              ctx.strokeStyle = t.surface;
              ctx.strokeText(line.text, l.x, y);
              ctx.fillStyle = line.muted ? t.muted : t.text;
              ctx.fillText(line.text, l.x, y);
            });
          }
        })
        .linkColor((l) => {
          const t = theme.current!;
          if (l.kind === "knows" || l.kind === "introduced") return t.brand;
          if (s().selectedId && [endId(l.source), endId(l.target)].includes(s().selectedId!)) return l.kind === "similar" ? t.muted : t.text;
          return l.kind === "similar" ? t.muted : t.line;
        })
        .linkWidth((l) => {
          if (s().selectedId && [endId(l.source), endId(l.target)].includes(s().selectedId!)) return l.kind === "similar" ? 1.2 : 1.6;
          return l.kind === "similar" || l.kind === "lives" || l.kind === "about" ? 0.8 : l.kind === "knows" || l.kind === "introduced" ? 1.4 : 1;
        })
        .linkLineDash((l) => (l.kind === "similar" ? [3, 3] : l.kind === "worked" ? [1, 2.5] : null))
        .linkVisibility((l) => {
          const ends = [endId(l.source), endId(l.target)];
          // Similar links show when switched on, and always for the selected person.
          if (l.kind === "similar" && !s().showSimilar && !(s().selectedId && ends.includes(s().selectedId!))) return false;
          if (!s().emphasis) return true;
          return ends.every((id) => s().emphasis!.has(id) || id === s().selectedId || s().near.has(id));
        })
        .showPointerCursor((o) => Boolean(o) || s().hoveredBubble !== null)
        .onNodeHover((n) => {
          state.current.hovered = n?.id ?? null;
          redraw();
        })
        .onNodeClick((n, event) => {
          // People are too small to tap in the big picture, so a finger opens their group.
          const small = s().bubbles && (event as PointerEvent).pointerType === "touch" && radius(n) * g.zoom() < 9;
          const group = small ? bubbleAt(event) : null;
          if (group) handlers.current.onOpenGroup(group.id);
          else handlers.current.onSelect(n.id);
        })
        .onBackgroundClick((event) => {
          const group = bubbleAt(event);
          if (group) handlers.current.onOpenGroup(group.id);
          else handlers.current.onSelect(null);
        })
        .onZoom(() => {
          el.style.touchAction = zoomedIn() ? "none" : "pan-y";
        })
        .onEngineTick(() => {
          if (!camera.current.pending) return;
          camera.current.pending = false;
          frame.current(null, 0);
        })
        .onEngineStop(() => {
          if (!camera.current.moved && !s().bubbles && !s().selectedId) frame.current(null);
        });

      // Hubs push harder; the lighter links pull gently so they don't distort clusters.
      g.d3Force("charge")?.strength?.((n: SimNode) => (n.kind === "company" || n.kind === "event" ? -160 : -40));
      // Places and past jobs pull gently too: they shouldn't drag people out of their current company's cluster.
      const DISTANCE: Partial<Record<SimLink["kind"], number>> = { similar: 70, met: 45, worked: 45, lives: 60, about: 55, knows: 50, introduced: 50 };
      const STRENGTH: Partial<Record<SimLink["kind"], number>> = { similar: 0.04, lives: 0.05, about: 0.08, worked: 0.25, knows: 0.2, introduced: 0.2 };
      // Gathers everything towards the middle, more strongly across than down on a tall map, so it fills the space.
      g.d3Force("gather", (alpha: number) => {
        if (s().bubbles) return;
        const tall = Math.min(2, Math.max(0.5, el.clientHeight / Math.max(1, el.clientWidth - s().inset)));
        for (const n of g.graphData().nodes as (SimNode & { vx?: number; vy?: number })[]) {
          n.vx = (n.vx ?? 0) - (n.x ?? 0) * 0.07 * tall * alpha;
          n.vy = (n.vy ?? 0) - ((n.y ?? 0) * 0.07 * alpha) / tall;
        }
      });
      const link = g.d3Force("link");
      link?.distance?.((l: SimLink) => DISTANCE[l.kind] ?? 30);
      link?.strength?.((l: SimLink) => STRENGTH[l.kind] ?? 0.6);

      /** Moves the camera to show these nodes, or everything, clear of the panel and the controls. */
      frame.current = (ids, ms = 500) => {
        const { bubbles: list, inset: covered } = s();
        // Someone who links groups is shown with all of those groups.
        const linked = ids?.size && s().selectedId && ids.has(s().selectedId!) ? (list ?? []).filter((b) => s().reach.includes(b.id)) : [];
        const boxes: [x: number, y: number, r: number, half?: number][] =
          ids?.size || !list
            ? [...linked.map((b): [number, number, number] => [b.x, b.y, b.r]), ...g.graphData().nodes.flatMap((n): [number, number, number][] => (n.x !== undefined && n.y !== undefined && (!ids?.size || ids.has(n.id)) ? [[n.x, n.y, 10]] : []))]
            : list.map((b): [number, number, number, number] => [b.x, b.y, b.r, b.half]);
        if (!boxes.length) return;
        // The detailed map keeps clear of the zoom buttons too.
        const pad = { ...MARGIN, right: (list ? MARGIN.right : 52) + covered };
        const [x0, x1] = [Math.min(...boxes.map(([x, , r, half = r]) => x - half)), Math.max(...boxes.map(([x, , r, half = r]) => x + half))];
        const [y0, y1] = [Math.min(...boxes.map(([, y, r]) => y - r)), Math.max(...boxes.map(([, y, r]) => y + r))];
        const room = { w: Math.max(80, el.clientWidth - pad.left - pad.right), h: Math.max(80, el.clientHeight - pad.top - pad.bottom) };
        const k = Math.max(0.2, Math.min(room.w / (x1 - x0), room.h / (y1 - y0), MAX_FIT));
        const duration = reducedMotion() ? 0 : ms;
        camera.current.fitted = ids?.size ? 0 : k;
        camera.current.moved = false;
        g.zoom(k, duration);
        g.centerAt((x0 + x1) / 2 + (pad.right - pad.left) / 2 / k, (y0 + y1) / 2 + (pad.bottom - pad.top) / 2 / k, duration);
      };

      load.current = (nextNodes, nextLinks) => {
        const old = new Map(g.graphData().nodes.map((n) => [n.id, n]));
        const pinned = s().bubbles !== null;
        // Nodes that stay keep their place, so opening a group grows out of its bubble.
        const placed = nextNodes.map((n) => ({ ...n, x: n.fx ?? old.get(n.id)?.x, y: n.fy ?? old.get(n.id)?.y }));
        const calm = reducedMotion();
        g.enableNodeDrag(!pinned && window.matchMedia("(pointer: fine)").matches)
          .warmupTicks(pinned ? 0 : calm ? 250 : 60)
          .cooldownTicks(pinned || calm ? 0 : 160);
        g.graphData({ nodes: placed, links: nextLinks.map((l) => ({ ...l })) });
        camera.current.moved = false;
        camera.current.pending = !pinned;
      };

      graph.current = g;
      load.current(latest.current.nodes, latest.current.links);
      // First view: whatever is highlighted (people from an Ask answer), or everything.
      if (s().bubbles) frame.current(s().selectedId ? new Set([s().selectedId!, ...s().near]) : s().emphasis, 0);

      const resize = new ResizeObserver(() => {
        g.width(el.clientWidth).height(el.clientHeight);
        if (!camera.current.moved && !s().selectedId) frame.current(s().emphasis && s().bubbles ? s().emphasis : null, 0);
      });
      resize.observe(el);
      const themeWatch = new MutationObserver(() => {
        theme.current = readTheme();
        redraw();
      });
      themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
      const onMove = (event: PointerEvent) => {
        const id = event.pointerType === "touch" ? null : (bubbleAt(event)?.id ?? null);
        if (id === state.current.hoveredBubble) return;
        state.current.hoveredBubble = id;
        redraw();
      };
      const onLeave = () => {
        state.current.hoveredBubble = null;
        redraw();
      };
      const onMoved = () => {
        camera.current.moved = true;
      };
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerleave", onLeave);
      el.addEventListener("pointerdown", onMoved);
      cleanup.push(() => {
        resize.disconnect();
        themeWatch.disconnect();
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerleave", onLeave);
        el.removeEventListener("pointerdown", onMoved);
      });
    });
    return () => {
      disposed = true;
      cleanup.forEach((f) => f());
      graph.current?._destructor();
      graph.current = null;
    };
    // The effects below keep the graph in sync after creation.
  }, []);

  // How things are drawn. Runs before the data effect, which reads the same state.
  useEffect(() => {
    const near = new Set<string>();
    if (selectedId)
      for (const l of links) {
        if (l.source === selectedId) near.add(l.target);
        if (l.target === selectedId) near.add(l.source);
      }
    state.current = { ...state.current, bubbles, bridges, reach, connectors, selectedId, emphasis, showSimilar, inset, near };
    redraw();
  }, [bubbles, bridges, reach, connectors, selectedId, emphasis, showSimilar, inset, links]);

  // New nodes and links.
  const pinned = bubbles !== null;
  const shown = useRef({ nodes, pinned });
  useEffect(() => {
    latest.current = { nodes, links };
    if (!graph.current) return;
    const changed = shown.current.nodes !== nodes;
    shown.current = { nodes, pinned };
    load.current(nodes, links);
    if (changed && pinned && !state.current.selectedId) frame.current(null);
    if (!changed) camera.current.pending = false;
  }, [nodes, links, pinned]);

  // Picking someone brings them and the people they're linked to into view; letting go shows everything again.
  const picked = useRef(selectedId);
  useEffect(() => {
    const g = graph.current;
    const before = picked.current;
    picked.current = selectedId;
    if (!g || before === selectedId) return;
    if (!selectedId) {
      if (pinned) frame.current(null);
      return;
    }
    const n = g.graphData().nodes.find((x) => x.id === selectedId);
    if (n?.x === undefined || n.y === undefined) return;
    if (pinned) {
      frame.current(new Set([selectedId, ...state.current.near]));
      return;
    }
    const at = g.graph2ScreenCoords(n.x, n.y);
    const el = container.current!;
    const visible = at.x > 40 && at.y > 40 && at.x < el.clientWidth - inset - 40 && at.y < el.clientHeight - 60;
    if (!visible) g.centerAt(n.x + inset / 2 / g.zoom(), n.y, reducedMotion() ? 0 : 500);
  }, [selectedId, pinned, inset]);

  useImperativeHandle(ref, () => ({
    fit: (ids) => frame.current(ids),
    zoomBy: (factor) => {
      camera.current.moved = true;
      graph.current?.zoom(graph.current.zoom() * factor, reducedMotion() ? 0 : 250);
    },
  }));

  return <div ref={container} className="size-full touch-pan-y" role="img" aria-label="Map of your network. Use the list view for a text version." />;
});
