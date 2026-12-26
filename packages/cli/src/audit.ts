import { type AuditProblem, type AuditRecord, getAuditRecord, verifyAuditTrail } from 'emit-io-core'
import { expandPaths, parseLine, readLines } from './files.js'

export async function verifyFiles(
  paths: string[],
  secret: string,
): Promise<{ records: number; chains: number; problems: AuditProblem[] }> {
  const records: AuditRecord[] = []
  for (const path of expandPaths(paths)) {
    for await (const line of readLines(path)) {
      const entry = parseLine(line)
      const record = entry && getAuditRecord(entry)
      if (record) records.push(record)
    }
  }
  const chains = new Set(records.flatMap(({ seal }) => (seal ? [seal.chain] : [])))
  return {
    records: records.length,
    chains: chains.size,
    problems: await verifyAuditTrail(records, secret),
  }
}
