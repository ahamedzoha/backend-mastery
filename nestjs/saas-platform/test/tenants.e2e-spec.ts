import { DataSource, Repository } from 'typeorm';
import { Tenant } from '../src/auth/tenant.entity.js';
import { Product } from '../src/products/product.entity.js';
import { TenantDb } from '../src/products/tenant-db.js';
import { startPlatform, stopPlatform } from './harness.js';

let platform: Awaited<ReturnType<typeof startPlatform>>;
// The services' own database connections, taken out of the running apps.
let authDb: DataSource;
let productsDb: DataSource;
let products: Repository<Product>;
let tenantDb: TenantDb;

beforeAll(async () => {
  platform = await startPlatform();
  authDb = platform.auth.app.get(DataSource);
  productsDb = platform.products.app.get(DataSource);
  products = productsDb.getRepository(Product);
  tenantDb = platform.products.app.get(TenantDb);
});
afterAll(stopPlatform);

const desk = { name: 'Desk', priceCents: 12900 };

/** Two companies, each with one product. */
async function twoCompanies() {
  const { call, newCompany } = platform;
  const [acme, globex] = [await newCompany('Acme'), await newCompany('Globex')];
  const add = async (token: string) =>
    (await call('/products', { token, body: desk })).body;
  return {
    acme: { ...acme, product: await add(acme.token) },
    globex: { ...globex, product: await add(globex.token) },
  };
}

describe("one company can't reach another's products", () => {
  it('not in a list', async () => {
    const { acme, globex } = await twoCompanies();
    const list = await platform.call('/products', { token: acme.token });
    expect(list.body).toEqual([acme.product]);
    expect(globex.product.tenantId).not.toBe(acme.product.tenantId);
  });

  it("not by id: it looks exactly like an id that doesn't exist", async () => {
    const { acme, globex } = await twoCompanies();
    const { token } = acme;
    const theirs = await platform.call(`/products/${globex.product.id}`, {
      token,
    });
    const nothing = await platform.call('/products/2147483647', { token });
    expect(theirs.status).toBe(404);
    expect(theirs.body).toEqual(nothing.body);
  });

  it('not to delete it', async () => {
    const { acme, globex } = await twoCompanies();
    const path = `/products/${globex.product.id}`;
    const attempt = await platform.call(path, {
      token: acme.token,
      method: 'DELETE',
    });
    expect(attempt.status).toBe(404);
    expect((await platform.call(path, { token: globex.token })).status).toBe(
      200,
    );
  });

  it('not by naming another company when creating one', async () => {
    const { acme, globex } = await twoCompanies();
    const { body } = await platform.call('/products', {
      token: acme.token,
      body: { ...desk, tenantId: globex.user.tenantId },
    });
    expect(body.tenantId).toBe(acme.user.tenantId);
  });
});

describe('Postgres enforces it, even when the code gets it wrong', () => {
  it('a query that forgets its where still sees one company', async () => {
    const { acme } = await twoCompanies();
    const rows = await tenantDb.forTenant(acme.user.tenantId, (db) =>
      db.find(),
    );
    expect(rows.map((row) => row.id)).toEqual([acme.product.id]);
  });

  it('a query that names no company at all sees nothing', async () => {
    await twoCompanies();
    expect(await products.find()).toEqual([]);
  });

  it("a row can't be written into another company", async () => {
    const { acme, globex } = await twoCompanies();
    await expect(
      tenantDb.forTenant(acme.user.tenantId, (db) =>
        db.save({ ...desk, tenantId: globex.user.tenantId, createdBy: 1 }),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("the company doesn't stick to a reused connection", async () => {
    const { acme, globex } = await twoCompanies();
    // More requests at once than the pool has connections, so they get reused.
    const results = await Promise.all(
      Array.from({ length: 60 }, async (_, i) => {
        if (i % 3 === 0) return (await products.find()).length;
        const mine = i % 3 === 1 ? acme : globex;
        const rows = await tenantDb.forTenant(mine.user.tenantId, (db) =>
          db.find(),
        );
        return rows.length === 1 && rows[0].id === mine.product.id;
      }),
    );
    expect(results).toEqual(results.map((_, i) => (i % 3 === 0 ? 0 : true)));
  });

  it('every products table with a tenantId is protected', async () => {
    const unprotected = await productsDb.query(`
      SELECT c.relname FROM pg_class c
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenantId'
      WHERE c.relnamespace = 'products'::regnamespace AND c.relkind = 'r'
        AND NOT (c.relrowsecurity AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))`);
    expect(unprotected).toEqual([]);
  });

  it("a service can't read another service's tables", async () => {
    await expect(
      productsDb.query('SELECT * FROM "auth"."users"'),
    ).rejects.toThrow(/permission denied/);
    await expect(
      authDb.query('SELECT * FROM "products"."products"'),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('members', () => {
  it("join the owner's company and share its products", async () => {
    const { acme } = await twoCompanies();
    const { call, person } = platform;
    const bob = person('Bob');
    const added = await call('/auth/members', { token: acme.token, body: bob });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({
      role: 'MEMBER',
      tenantId: acme.user.tenantId,
    });
    expect(added.body).not.toHaveProperty('passwordHash');

    const login = await call('/auth/login', { body: bob });
    const token = login.body.accessToken;
    expect((await call('/products', { token })).body).toEqual([acme.product]);

    // But only the owner can add people.
    const attempt = await call('/auth/members', { token, body: person('Cy') });
    expect(attempt.status).toBe(403);
  });

  it('are listed per company', async () => {
    const { acme, globex } = await twoCompanies();
    const list = await platform.call('/auth/members', { token: acme.token });
    const ids = list.body.map((user: { id: number }) => user.id);
    expect(ids).toEqual([acme.user.id]);
    expect(ids).not.toContain(globex.user.id);
  });

  it("a taken email doesn't leave an empty company behind", async () => {
    const { call, person } = platform;
    const ada = { ...person('Ada'), company: crypto.randomUUID() };
    expect((await call('/auth/register', { body: ada })).status).toBe(201);
    expect((await call('/auth/register', { body: ada })).status).toBe(409);
    expect(
      await authDb.getRepository(Tenant).countBy({ name: ada.company }),
    ).toBe(1);
  });
});
