// Hash de senha com scrypt do node:crypto (D3 da spec). Puro: sem banco, sem config.
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const N = 16384;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

function scrypt(plain: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(plain, salt, keyLength, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/** Formato: scrypt$N$r$p$<sal base64>$<hash base64>. */
export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await scrypt(plain, salt, KEY_LENGTH, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const cost = Number(n);
  const blockSize = Number(r);
  const parallel = Number(p);
  if (![cost, blockSize, parallel].every((v) => Number.isInteger(v) && v > 0)) return false;
  // Só aceita os parâmetros que este módulo gera: evita que um hash adulterado peça um custo absurdo.
  if (cost !== N || blockSize !== R || parallel !== P) return false;
  const salt = Buffer.from(saltB64 ?? '', 'base64');
  const expected = Buffer.from(hashB64 ?? '', 'base64');
  if (salt.length === 0 || expected.length === 0) return false;
  try {
    const key = await scrypt(plain, salt, expected.length, { N: cost, r: blockSize, p: parallel });
    return timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

/** Hash fixo (de uma senha que ninguém usa) para o login com e-mail inexistente gastar o mesmo tempo. */
export const DUMMY_HASH =
  'scrypt$16384$8$1$Y2F0cmFjYS1kdW1teS1zYWw=$' +
  Buffer.alloc(KEY_LENGTH, 0).toString('base64');
