// Places the big-picture map: each group is a bubble with its people packed
// inside, close together without touching, and with room for every name.
// Worked out rather than simulated, so the map opens at once and looks the
// same every time. Pure and client-safe.
import type { Connector } from "@/lib/connectors";
import type { Group } from "@/lib/groups";

export type Spot = { x: number; y: number };
export type Bubble = Spot & {
  id: string;
  r: number;
  /** The name over two lines, with the place and size on the second. */
  label: [string, string];
  /** Half the width the bubble or its name takes up, whichever is wider. */
  half: number;
};
/** How many connectors link two groups. */
export type Bridge = { a: string; b: string; count: number };
/** The map's size in pixels. */
export type View = { width: number; height: number };

export const DESKTOP_VIEW: View = { width: 1300, height: 780 };
export const PHONE_VIEW: View = { width: 358, height: 550 };

/** Bubble for people who aren't in a group. */
export const LOOSE = "__loose";
/** Space in pixels kept clear around the bubbles, for names at the top and the key at the bottom. */
export const MARGIN = { top: 48, right: 20, bottom: 60, left: 20 };
export const MAX_FIT = 2.4;
/** Pixel size of a bubble's name. */
export const LABEL_FONT = 12.5;
const LABEL_LINE = LABEL_FONT * 1.25;
/** A letter's average width as a share of the font size, on the generous side. */
const LETTER = 0.54;

/** Turning by this much for each person packs a circle evenly, like the seeds of a sunflower. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const SPREAD = 7.8;
const PADDING = 13;
const GAP = 14;

const shorten = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

function labelOf(name: string, count: number): [string, string] {
  const at = name.lastIndexOf(" in ");
  return at > 0 ? [shorten(name.slice(0, at), 26), `${shorten(name.slice(at + 1), 22)} · ${count}`] : [shorten(name, 26), `${count} ${count === 1 ? "person" : "people"}`];
}

type Placed = Spot & { r: number; half: number };
/**
 * Does a bubble with its name above get in another one's way? Bubbles never
 * touch and names never overlap; a name may cover the very edge of a bubble,
 * which keeps the map from shrinking to nothing on a phone.
 */
function touches(a: Placed, b: Placed, labelHeight: number) {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  if (dx > a.half + b.half + GAP || dy > a.r + b.r + labelHeight + GAP) return false;
  if (Math.hypot(dx, dy) < a.r + b.r + GAP) return true;
  if (dx < a.half + b.half && Math.abs(a.y - a.r - b.y + b.r) < labelHeight) return true;
  return covers(a, b, labelHeight) || covers(b, a, labelHeight);
}
/** Whether the name above `a` covers more than the edge of `b`. */
function covers(a: Placed, b: Placed, labelHeight: number) {
  const x = Math.min(a.x + a.half, Math.max(a.x - a.half, b.x));
  const y = Math.min(a.y - a.r, Math.max(a.y - a.r - labelHeight, b.y));
  return Math.hypot(b.x - x, b.y - y) < b.r * 0.78;
}

/** The zoom that fits these bubbles in the view. */
function fitOf(placed: Placed[], view: View) {
  const span = (low: number[], high: number[]) => Math.max(1, Math.max(...high) - Math.min(...low));
  const w = span(placed.map((p) => p.x - p.half), placed.map((p) => p.x + p.half));
  const h = span(placed.map((p) => p.y - p.r), placed.map((p) => p.y + p.r));
  return Math.min(MAX_FIT, (view.width - MARGIN.left - MARGIN.right) / w, (view.height - MARGIN.top - MARGIN.bottom) / h);
}

/**
 * Groups whose people link the most others go in the middle, so the lines
 * between groups stay short and rarely run behind another bubble.
 */
export function layoutGroups(groups: Pick<Group, "id" | "name" | "people">[], loose: string[], view: View, bridges: Bridge[] = []): Bubble[] {
  const linked = new Map<string, number>();
  for (const { a, b, count } of bridges) for (const id of [a, b]) linked.set(id, (linked.get(id) ?? 0) + count);
  const items = [
    ...groups.map((g, order) => ({ id: g.id, people: g.people, label: labelOf(g.name, g.people.length), order, central: (linked.get(g.id) ?? 0) >= g.people.length })),
    ...(loose.length ? [{ id: LOOSE, people: loose, label: ["Not in a group yet", `${loose.length} ${loose.length === 1 ? "person" : "people"}`] as [string, string], order: groups.length, central: false }] : []),
  ]
    .map((g) => ({ ...g, r: SPREAD * Math.sqrt(g.people.length) + PADDING }))
    .sort((a, b) => Number(a.id === LOOSE) - Number(b.id === LOOSE) || Number(b.central) - Number(a.central) || b.r - a.r || a.order - b.order);
  if (items.length === 0) return [];

  const room = { width: view.width - MARGIN.left - MARGIN.right, height: view.height - MARGIN.top - MARGIN.bottom };
  const labelWidth = (g: { label: string[] }) => Math.max(...g.label.map((l) => l.length)) * LABEL_FONT * LETTER;
  const pack = (scale: number, aspect: number) => {
    const placed: Placed[] = [];
    for (const g of items) {
      const half = Math.max(g.r, labelWidth(g) / 2 / scale);
      let best: Placed = { x: 0, y: 0, r: g.r, half };
      let bestCost = placed.length ? Infinity : 0;
      // Try all around every bubble so far, as close as it fits, and take the spot nearest the middle.
      for (const p of placed) {
        for (let step = 0; step < 40; step++) {
          const [cos, sin] = [Math.cos((step / 40) * 2 * Math.PI), Math.sin((step / 40) * 2 * Math.PI)];
          for (let extra = 0; extra <= 200; extra += 10) {
            const d = p.r + g.r + GAP + extra + 0.01;
            const at: Placed = { x: p.x + d * cos, y: p.y + d * sin, r: g.r, half };
            const cost = (at.x / aspect) ** 2 + at.y ** 2;
            if (cost >= bestCost || placed.some((q) => touches(at, q, (LABEL_LINE * 2 + 6) / scale))) continue;
            [best, bestCost] = [at, cost];
            break;
          }
        }
      }
      placed.push(best);
    }
    return placed;
  };

  // Names keep their size on screen, so how much room they need depends on the zoom that fits everything.
  // Start from a little more than could fit, and get smaller until it does. A few
  // shapes are tried at each size, since how neatly bubbles nest is partly luck.
  const names = items.reduce((sum, g) => sum + labelWidth(g) * LABEL_LINE * 2, 0);
  const circles = items.reduce((sum, g) => sum + Math.PI * g.r ** 2, 0);
  let scale = Math.min(1, 1.1 * Math.sqrt(Math.max(0.05 * room.width * room.height, 0.7 * room.width * room.height - names) / circles));
  let placed: Placed[] = [];
  for (let round = 0; round < 14; round++) {
    const shapes = [1, 0.75, 1.35].map((stretch) => pack(scale, (room.width / room.height) * stretch));
    const fits = shapes.map((shape) => fitOf(shape, view));
    placed = shapes[fits.indexOf(Math.max(...fits))];
    if (Math.max(...fits) >= scale * 0.98) break;
    scale *= 0.92;
  }

  return items.map((g, n) => ({ id: g.id, label: g.label, ...placed[n] }));
}

/** Where each person sits in their group's bubble. */
export function spotsIn(bubbles: Bubble[], groups: Pick<Group, "id" | "people">[], loose: string[]): Map<string, Spot> {
  const members = new Map([...groups.map((g) => [g.id, g.people] as const), [LOOSE, loose]]);
  const spots = new Map<string, Spot>();
  for (const b of bubbles) {
    members.get(b.id)?.forEach((id, i) => {
      const distance = SPREAD * Math.sqrt(i + 0.5);
      spots.set(id, { x: b.x + distance * Math.cos(i * GOLDEN_ANGLE), y: b.y + distance * Math.sin(i * GOLDEN_ANGLE) });
    });
  }
  return spots;
}

export type Layouts = { wide: Bubble[]; tall: Bubble[] };

/** Bubbles for a desktop and for a phone. The map scales them to its real size. */
export function layoutsFor(groups: Group[], loose: string[], connectors: Connector[]): Layouts {
  const bridges = bridgesOf(connectors);
  return { wide: layoutGroups(groups, loose, DESKTOP_VIEW, bridges), tall: layoutGroups(groups, loose, PHONE_VIEW, bridges) };
}

/** Pairs of groups that the same people link, and how many do. */
export function bridgesOf(connectors: Connector[]): Bridge[] {
  const pairs = new Map<string, Bridge>();
  for (const c of connectors) {
    const [home, ...reached] = c.groups;
    for (const g of reached) {
      const [a, b] = [home.id, g.id].sort();
      const pair = pairs.get(`${a}|${b}`);
      if (pair) pair.count++;
      else pairs.set(`${a}|${b}`, { a, b, count: 1 });
    }
  }
  return [...pairs.values()].sort((x, y) => x.count - y.count);
}
