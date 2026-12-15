import dataSource from './data-source.js';
import { Room } from './chat/room.entity.js';

await dataSource.initialize();
const rooms = dataSource.getRepository(Room);

// Two rooms to start with. Safe to run more than once.
for (const name of ['general', 'random']) {
  await rooms.upsert({ name }, ['name']);
}
console.log(`Seeded: ${await rooms.count()} rooms`);
await dataSource.destroy();
