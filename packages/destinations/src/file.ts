import { appendFile, mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { JSONTransport, type JSONTransportOptions } from 'emit-io-core'

export type FileTransportOptions = Omit<JSONTransportOptions, 'write'> & {
  /** Created when missing (default `logs`) */
  dir?: string
  /** Delete the oldest files beyond this many (default: keep all) */
  maxFiles?: number
}

const LOG_FILE = /^\d{4}-\d{2}-\d{2}\.ndjson$/

/**
 * Appends one JSON line per entry to a file per day (UTC), `logs/2026-01-31.ndjson`. Writes do not
 * block: call `emit.close()` before the process exits, or the last lines may be lost.
 */
export class FileTransport extends JSONTransport {
  private readonly dir: string
  private readonly maxFiles: number
  private lines = new Map<string, string>()
  private writing?: Promise<void>
  private lastFile?: string

  constructor({ dir = 'logs', maxFiles = Infinity, ...options }: FileTransportOptions = {}) {
    super({
      name: 'file',
      ...options,
      write: (line) => {
        const file = `${new Date().toISOString().slice(0, 10)}.ndjson`
        this.lines.set(file, (this.lines.get(file) ?? '') + line)
        this.writing ??= this.writeLines()
      },
    })
    this.dir = dir
    this.maxFiles = Math.max(1, maxFiles)
  }

  /** One write at a time keeps the order. What is logged meanwhile goes in the next one. */
  private async writeLines(): Promise<void> {
    while (this.lines.size > 0) {
      const lines = this.lines
      this.lines = new Map()
      try {
        for (const [file, text] of lines) {
          if (file !== this.lastFile) await mkdir(this.dir, { recursive: true })
          await appendFile(join(this.dir, file), text)
          if (file !== this.lastFile) await this.deleteOldFiles()
          this.lastFile = file
        }
      } catch (error) {
        console.error('[FileTransport] could not write logs:', error)
      }
    }
    this.writing = undefined
  }

  private async deleteOldFiles(): Promise<void> {
    if (this.maxFiles === Infinity) return
    const files = (await readdir(this.dir)).filter((file) => LOG_FILE.test(file)).sort()
    const old = files.slice(0, Math.max(0, files.length - this.maxFiles))
    await Promise.all(old.map((file) => rm(join(this.dir, file), { force: true })))
  }

  async flush(): Promise<void> {
    await this.writing
  }

  async close(): Promise<void> {
    await this.writing
  }
}
