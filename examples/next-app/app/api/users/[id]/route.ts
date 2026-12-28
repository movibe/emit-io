import { NextResponse } from 'next/server'
import { instrumentRoute } from 'emit-io-next'
import { emit } from '../../../../lib/logger'

type Params = {
  id: string
}

export const GET = instrumentRoute<Params>(
  async (_req, ctx) => {
    const { id } = await ctx.params
    emit.info('user_requested', { userId: id })
    return NextResponse.json({ id, name: 'Demo User' })
  },
  { logger: emit, eventName: 'user_fetched' }
)
