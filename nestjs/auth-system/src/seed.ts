import { hashPassword } from './auth/passwords.js';
import dataSource from './data-source.js';
import { Role, User } from './users/user.entity.js';

await dataSource.initialize();
const users = dataSource.getRepository(User);

// Local dev admin. There is no API for creating admins, on purpose.
// Already verified, so it can use every route from the start. Safe to run more than once.
if (!(await users.existsBy({ email: 'admin@auth.test' }))) {
  await users.save(
    users.create({
      email: 'admin@auth.test',
      name: 'Admin',
      role: Role.ADMIN,
      emailVerifiedAt: new Date(),
      passwordHash: await hashPassword('admin-password'),
    }),
  );
}

console.log(`Seeded: ${await users.count()} users`);
await dataSource.destroy();
