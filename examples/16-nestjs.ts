import { Controller, Get, Injectable, Logger, Module, Param } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'
import { EmitIoLogger, EmitIoModule, InjectEmitIo } from 'emit-io-nestjs'

const emit = new EmitIoStrategy({
  emitAppOpenOnInit: false, // the module calls init(), which emits 'app_open' by default
  transports: [new JSONTransport({ minLevel: LogLevelEnum.INFO })],
})

@Injectable()
class OrdersService {
  private readonly logger = new Logger(OrdersService.name)

  constructor(@InjectEmitIo() private readonly emit: EmitIoStrategy) {}

  find(id: string) {
    // Nest's logger and the emitter both add { requestId, method, path } of the current request
    this.logger.log('order_requested', { id })
    this.emit.event('order_viewed', { id })
    return { id }
  }
}

@Controller('orders')
class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  // An unexpected error here would be reported once, with captureError()
  @Get(':id')
  find(@Param('id') id: string) {
    return this.orders.find(id)
  }
}

@Module({
  imports: [EmitIoModule.forRoot({ logger: emit })],
  controllers: [OrdersController],
  providers: [OrdersService],
})
class AppModule {}

const app = await NestFactory.create(AppModule, { bufferLogs: true })
app.useLogger(app.get(EmitIoLogger)) // Nest's own logs go through emit-io
app.enableShutdownHooks() // on SIGTERM the module awaits emit.close()
await app.listen(3000)
