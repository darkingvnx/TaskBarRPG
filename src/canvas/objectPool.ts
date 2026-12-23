/**
 * Generic Object Pool to avoid GC churn during 24/7 idle gameplay
 * for floating damage numbers, slash VFX, and hit spark particles.
 */
export class ObjectPool<T> {
  private readonly inactive: T[] = [];
  private readonly active: T[] = [];
  private readonly factory: () => T;
  private readonly onReset: (item: T) => void;
  private readonly maxSize: number;

  constructor(
    initialSize: number,
    maxSize: number,
    factory: () => T,
    onReset: (item: T) => void
  ) {
    this.factory = factory;
    this.onReset = onReset;
    this.maxSize = maxSize;

    for (let i = 0; i < initialSize; i++) {
      const obj = this.factory();
      this.onReset(obj);
      this.inactive.push(obj);
    }
  }

  acquire(): T {
    let item: T;
    if (this.inactive.length > 0) {
      item = this.inactive.pop()!;
    } else if (this.active.length < this.maxSize) {
      item = this.factory();
    } else {
      // Recycle oldest active instance when pool cap is reached
      item = this.active.shift()!;
      this.onReset(item);
    }
    this.active.push(item);
    return item;
  }

  forEachActive(updater: (item: T) => boolean): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const item = this.active[i];
      const keepAlive = updater(item);
      if (!keepAlive) {
        this.active.splice(i, 1);
        this.onReset(item);
        this.inactive.push(item);
      }
    }
  }

  clear(): void {
    while (this.active.length > 0) {
      const item = this.active.pop()!;
      this.onReset(item);
      this.inactive.push(item);
    }
  }
}
