// tracker.ts is generated from events.yml by the packed CLI.
import { EmitIoStrategy } from 'emit-io-core'
import { createTracker } from './tracker.js'

const logger = new EmitIoStrategy()
createTracker(logger).signup({ plan: 'free' })
logger.event('signup', { plan: 'pro' })
// @ts-expect-error not in the enum
logger.event('signup', { plan: 'gold' })
