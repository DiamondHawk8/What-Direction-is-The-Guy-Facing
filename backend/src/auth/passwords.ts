import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(argon2);
const hashVersion = 'argon2id-v1';
const saltLength = 16;
const tagLength = 32;

function passwordTag(password: string, salt: Buffer): Promise<Buffer> {
  return derive('argon2id', {
    message: password,
    nonce: salt,
    parallelism: 1,
    tagLength,
    memory: 19 * 1024,
    passes: 2,
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(saltLength);
  const tag = await passwordTag(password, salt);
  return [hashVersion, salt.toString('base64url'), tag.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, storedHash?: string): Promise<boolean> {
  const [version, storedSalt = '', storedTag = ''] = storedHash?.split('$') ?? [];
  const salt = Buffer.from(storedSalt, 'base64url');
  const tag = Buffer.from(storedTag, 'base64url');
  const validHash = version === hashVersion && salt.length === saltLength && tag.length === tagLength;

  // An unknown login still pays the same password hashing cost.
  const actual = await passwordTag(password, validHash ? salt : Buffer.alloc(saltLength));
  return validHash && timingSafeEqual(actual, tag);
}
