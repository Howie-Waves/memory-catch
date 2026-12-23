/** Small, dependency-free maths for grouping pages by meaning. */

export interface Edge {
  a: number;
  b: number;
  weight: number;
}

/** Lets other work (requests, captures) run in between. */
export const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Connects every row with its most similar rows. Rows are unit vectors, row-major. O(n²), so it pauses
 * regularly to keep the service responsive.
 */
export async function nearestNeighbourEdges(data: Float32Array, dims: number, opts: { neighbours: number; minScore: number }): Promise<Edge[]> {
  const count = dims ? data.length / dims : 0;
  const edges = new Map<number, Edge>();
  const best: { row: number; score: number }[][] = Array.from({ length: count }, () => []);
  const keep = (row: number, other: number, score: number) => {
    const list = best[row]!;
    if (list.length === opts.neighbours && score <= list.at(-1)!.score) return;
    list.push({ row: other, score });
    list.sort((x, y) => y.score - x.score);
    if (list.length > opts.neighbours) list.pop();
  };
  let since = 0;
  for (let i = 0; i < count; i++) {
    const a = i * dims;
    for (let j = i + 1; j < count; j++) {
      const b = j * dims;
      let score = 0;
      for (let d = 0; d < dims; d++) score += data[a + d]! * data[b + d]!;
      if (score < opts.minScore) continue;
      keep(i, j, score);
      keep(j, i, score);
    }
    since += count - i;
    if (since > 10_000) {
      since = 0;
      await breathe();
    }
  }
  best.forEach((list, row) => {
    for (const { row: other, score } of list) {
      const [a, b] = row < other ? [row, other] : [other, row];
      const key = a * count + b;
      // in each other's lists: a stronger tie than one-sided similarity
      const known = edges.get(key);
      if (known) known.weight = score;
      else edges.set(key, { a, b, weight: score * 0.6 });
    }
  });
  return [...edges.values()];
}

/**
 * Louvain community detection: groups that are more connected inside than one would expect by chance.
 * Deterministic (nodes are visited in order). `resolution` above 1 gives smaller groups.
 * Returns the group number of every node. Pauses regularly, like the search for neighbours.
 */
export async function louvain(count: number, edges: Edge[], resolution = 1): Promise<number[]> {
  let membership = Array.from({ length: count }, (_, i) => i);
  let nodes = count;
  let current = edges.map((e) => ({ ...e }));
  let loops = new Float64Array(count);

  for (let level = 0; level < 10; level++) {
    const neighbours: Map<number, number>[] = Array.from({ length: nodes }, () => new Map());
    const degree = Float64Array.from(loops, (w) => w * 2);
    for (const { a, b, weight } of current) {
      neighbours[a]!.set(b, (neighbours[a]!.get(b) ?? 0) + weight);
      neighbours[b]!.set(a, (neighbours[b]!.get(a) ?? 0) + weight);
      degree[a]! += weight;
      degree[b]! += weight;
    }
    const total = degree.reduce((x, y) => x + y, 0);
    if (!total) break;
    const group = Int32Array.from({ length: nodes }, (_, i) => i);
    const groupDegree = Float64Array.from(degree);
    let moved = false;
    for (let round = 0; round < 20; round++) {
      let changed = false;
      for (let node = 0; node < nodes; node++) {
        const own = group[node]!;
        const links = new Map<number, number>();
        for (const [other, weight] of neighbours[node]!) links.set(group[other]!, (links.get(group[other]!) ?? 0) + weight);
        groupDegree[own]! -= degree[node]!;
        const gain = (g: number) => (links.get(g) ?? 0) - (resolution * degree[node]! * groupDegree[g]!) / total;
        let target = own;
        let bestGain = gain(own);
        for (const g of links.keys()) {
          const value = gain(g);
          if (value > bestGain + 1e-9) {
            bestGain = value;
            target = g;
          }
        }
        groupDegree[target]! += degree[node]!;
        if (target !== own) {
          group[node] = target;
          changed = true;
          moved = true;
        }
      }
      await breathe();
      if (!changed) break;
    }
    if (!moved) break;
    // every group becomes one node of the next, smaller graph
    const numbering = new Map<number, number>();
    for (const g of group) if (!numbering.has(g)) numbering.set(g, numbering.size);
    membership = membership.map((node) => numbering.get(group[node]!)!);
    const merged = new Map<string, Edge>();
    const nextLoops = new Float64Array(numbering.size);
    loops.forEach((weight, node) => (nextLoops[numbering.get(group[node]!)!]! += weight));
    for (const { a, b, weight } of current) {
      const x = numbering.get(group[a]!)!;
      const y = numbering.get(group[b]!)!;
      if (x === y) {
        nextLoops[x]! += weight;
        continue;
      }
      const [low, high] = x < y ? [x, y] : [y, x];
      const key = `${low}|${high}`;
      const known = merged.get(key);
      if (known) known.weight += weight;
      else merged.set(key, { a: low, b: high, weight });
    }
    current = [...merged.values()];
    loops = nextLoops;
    nodes = numbering.size;
  }
  return membership;
}
