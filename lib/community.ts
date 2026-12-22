// Finds communities: sets of nodes linked to each other more than chance
// would explain (the Louvain method). Always gives the same answer for the
// same input. Pure and client-safe.

export type WeightedEdge = [a: string, b: string, weight: number];

/**
 * Which community each node belongs to, as a number. A higher `resolution`
 * gives more, smaller communities.
 */
export function communities(nodes: string[], edges: WeightedEdge[], resolution = 1): Map<string, number> {
  const index = new Map(nodes.map((n, i) => [n, i]));
  let links: Map<number, number>[] = nodes.map(() => new Map());
  const add = (list: Map<number, number>[], a: number, b: number, w: number) => list[a].set(b, (list[a].get(b) ?? 0) + w);
  for (const [a, b, w] of edges) {
    const [i, j] = [index.get(a), index.get(b)];
    if (i === undefined || j === undefined || i === j || w <= 0) continue;
    add(links, i, j, w);
    add(links, j, i, w);
  }

  let membership = nodes.map((_, i) => i);
  for (;;) {
    const { community, moved } = moveNodes(links, resolution);
    if (!moved) break;
    membership = membership.map((c) => community[c]);
    // Each community becomes one node, and links inside it a loop on that node.
    const size = Math.max(...community) + 1;
    const merged: Map<number, number>[] = Array.from({ length: size }, () => new Map());
    links.forEach((near, i) => near.forEach((w, j) => add(merged, community[i], community[j], w)));
    links = merged;
  }
  return new Map(nodes.map((n, i) => [n, membership[i]]));
}

/** Moves each node to the neighbouring community it fits best, until nothing improves. */
function moveNodes(links: Map<number, number>[], resolution: number) {
  const degree = links.map((near) => [...near.values()].reduce((s, w) => s + w, 0));
  const total = degree.reduce((s, d) => s + d, 0);
  const community = links.map((_, i) => i);
  const weight = [...degree];
  let moved = false;
  if (total === 0) return { community, moved };

  for (let changed = true, round = 0; changed && round < 50; round++) {
    changed = false;
    for (let i = 0; i < links.length; i++) {
      const from = community[i];
      const toCommunity = new Map<number, number>([[from, 0]]);
      links[i].forEach((w, j) => {
        if (j !== i) toCommunity.set(community[j], (toCommunity.get(community[j]) ?? 0) + w);
      });
      weight[from] -= degree[i];
      const gain = (c: number) => toCommunity.get(c)! - (resolution * degree[i] * weight[c]) / total;
      let best = from;
      let bestGain = gain(from);
      for (const c of toCommunity.keys()) {
        const g = gain(c);
        if (g > bestGain + 1e-9) [best, bestGain] = [c, g];
      }
      weight[best] += degree[i];
      if (best !== from) {
        community[i] = best;
        changed = moved = true;
      }
    }
  }
  // Number the communities 0, 1, 2… in the order they first appear.
  const order = new Map<number, number>();
  return { community: community.map((c) => order.get(c) ?? order.set(c, order.size).get(c)!), moved };
}
