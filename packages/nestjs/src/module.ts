import {
  type DynamicModule,
  Inject,
  Module,
  type NestModule,
  type OnApplicationShutdown,
  type OnModuleInit,
  type Provider,
} from '@nestjs/common'
import { APP_INTERCEPTOR, HttpAdapterHost } from '@nestjs/core'
import { EmitIoInterceptor } from './interceptor.js'
import { EmitIoLogger } from './logger.js'
import { createRequestMiddleware } from './middleware.js'
import {
  type AnyEmitter,
  EMIT_IO,
  EMIT_IO_OPTIONS,
  type EmitIoModuleAsyncOptions,
  type EmitIoModuleOptions,
  type EmitIoModuleRootOptions,
} from './options.js'

@Module({})
export class EmitIoModule implements NestModule, OnModuleInit, OnApplicationShutdown {
  @Inject(EMIT_IO_OPTIONS) private readonly options!: EmitIoModuleOptions
  @Inject(HttpAdapterHost) private readonly adapterHost!: HttpAdapterHost

  static forRoot({ isGlobal, ...options }: EmitIoModuleRootOptions): DynamicModule {
    return EmitIoModule.create({ provide: EMIT_IO_OPTIONS, useValue: options }, isGlobal)
  }

  static forRootAsync({
    imports,
    inject = [],
    useFactory,
    isGlobal,
  }: EmitIoModuleAsyncOptions): DynamicModule {
    return {
      ...EmitIoModule.create({ provide: EMIT_IO_OPTIONS, inject, useFactory }, isGlobal),
      imports,
    }
  }

  private static create(optionsProvider: Provider, isGlobal = true): DynamicModule {
    return {
      module: EmitIoModule,
      global: isGlobal,
      providers: [
        optionsProvider,
        {
          provide: EMIT_IO,
          inject: [EMIT_IO_OPTIONS],
          useFactory: (options: EmitIoModuleOptions) => options.logger,
        },
        {
          provide: EmitIoLogger,
          inject: [EMIT_IO],
          useFactory: (logger: AnyEmitter) => new EmitIoLogger(logger),
        },
        { provide: APP_INTERCEPTOR, useClass: EmitIoInterceptor },
      ],
      // The options are exported for EmitIoInterceptor used through @UseInterceptors()
      exports: [EMIT_IO, EMIT_IO_OPTIONS, EmitIoLogger],
    }
  }

  /**
   * Mounts the middleware as app.use() does, but before any middleware of a module. forRoutes()
   * would leave out the paths outside the global prefix.
   */
  async configure(): Promise<void> {
    await this.adapterHost.httpAdapter.use(createRequestMiddleware(this.options))
  }

  onModuleInit(): void {
    this.options.logger.init()
  }

  async onApplicationShutdown(): Promise<void> {
    await this.options.logger.close()
  }
}
