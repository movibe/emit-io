import { auditTrail, EmitIoStrategy, JSONTransport } from 'emit-io-core'
import { FileTransport } from 'emit-io-destinations/file'

const emit = new EmitIoStrategy({
  transports: [
    new JSONTransport(),
    // A copy of the audit records alone, sealed so that changes to it are noticed. Check it with:
    //   AUDIT_SECRET=... npx emit-io-cli audit verify audit/
    auditTrail(new FileTransport({ dir: 'audit' }), { secret: process.env.AUDIT_SECRET }),
  ],
})

export function refund(user: { id: string; canRefund: boolean }, invoiceId: string) {
  const audit = {
    action: 'invoice.refund',
    actor: { type: 'user', id: user.id },
    target: { type: 'invoice', id: invoiceId },
  }
  if (!user.canRefund) {
    emit.audit({ ...audit, outcome: 'denied', reason: 'missing permission' })
    return false
  }
  emit.audit({ ...audit, changes: { before: { status: 'paid' }, after: { status: 'refunded' } } })
  return true
}
