import { describe, expect, it } from 'vitest';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';

describe('fundação', () => {
  it('a app responde /health com o banco de pé', async () => {
    const res = await fetch(`${APP_URL}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
