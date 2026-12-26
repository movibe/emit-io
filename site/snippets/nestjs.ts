// #region show
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { EmitIoLogger, EmitIoModule } from 'emit-io-nestjs'
import { emit } from './setup'

@Module({ imports: [EmitIoModule.forRoot({ logger: emit })] })
class AppModule {}

const app = await NestFactory.create(AppModule, {
  bufferLogs: true,
})
app.useLogger(app.get(EmitIoLogger))
await app.listen(3000)
// #endregion
