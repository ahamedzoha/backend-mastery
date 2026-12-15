import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ChatModule } from './chat/chat.module.js';
import { dataSourceOptions } from './data-source.js';

@Module({
  imports: [TypeOrmModule.forRoot(dataSourceOptions), ChatModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
