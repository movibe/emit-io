# emit-io-nestjs

NestJS module for [emit-io-core](https://github.com/movibe/emit-io) — Nest logger, request ID, async context, and error capture. Works on the Express and Fastify platforms.

## Install

```bash
npm install emit-io-core emit-io-nestjs
```

## Quick Start

```typescript
// app.module.ts
import { Module } from '@nestjs/common'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'
import { EmitIoModule } from 'emit-io-nestjs'

const emit = new EmitIoStrategy({
  emitAppOpenOnInit: false, // the module calls init(), which emits 'app_open' by default
  transports: [new JSONTransport({ minLevel: LogLevelEnum.INFO })],
})

@Module({
  imports: [EmitIoModule.forRoot({ logger: emit })],
})
export class AppModule {}
```

```typescript
// main.ts
import { NestFactory } from '@nestjs/core'
import { EmitIoLogger } from 'emit-io-nestjs'
import { AppModule } from './app.module.js'

const app = await NestFactory.create(AppModule, { bufferLogs: true })
app.useLogger(app.get(EmitIoLogger))
app.enableShutdownHooks()
await app.listen(3000)
```

```typescript
// orders.service.ts
import { Injectable, Logger } from '@nestjs/common'
import type { EmitIoStrategy } from 'emit-io-core'
import { InjectEmitIo } from 'emit-io-nestjs'

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name)

  constructor(@InjectEmitIo() private readonly emit: EmitIoStrategy) {}

  async find(id: string) {
    // Both entries have the { requestId, method, path } of the current request
    this.logger.log('order_requested', { id })
    this.emit.info('order_requested', { id })
  }
}
```

## API

### `EmitIoModule.forRoot`

```typescript
EmitIoModule.forRoot({
  logger: emit, // required: EmitIoStrategy instance
  requestIdHeader: 'x-request-id', // default: 'x-request-id'
  autoLog: true,                   // default: true — logs request_start and request_complete
  captureErrors: true,             // default: true — reports unexpected errors with captureError()
  isGlobal: true,                  // default: true
})
```

Import it once, in the root module. `isGlobal: false` only limits where the providers can be injected: requests and errors are covered in the whole application either way.

### `EmitIoModule.forRootAsync`

```typescript
EmitIoModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    logger: createEmitter(config.get('LOG_URL')),
  }),
  isGlobal: true, // belongs here, not in the result of useFactory
})
```

### Providers

| Export | Description |
|---|---|
| `InjectEmitIo()` | Injects the `EmitIoStrategy` instance |
| `EMIT_IO` | Its injection token, for `inject` arrays and `app.get(EMIT_IO)` |
| `EmitIoLogger` | `LoggerService` for `app.useLogger()` |
| `EmitIoInterceptor` | Registered by the module; see [Gateways and microservices](#gateways-and-microservices) |

### `EmitIoLogger`

| Nest | emit-io |
|---|---|
| `verbose`, `debug` | `DEBUG` |
| `log` | `INFO` |
| `warn`, `error`, `fatal` | `WARN`, `ERROR`, `FATAL` |

- The context name of Nest (`new Logger('Orders')`) is logged as `logger`.
- Objects are merged into the entry context: `logger.log('paid', { orderId })`.
- Errors and stack strings become the error of the entry: `logger.error(err)`, `logger.error('failed', err.stack)`.
- Remaining parameters are logged as `params`.
- As in Nest, a string in last position is the context name.

Levels are set with `minLevel` of each transport. The `logger: ['error', 'warn']` option of Nest does not apply.

### HTTP requests

| Entry | Level | Fields |
|---|---|---|
| `request_start` | INFO | `method, path` |
| `request_complete` | INFO | `status, durationMs` |
| `request_aborted` | INFO | `durationMs`; the connection closed before the response was sent |

`autoLog: false` silences all three.

`path` is complete, including the global prefix, and never has the query string. An incoming request ID is used when it has 1 to 128 letters, digits, or `. _ : / + = @ -`; otherwise a UUID is generated. The ID is echoed back in the same response header.

### Errors

An unexpected error in a handler, pipe, or inner interceptor is reported with `logger.captureError(controllerName, methodName, false, error, { requestId })` and rethrown unchanged. Expected errors are not reported: `HttpException` below 500, `RpcException`, and `WsException`. A thrown value that is not an `Error` goes along as `err`, with secrets masked for the providers too.

A failed request logs:

1. `orders_controller_find` at `ERROR`, with the error. Analytics providers receive it too.
2. `request_complete` at `INFO`, with status 500.

Nest also logs unexpected errors itself. With `app.useLogger(app.get(EmitIoLogger))`, that second copy is left out. With another logger, Nest writes it there.

Errors thrown in guards and middleware do not reach interceptors. Nest logs them through `EmitIoLogger`, but they are not sent to analytics providers.

### Gateways and microservices

Every message gets its own context: `{ requestId, type, handler }`, for example `{ type: 'rpc', handler: 'OrdersController.create' }`. Messages have no start and complete entries.

This relies on a global interceptor, which Nest does not run everywhere:

- Hybrid applications need `app.connectMicroservice(options, { inheritAppConfig: true })`.
- Nest 11 does not run global interceptors for WebSocket gateways. Add `@UseInterceptors(EmitIoInterceptor)` to the gateway. Remove it when you upgrade to Nest 12, which does run them.

### Startup and shutdown

The module calls `logger.init()` when it is initialized and awaits `logger.close()` in `onApplicationShutdown`, after the HTTP server has closed. This happens on `app.close()`. For `SIGTERM` and other signals, call `app.enableShutdownHooks()`; without it, buffered entries are lost.

## Limits

- On Express, Nest parses the body before any middleware runs. A request with a malformed body gets a 400 response without a request ID, and is not logged.
- Guards of gateways and microservices run before the interceptor, so their entries have no request context.
- Nest 12 is published as ES modules only. CommonJS applications need a Node.js version with `require(esm)`.

## Peer Dependencies

| Package | Version |
|---|---|
| `emit-io-core` | The release published with this package |
| `@nestjs/common`, `@nestjs/core` | `^11.0.0 \|\| ^12.0.0` |
| `rxjs` | `^7.0.0` |

## License

MIT
