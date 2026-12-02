/**
 * Hybrid Logical Clock. String form is lexicographically ordered:
 *   <13-digit wall ms>-<4-digit counter>-<node id>
 */
const pad = (n: number, w: number) => String(n).padStart(w, '0');

export function parseHlc(h: string): { wall: number; counter: number; node: string } {
  const [wall, counter, ...node] = h.split('-');
  return { wall: Number(wall), counter: Number(counter), node: node.join('-') };
}

export function formatHlc(wall: number, counter: number, node: string): string {
  return `${pad(wall, 13)}-${pad(counter, 4)}-${node}`;
}

export function compareHlc(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  return a < b ? -1 : 1;
}

export class Hlc {
  private wall = 0;
  private counter = 0;

  constructor(
    private readonly node: string,
    last?: string,
    private readonly now: () => number = Date.now,
  ) {
    if (last) {
      const p = parseHlc(last);
      this.wall = p.wall;
      this.counter = p.counter;
    }
  }

  /** Timestamp for a local event. */
  next(): string {
    const t = this.now();
    if (t > this.wall) {
      this.wall = t;
      this.counter = 0;
    } else {
      this.counter += 1;
    }
    return formatHlc(this.wall, this.counter, this.node);
  }

  /** Merge a timestamp seen from another node. */
  receive(remote: string): string {
    const r = parseHlc(remote);
    const t = this.now();
    const wall = Math.max(t, this.wall, r.wall);
    if (wall === this.wall && wall === r.wall) this.counter = Math.max(this.counter, r.counter) + 1;
    else if (wall === this.wall) this.counter += 1;
    else if (wall === r.wall) this.counter = r.counter + 1;
    else this.counter = 0;
    this.wall = wall;
    return formatHlc(this.wall, this.counter, this.node);
  }

  get last(): string {
    return formatHlc(this.wall, this.counter, this.node);
  }
}
