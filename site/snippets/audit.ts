import { FileTransport } from 'emit-io-destinations/file'

declare const user: { id: string }

// #region show
import { auditTrail, EmitIoStrategy } from 'emit-io-core'

const emit = new EmitIoStrategy({
  transports: [
    auditTrail(new FileTransport({ dir: 'audit' }), {
      secret: process.env.AUDIT_SECRET,
    }),
  ],
})

emit.audit({
  action: 'invoice.refund',
  actor: { type: 'user', id: user.id },
  target: { type: 'invoice', id: 'inv_1' },
  outcome: 'denied',
  reason: 'missing permission',
})
// #endregion
