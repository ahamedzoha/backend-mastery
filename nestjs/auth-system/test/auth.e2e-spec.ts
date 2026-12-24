import { createHmac, createPublicKey, verify } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, IsNull } from 'typeorm';
import { EmailToken } from '../src/auth/email-token.entity.js';
import { MailService } from '../src/mail/mail.service.js';
import { createTestApp } from './create-app.js';

// Catch outgoing emails instead of sending them, so tests can read the links.
const outbox: { to: string; subject: string; text: string }[] = [];
const fakeMail = {
  send: async (to: string, subject: string, text: string) => {
    outbox.push({ to, subject, text });
  },
};

let app: INestApplication;
beforeAll(async () => {
  app = await createTestApp((b) =>
    b.overrideProvider(MailService).useValue(fakeMail),
  );
});
afterAll(() => app.close());

const http = () => request(app.getHttpServer());
let seq = 0;
const newEmail = () => `user-${Date.now()}-${seq++}@example.com`;
const password = 'correct-horse-battery';

async function register(email = newEmail()) {
  const res = await http()
    .post('/auth/register')
    .send({ email, password, name: 'Tester' })
    .expect(201);
  return { email, ...res.body };
}

/** The token from the newest email to this address with this subject (waits for background sends). */
async function tokenFromEmail(to: string, subject: string) {
  await vi.waitFor(() => {
    if (!outbox.some((m) => m.to === to && m.subject.includes(subject))) {
      throw new Error('email not sent yet');
    }
  });
  const mail = outbox.findLast(
    (m) => m.to === to && m.subject.includes(subject),
  )!;
  return mail.text.match(/token=([A-Za-z0-9_-]+)/)![1];
}

const refresh = (refreshToken: string) =>
  http().post('/auth/refresh').send({ refreshToken });

describe('access tokens', () => {
  it('are signed with the key published at /.well-known/jwks.json, without its private half', async () => {
    const { accessToken } = await register();
    const { body } = await http().get('/.well-known/jwks.json').expect(200);
    expect(Object.keys(body.keys[0]).sort()).toEqual([
      'alg',
      'e',
      'kid',
      'kty',
      'n',
      'use',
    ]);

    const [head, payload, signature] = accessToken.split('.');
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toMatchObject(
      {
        alg: 'RS256',
        kid: body.keys[0].kid,
      },
    );
    const publicKey = createPublicKey({ key: body.keys[0], format: 'jwk' });
    expect(
      verify(
        'sha256',
        Buffer.from(`${head}.${payload}`),
        publicKey,
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
  });

  it("can't be forged by using the public key as an HS256 secret", async () => {
    const { user } = await register();
    const { body } = await http().get('/.well-known/jwks.json');
    const pem = createPublicKey({ key: body.keys[0], format: 'jwk' }).export({
      type: 'spki',
      format: 'pem',
    });
    const part = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: String(user.id), role: 'ADMIN', exp: 9999999999 })}`;
    const forged = `${unsigned}.${createHmac('sha256', pem).update(unsigned).digest('base64url')}`;
    const res = await http()
      .get('/admin/users')
      .set('authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });
});

describe('cross-origin requests', () => {
  it('are allowed only from CORS_ORIGINS', async () => {
    const from = (origin: string) =>
      http().get('/health').set('origin', origin);
    const allowed = await from('https://allowed.example');
    expect(allowed.headers['access-control-allow-origin']).toBe(
      'https://allowed.example',
    );
    const other = await from('https://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('refresh tokens', () => {
  it('a reused refresh token revokes its whole family', async () => {
    const { refreshToken: first } = await register();

    const rotated = await refresh(first).expect(200);
    const second = rotated.body.refreshToken;
    expect(second).not.toBe(first);

    // Reusing the old token means it was copied: the server revokes the session...
    const reused = await refresh(first).expect(401);
    expect(reused.body.error.code).toBe('INVALID_REFRESH_TOKEN');
    // ...so the newest token, valid a moment ago, stops working too.
    await refresh(second).expect(401);
  });
});

describe('email links', () => {
  it('opening a verification link changes nothing, confirming works once', async () => {
    const { email, accessToken } = await register();
    const token = await tokenFromEmail(email, 'Verify');

    // What a mail scanner does: GET the link. It gets a page, and the address stays unverified.
    const page = await http()
      .get('/auth/verify-email')
      .query({ token })
      .expect(200);
    expect(page.headers['content-type']).toContain('text/html');
    const me = await http()
      .get('/auth/me')
      .set('authorization', `Bearer ${accessToken}`);
    expect(me.body.emailVerifiedAt).toBeNull();

    const verified = await http()
      .post('/auth/verify-email')
      .send({ token })
      .expect(200);
    expect(verified.body.emailVerifiedAt).toEqual(expect.any(String));

    const again = await http()
      .post('/auth/verify-email')
      .send({ token })
      .expect(400);
    expect(again.body.error.code).toBe('INVALID_EMAIL_TOKEN');
  });

  it("the page's form verifies the address and answers with a page", async () => {
    const { email } = await register();
    const token = await tokenFromEmail(email, 'Verify');
    const res = await http()
      .post('/auth/verify-email')
      .type('form')
      .set('accept', 'text/html')
      .send({ token })
      .expect(200);
    expect(res.text).toContain('Email verified');
  });

  it('refuses a link token that could break out of the page', async () => {
    await http()
      .get('/auth/verify-email')
      .query({ token: '"><script>' })
      .expect(400);
  });

  it('several requests at once still leave only one live link', async () => {
    const { email, accessToken } = await register();
    await Promise.all(
      [1, 2, 3, 4].map(() =>
        http()
          .post('/auth/verify-email/resend')
          .set('authorization', `Bearer ${accessToken}`)
          .expect(204),
      ),
    );
    const tokens = outbox
      .filter((m) => m.to === email)
      .map((m) => m.text.match(/token=([A-Za-z0-9_-]+)/)![1]);
    expect(tokens).toHaveLength(5);
    const live = await app
      .get(DataSource)
      .getRepository(EmailToken)
      .countBy({ user: { email }, usedAt: IsNull() });
    expect(live).toBe(1);
  });

  it('limits how many emails one inbox can be sent, with or without an account', async () => {
    const { email } = await register();
    for (const address of [email, newEmail()]) {
      const forgot = () =>
        http().post('/auth/forgot-password').send({ email: address });
      for (let i = 0; i < 5; i++) expect((await forgot()).status).toBe(204);
      const blocked = await forgot();
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    }
  });

  it('a password reset token works once and ends every session', async () => {
    const { email, refreshToken } = await register();
    await http().post('/auth/forgot-password').send({ email }).expect(204);
    const token = await tokenFromEmail(email, 'Reset');

    await http()
      .post('/auth/reset-password')
      .send({ token, password: 'a-new-password' })
      .expect(204);
    const again = await http()
      .post('/auth/reset-password')
      .send({ token, password: 'another-password' })
      .expect(400);
    expect(again.body.error.code).toBe('INVALID_EMAIL_TOKEN');

    await refresh(refreshToken).expect(401);
    await http()
      .post('/auth/login')
      .send({ email, password: 'a-new-password' })
      .expect(200);
  });
});

describe('login rate limiting', () => {
  it('blocks the sixth failed attempt, even with the right password', async () => {
    const { email } = await register();
    const attempt = (pw: string) =>
      http().post('/auth/login').send({ email, password: pw });

    for (let i = 0; i < 5; i++) {
      expect((await attempt('wrong-password')).status).toBe(401);
    }
    const blocked = await attempt('wrong-password');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    expect((await attempt(password)).status).toBe(429);
  });
});
