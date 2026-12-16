import { describe, expect, it } from 'vitest';
import { layoutGraph, type GraphEdge, type GraphNode } from './charts.tsx';

const nodes: GraphNode[] = [
  { id: 'a.com', kind: 'site', count: 5 },
  { id: 'b.com', kind: 'site', count: 3 },
  { id: 't1.net', kind: 'tracker', count: 6 },
  { id: 't2.net', kind: 'tracker', count: 2 },
  { id: 'lonely.net', kind: 'tracker', count: 1 },
];
const edges: GraphEdge[] = [
  { source: 'a.com', target: 't1.net', count: 4, kind: 'observed' },
  { source: 'b.com', target: 't1.net', count: 2, kind: 'observed' },
  { source: 'a.com', target: 't2.net', count: 1, kind: 'observed' },
  { source: 't1.net', target: 't2.net', count: 1, kind: 'inferred' },
];

describe('layoutGraph', () => {
  it('is deterministic and stays inside the padded box', () => {
    const one = layoutGraph(nodes, edges, 400, 300);
    const two = layoutGraph(nodes, edges, 400, 300);
    expect([...one.entries()]).toEqual([...two.entries()]);
    for (const p of one.values()) {
      expect(p.x).toBeGreaterThanOrEqual(24);
      expect(p.x).toBeLessThanOrEqual(376);
      expect(p.y).toBeGreaterThanOrEqual(24);
      expect(p.y).toBeLessThanOrEqual(276);
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    }
  });

  it('puts linked nodes closer than unlinked ones and separates every node', () => {
    const pos = layoutGraph(nodes, edges, 400, 300);
    const d = (a: string, b: string) =>
      Math.hypot(pos.get(a)!.x - pos.get(b)!.x, pos.get(a)!.y - pos.get(b)!.y);
    expect(d('a.com', 't1.net')).toBeLessThan(d('a.com', 'lonely.net'));
    const ids = nodes.map((n) => n.id);
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) expect(d(ids[i]!, ids[j]!)).toBeGreaterThan(10);
  });

  it('handles empty, single and edge-to-unknown inputs', () => {
    expect(layoutGraph([], [], 100, 100).size).toBe(0);
    const one = layoutGraph(
      [nodes[0]!],
      [{ source: 'a.com', target: 'x', count: 1, kind: 'observed' }],
      100,
      100,
    );
    const p = one.get('a.com')!;
    expect(Number.isFinite(p.x)).toBe(true);
  });
});
