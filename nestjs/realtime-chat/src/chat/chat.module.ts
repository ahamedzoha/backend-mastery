import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { ChatGateway } from './chat.gateway.js';
import { Message } from './message.entity.js';
import { PresenceService } from './presence.service.js';
import { Room } from './room.entity.js';
import { RoomsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Room, Message]), AuthModule],
  controllers: [RoomsController],
  // One PresenceService instance (providers are singletons), shared by the gateway and the REST list.
  providers: [ChatGateway, RoomsService, PresenceService],
})
export class ChatModule {}
