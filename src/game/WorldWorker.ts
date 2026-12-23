import type { Job, WorldSpec } from './terrain.worker'

type Request = Job extends infer J ? (J extends { id: number } ? Omit<J, 'id'> : never) : never

interface Pending {
  req: Request
  done: (data: never) => void
  priority: number
  key: string
}

/**
 * Feeds the terrain worker. Only a few jobs are in flight at a time so the queue can be re-ordered and
 * stale work dropped as the car moves.
 */
export class WorldWorker {
  private worker: Worker
  private next = 1
  private inflight = new Map<number, Pending>()
  private queue = new Map<string, Pending>()
  failed: string | null = null

  constructor(spec: WorldSpec) {
    this.worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (e: MessageEvent<{ id: number; data: never }>) => {
      const p = this.inflight.get(e.data.id)
      this.inflight.delete(e.data.id)
      p?.done(e.data.data)
      this.pump()
    }
    this.worker.onerror = (e) => {
      this.failed = e.message || 'The terrain worker stopped.'
      console.error('[world] terrain worker error:', e.message, e.filename, e.lineno)
    }
    this.worker.postMessage(spec)
  }

  request<T>(key: string, req: Request, priority: number, done: (data: T) => void) {
    this.queue.set(key, { key, req, priority, done: done as (d: never) => void })
    this.pump()
  }

  cancel(key: string) {
    this.queue.delete(key)
  }

  has(key: string) {
    if (this.queue.has(key)) return true
    for (const p of this.inflight.values()) if (p.key === key) return true
    return false
  }

  get pending() {
    return this.queue.size + this.inflight.size
  }

  private pump() {
    while (this.inflight.size < 6 && this.queue.size) {
      let best: Pending | null = null
      for (const p of this.queue.values()) if (!best || p.priority < best.priority) best = p
      if (!best) return
      this.queue.delete(best.key)
      const id = this.next++
      this.inflight.set(id, best)
      this.worker.postMessage({ ...best.req, id })
    }
  }

  dispose() {
    this.worker.terminate()
    this.queue.clear()
    this.inflight.clear()
  }
}
