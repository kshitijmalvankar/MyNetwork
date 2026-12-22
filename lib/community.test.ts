import { describe, expect, it } from "vitest";
import { communities, type WeightedEdge } from "./community";

const clique = (names: string[]): WeightedEdge[] => names.flatMap((a, i) => names.slice(i + 1).map((b): WeightedEdge => [a, b, 1]));
const sets = (found: Map<string, number>) => {
  const out = new Map<number, string[]>();
  for (const [n, c] of found) out.set(c, [...(out.get(c) ?? []), n]);
  return [...out.values()];
};

describe("communities", () => {
  const left = ["a", "b", "c", "d"];
  const right = ["w", "x", "y", "z"];

  it("splits two tight clusters joined by one link", () => {
    const found = communities([...left, ...right], [...clique(left), ...clique(right), ["a", "w", 1]]);
    expect(sets(found)).toEqual([left, right]);
  });

  it("keeps unlinked nodes on their own", () => {
    expect(sets(communities(["a", "b", "c"], [["a", "b", 1]]))).toEqual([["a", "b"], ["c"]]);
    expect(sets(communities(["a", "b"], []))).toEqual([["a"], ["b"]]);
    expect(communities([], []).size).toBe(0);
  });

  it("ignores loops, unknown nodes and links with no weight", () => {
    expect(sets(communities(["a", "b"], [["a", "a", 5], ["a", "nobody", 5], ["a", "b", 0]]))).toEqual([["a"], ["b"]]);
  });

  it("gives more, smaller communities at a higher resolution", () => {
    const edges: WeightedEdge[] = [...clique(left), ...clique(right), ...left.map((l, i): WeightedEdge => [l, right[i], 0.8])];
    expect(sets(communities([...left, ...right], edges, 0.3))).toHaveLength(1);
    expect(sets(communities([...left, ...right], edges, 1.2)).length).toBeGreaterThan(1);
  });
});
