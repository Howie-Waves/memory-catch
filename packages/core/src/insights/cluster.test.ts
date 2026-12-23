import { describe, expect, it } from 'vitest';
import { louvain, nearestNeighbourEdges } from './cluster';
import { countLabels, groupLabels, groupName, labelsOf } from './labels';

/** `groups` clouds of points, each around its own direction. */
function clouds(groups: number, size: number, dims = 16): Float32Array {
  const data = new Float32Array(groups * size * dims);
  for (let g = 0; g < groups; g++) {
    for (let i = 0; i < size; i++) {
      const row = g * size + i;
      const vector = Array.from({ length: dims }, (_, d) => (d === g ? 1 : 0.12 * Math.sin(row * 7.3 + d * 2.1)));
      const length = Math.hypot(...vector);
      vector.forEach((value, d) => (data[row * dims + d] = value / length));
    }
  }
  return data;
}

describe('grouping pages by meaning', () => {
  it('finds the clouds', async () => {
    const edges = await nearestNeighbourEdges(clouds(4, 12), 16, { neighbours: 6, minScore: 0.5 });
    const groups = await louvain(48, edges, 1.3);
    expect(new Set(groups).size).toBe(4);
    for (let g = 0; g < 4; g++) expect(new Set(groups.slice(g * 12, (g + 1) * 12)).size).toBe(1);
  });

  it('leaves pages without anything similar on their own', async () => {
    const groups = await louvain(5, [{ a: 0, b: 1, weight: 1 }, { a: 1, b: 2, weight: 1 }, { a: 0, b: 2, weight: 1 }]);
    expect(groups[0]).toBe(groups[1]);
    expect(groups[1]).toBe(groups[2]);
    expect(new Set([groups[0], groups[3], groups[4]]).size).toBe(3);
    expect(await louvain(3, [])).toEqual([0, 1, 2]);
  });

  it('gives the same answer every time', async () => {
    const run = async () => louvain(60, await nearestNeighbourEdges(clouds(5, 12), 16, { neighbours: 6, minScore: 0.5 }), 1.3);
    expect(await run()).toEqual(await run());
  });
});

describe('naming a group', () => {
  const page = (title: string, tags: string[] = [], keywords: string[] = []) => labelsOf({ title, tags, keywords });

  it('uses what its pages share and the others do not', () => {
    const rust = [page('Rust 异步入门教程', ['Rust', '教程']), page('Rust 所有权', ['Rust']), page('用 Rust 写命令行工具', ['rust', '教程'])];
    const others = [page('曲奇教程', ['烘焙', '教程']), page('芝士蛋糕教程', ['烘焙', '教程']), page('React 教程', ['React', '教程'])];
    const labels = groupLabels(rust, countLabels([...rust, ...others]));
    expect(labels[0]!.text).toBe('Rust'); // the most common spelling
    expect(groupName(labels, '?')).toBe('Rust');
    expect(labels.findIndex((l) => l.text === '教程')).not.toBe(0);
  });

  it('puts two labels together when neither covers the group', () => {
    const pages = [page('a', ['签证']), page('b', ['签证']), page('c', ['租房']), page('d', ['租房']), page('e')];
    const name = groupName(groupLabels(pages, countLabels([...pages, page('x', ['别的']), page('y', ['别的'])])), '?');
    expect(name.split(' · ').sort()).toEqual(['租房', '签证'].sort());
  });

  it('falls back when there is nothing to say', () => {
    expect(groupName([], '第一页的标题')).toBe('第一页的标题');
  });
});
