import 'reflect-metadata'
import { once } from 'node:events'
import { createServer, request as httpRequest, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  Body,
  type CanActivate,
  Controller,
  type DynamicModule,
  type ExecutionContext,
  Get,
  type INestApplication,
  type INestApplicationContext,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  Module,
  NotFoundException,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { ExpressAdapter } from '@nestjs/platform-express'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import { type EmitIoStrategy, getContext, LogLevelEnum } from 'emit-io-core'
import { firstValueFrom, Observable, of, throwError } from 'rxjs'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  EMIT_IO,
  EmitIoInterceptor,
  EmitIoLogger,
  EmitIoModule,
  type EmitIoModuleRootOptions,
  InjectEmitIo,
} from '../index.js'
import { createLogger } from './helpers.js'

@Injectable()
class OrdersService {
  private readonly nestLogger = new Logger('OrdersService')
  @InjectEmitIo() private readonly emit!: EmitIoStrategy

  async work(expected: string) {
    await sleep(Math.random() * 10)
    this.nestLogger.log('through nest', { expected })
    this.emit.info('through emit-io', { expected })
  }
}

const dbError = new Error('db down')

@Injectable()
class FailingGuard implements CanActivate {
  canActivate(): boolean {
    throw dbError
  }
}

@Controller('orders')
class OrdersController {
  @Inject(OrdersService) private readonly orders!: OrdersService

  @Post()
  async create(body: { id: string }) {
    await this.orders.work(body.id)
    return body
  }

  @Get('unexpected')
  async unexpected() {
    await sleep(1)
    throw dbError
  }

  @UseGuards(FailingGuard)
  @Get('guarded')
  guarded() {}

  @Get('string')
  string() {
    throw 'just a string'
  }

  @Get('object')
  object() {
    throw { message: 'Login failed', password: 'secret' }
  }

  @Get('not-found')
  notFound() {
    throw new NotFoundException()
  }

  @Get('http-500')
  http500() {
    throw new InternalServerErrorException('broken')
  }

  /** Answers after the client is gone */
  @Get('slow')
  async slow(req: IncomingMessage) {
    await once(req.socket, 'close')
    return 'late'
  }
}

// Same as `@Body() body`, which Biome does not parse without an opt-in
Body()(OrdersController.prototype, 'create', 0)
Req()(OrdersController.prototype, 'slow', 0)

const apps: INestApplicationContext[] = []

afterEach(async () => {
  for (const app of apps.splice(0)) await app.close()
  Logger.overrideLogger(false)
})

function rootModule(emitIoModule: DynamicModule) {
  @Module({
    imports: [emitIoModule],
    controllers: [OrdersController],
    providers: [OrdersService, EmitIoInterceptor],
  })
  class AppModule {}
  return AppModule
}

describe.each([
  ['express', () => new ExpressAdapter()],
  ['fastify', () => new FastifyAdapter()],
])('EmitIoModule on %s', (_platform, createAdapter) => {
  async function setup(
    options: Partial<EmitIoModuleRootOptions> = {},
    configure: (app: INestApplication) => void = () => {},
  ) {
    const fake = createLogger()
    const app = await NestFactory.create<INestApplication>(
      rootModule(EmitIoModule.forRoot({ logger: fake.logger, ...options })),
      createAdapter(),
      { bufferLogs: true },
    )
    app.useLogger(app.get(EmitIoLogger))
    configure(app)
    apps.push(app)
    await app.listen(0, '127.0.0.1')
    const boot = fake.entries.splice(0)
    return { ...fake, app, boot, url: await app.getUrl() }
  }

  const summary = (entries: { message: string; level: number }[]) =>
    entries.map(({ level, message }) => `${LogLevelEnum[level]} ${message}`)

  test('buffered boot logs reach emit-io', async () => {
    const { boot } = await setup()
    expect(boot).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining('EmitIoModule'),
        context: { logger: 'InstanceLoader' },
      }),
    )
  })

  test('keeps the context of concurrent requests apart in async services', async () => {
    const { url, entries } = await setup({ autoLog: false })

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        fetch(`${url}/orders`, {
          method: 'POST',
          headers: { 'x-request-id': `r${i}`, 'content-type': 'application/json' },
          body: JSON.stringify({ id: `r${i}` }),
        }),
      ),
    )

    expect(responses.map((res) => res.headers.get('x-request-id'))).toEqual(
      Array.from({ length: 20 }, (_, i) => `r${i}`),
    )
    expect(entries).toHaveLength(40)
    for (const { context } of entries) {
      expect(context?.requestId).toBe(context?.expected)
      expect(context).toMatchObject({ method: 'POST', path: '/orders' })
    }
  })

  test('logs start and complete with the full path under a global prefix', async () => {
    const { url, entries } = await setup({}, (app) => app.setGlobalPrefix('api'))

    await fetch(`${url}/api/orders/not-found?token=secret`)

    await vi.waitFor(() =>
      expect(summary(entries)).toEqual(['INFO request-start', 'INFO request-complete']),
    )
    expect(entries[1].context).toMatchObject({ path: '/api/orders/not-found', status: 404 })
  })

  test('covers unknown paths, also outside the global prefix', async () => {
    const { url, entries } = await setup({}, (app) => app.setGlobalPrefix('api'))
    await fetch(`${url}/nope`)
    await vi.waitFor(() => expect(entries[1]?.context).toMatchObject({ status: 404 }))
  })

  test('uses the configured request id header', async () => {
    const { url } = await setup({ requestIdHeader: 'X-Trace-Id' })
    const res = await fetch(`${url}/orders/not-found`, { headers: { 'x-trace-id': 'trace-1' } })
    expect(res.headers.get('x-trace-id')).toBe('trace-1')
  })

  test('captures an unexpected error once', async () => {
    const { url, entries, provider } = await setup()

    // Twice: the same Error instance has to be reported on every request
    for (const id of ['a', 'b']) {
      const res = await fetch(`${url}/orders/unexpected`, { headers: { 'x-request-id': id } })
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ statusCode: 500, message: 'Internal server error' })
    }

    const oneRequest = [
      'INFO request-start',
      'ERROR [OrdersController] unexpected',
      'INFO request-complete',
    ]
    await vi.waitFor(() => expect(summary(entries)).toEqual([...oneRequest, ...oneRequest]))
    expect(entries[1]).toMatchObject({
      error: dbError,
      context: { requestId: 'a', path: '/orders/unexpected' },
    })
    expect(entries[2].context?.status).toBe(500)
    expect(provider.error.mock.calls).toEqual([
      ['OrdersController', 'unexpected', false, dbError, { requestId: 'a' }],
      ['OrdersController', 'unexpected', false, dbError, { requestId: 'b' }],
    ])
  })

  test('an error thrown outside the interceptor is still logged by Nest', async () => {
    const { url, entries } = await setup({ autoLog: false })
    await fetch(`${url}/orders/unexpected`)
    await fetch(`${url}/orders/guarded`)
    expect(entries.map((entry) => entry.context?.logger ?? entry.message)).toEqual([
      '[OrdersController] unexpected',
      'ExceptionsHandler',
    ])
  })

  test('captures values that are not errors', async () => {
    const { url, provider } = await setup()
    await fetch(`${url}/orders/string`)
    const [, , , error, extra] = provider.error.mock.calls[0]
    expect(error).toMatchObject({ message: 'Non-Error thrown' })
    // Not as the cause: redact() works on the payload
    expect(error.cause).toBeUndefined()
    expect(extra.err).toBe('just a string')
  })

  test('secrets of a thrown object do not reach the providers', async () => {
    const { url, provider } = await setup()
    await fetch(`${url}/orders/object`)
    const [, , , , extra] = provider.error.mock.calls[0]
    expect(extra.err).toEqual({ message: 'Login failed', password: '[REDACTED]' })
  })

  test('captures an HttpException from 500 on, but not below', async () => {
    const { url, provider } = await setup()
    expect((await fetch(`${url}/orders/not-found`)).status).toBe(404)
    expect(provider.error).not.toHaveBeenCalled()
    expect((await fetch(`${url}/orders/http-500`)).status).toBe(500)
    expect(provider.error).toHaveBeenCalledTimes(1)
  })

  test('captureErrors=false leaves the error to Nest', async () => {
    const { url, entries, provider } = await setup({ captureErrors: false, autoLog: false })
    await fetch(`${url}/orders/unexpected`)
    expect(provider.error).not.toHaveBeenCalled()
    expect(entries).toMatchObject([
      { message: 'db down', error: dbError, context: { logger: 'ExceptionsHandler' } },
    ])
  })

  test('logs request-aborted when the client disconnects', async () => {
    const { url, entries } = await setup()

    const req = httpRequest(`${url}/orders/slow`)
    req.on('error', () => {})
    req.end()
    await vi.waitFor(() => expect(entries).toHaveLength(1))
    req.destroy()
    await vi.waitFor(() => expect(entries).toHaveLength(2))
    await sleep(20) // the late answer must not log anything else

    expect(summary(entries)).toEqual(['INFO request-start', 'INFO request-aborted'])
  })
})

test('logs the full path when mounted inside another Express application', async () => {
  const { logger, entries } = createLogger()
  const adapter = new ExpressAdapter()
  const app = await NestFactory.create(rootModule(EmitIoModule.forRoot({ logger })), adapter, {
    logger: false,
  })
  apps.push(app)
  await app.init()
  const outer = new ExpressAdapter().getInstance()
  outer.use('/outer', adapter.getInstance())
  const server = createServer(outer).listen(0, '127.0.0.1')
  await once(server, 'listening')

  await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/outer/orders/not-found`)
  server.close()

  expect(entries[0].context?.path).toBe('/outer/orders/not-found')
})

describe('EmitIoModule lifecycle', () => {
  async function createContext(emitIoModule: DynamicModule) {
    const app = await NestFactory.createApplicationContext(rootModule(emitIoModule), {
      logger: false,
    })
    apps.push(app)
    return app
  }

  test('forRootAsync injects dependencies from imports', async () => {
    const { logger, provider } = createLogger()
    const CONFIG = Symbol('config')

    @Module({
      providers: [{ provide: CONFIG, useValue: { logger } }],
      exports: [CONFIG],
    })
    class ConfigModule {}

    const app = await createContext(
      EmitIoModule.forRootAsync({
        imports: [ConfigModule],
        inject: [CONFIG],
        useFactory: async (config: { logger: EmitIoStrategy }) => ({ logger: config.logger }),
      }),
    )

    expect(app.get(EMIT_IO)).toBe(logger)
    expect(provider.init).toHaveBeenCalledTimes(1)
  })

  test('isGlobal is true unless disabled', () => {
    const { logger } = createLogger()
    const useFactory = () => ({ logger })
    expect(EmitIoModule.forRoot({ logger }).global).toBe(true)
    expect(EmitIoModule.forRoot({ logger, isGlobal: false }).global).toBe(false)
    expect(EmitIoModule.forRootAsync({ useFactory }).global).toBe(true)
    expect(EmitIoModule.forRootAsync({ useFactory, isGlobal: false }).global).toBe(false)
  })

  test('app.close() waits for logger.close()', async () => {
    const { logger, transport } = createLogger()
    let closed = false
    transport.close.mockImplementation(async () => {
      await sleep(20)
      closed = true
    })
    const app = await createContext(EmitIoModule.forRoot({ logger }))

    await app.close()

    expect(closed).toBe(true)
  })
})

describe('EmitIoInterceptor outside HTTP', () => {
  class OrdersHandler {
    create() {}
  }
  const executionContext = (type: string) =>
    ({
      getType: () => type,
      getClass: () => OrdersHandler,
      getHandler: () => OrdersHandler.prototype.create,
    }) as unknown as ExecutionContext

  async function setup() {
    const fake = createLogger()
    const app = await NestFactory.createApplicationContext(
      rootModule(EmitIoModule.forRoot({ logger: fake.logger })),
      { logger: false },
    )
    apps.push(app)
    return { ...fake, interceptor: app.get(EmitIoInterceptor) }
  }

  test.each(['rpc', 'ws'])('runs a %s handler in a context of its own', async (type) => {
    const { interceptor, logger, entries } = await setup()
    const handle = () =>
      new Observable((subscriber) => {
        void sleep(1).then(() => {
          logger.info('in handler')
          subscriber.next(getContext()?.requestId)
          subscriber.complete()
        })
      })

    const ids = await Promise.all(
      [1, 2].map(() =>
        firstValueFrom(interceptor.intercept(executionContext(type), { handle }), {
          defaultValue: undefined,
        }),
      ),
    )

    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/)
    expect(ids[0]).not.toBe(ids[1])
    expect(entries.map((entry) => entry.context)).toEqual(
      ids.map((requestId) => ({ requestId, type, handler: 'OrdersHandler.create' })),
    )
  })

  test('captures the error inside that context and rethrows it unchanged', async () => {
    const { interceptor, entries, provider } = await setup()
    const error = new Error('boom')

    const result = interceptor.intercept(executionContext('rpc'), {
      handle: () => throwError(() => error),
    })

    await expect(firstValueFrom(result)).rejects.toBe(error)
    const requestId = entries[0].context?.requestId
    expect(requestId).toEqual(expect.any(String))
    expect(provider.error.mock.calls).toEqual([
      ['OrdersHandler', 'create', false, error, { requestId }],
    ])
  })

  test('does not capture RpcException and WsException', async () => {
    const { interceptor, provider } = await setup()
    // Their packages are optional, so they are recognized by shape
    const exception = Object.assign(new Error('expected'), { getError: () => 'expected' })
    const result = interceptor.intercept(executionContext('rpc'), {
      handle: () => throwError(() => exception),
    })
    await expect(firstValueFrom(result)).rejects.toBe(exception)
    expect(provider.error).not.toHaveBeenCalled()
  })

  test('unsubscribing reaches the handler', async () => {
    const { interceptor } = await setup()
    const teardown = vi.fn()
    interceptor
      .intercept(executionContext('rpc'), { handle: () => new Observable(() => teardown) })
      .subscribe()
      .unsubscribe()
    expect(teardown).toHaveBeenCalledTimes(1)
  })

  test('streams keep every value', async () => {
    const { interceptor } = await setup()
    const values: unknown[] = []
    interceptor
      .intercept(executionContext('rpc'), { handle: () => of(1, 2, 3) })
      .subscribe((value) => values.push(value))
    expect(values).toEqual([1, 2, 3])
  })
})
