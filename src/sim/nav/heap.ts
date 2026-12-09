/**
 * Binary min-heap on typed arrays, ordered by (key, tie, id). Because the id is the last tiebreaker the
 * pop order is fully deterministic. Internal to the navigation module.
 */
export class MinHeap {
  private keys: Float64Array;
  private ties: Float64Array;
  private ids: Int32Array;
  private count = 0;
  /** Key of the entry returned by the last `pop()`. */
  lastKey = 0;

  constructor(capacity = 1024) {
    this.keys = new Float64Array(capacity);
    this.ties = new Float64Array(capacity);
    this.ids = new Int32Array(capacity);
  }

  get size(): number {
    return this.count;
  }

  push(key: number, tie: number, id: number): void {
    if (this.count === this.ids.length) this.grow();
    let i = this.count++;
    const { keys, ties, ids } = this;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(key, tie, id, keys[p], ties[p], ids[p])) break;
      keys[i] = keys[p];
      ties[i] = ties[p];
      ids[i] = ids[p];
      i = p;
    }
    keys[i] = key;
    ties[i] = tie;
    ids[i] = id;
  }

  /** Remove the smallest entry and return its id (call only when `size > 0`). */
  pop(): number {
    const { keys, ties, ids } = this;
    const topId = ids[0];
    this.lastKey = keys[0];
    const n = --this.count;
    if (n > 0) {
      const key = keys[n];
      const tie = ties[n];
      const id = ids[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && less(keys[c + 1], ties[c + 1], ids[c + 1], keys[c], ties[c], ids[c])) c++;
        if (!less(keys[c], ties[c], ids[c], key, tie, id)) break;
        keys[i] = keys[c];
        ties[i] = ties[c];
        ids[i] = ids[c];
        i = c;
      }
      keys[i] = key;
      ties[i] = tie;
      ids[i] = id;
    }
    return topId;
  }

  private grow(): void {
    const cap = this.ids.length * 2;
    const keys = new Float64Array(cap);
    const ties = new Float64Array(cap);
    const ids = new Int32Array(cap);
    keys.set(this.keys);
    ties.set(this.ties);
    ids.set(this.ids);
    this.keys = keys;
    this.ties = ties;
    this.ids = ids;
  }
}

function less(k1: number, t1: number, i1: number, k2: number, t2: number, i2: number): boolean {
  if (k1 !== k2) return k1 < k2;
  if (t1 !== t2) return t1 < t2;
  return i1 < i2;
}
