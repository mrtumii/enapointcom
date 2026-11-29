// AES-128-CBC with zero padding and base64 output, as required by the Acrel
// IoT EMS document (section 1.3.2 and Appendix 3, Java AESUtils).
import crypto from 'node:crypto';

function checkKey(name, value) {
  if (Buffer.byteLength(value, 'utf8') !== 16) {
    throw new Error(`${name} must be exactly 16 bytes for AES-128 (got ${Buffer.byteLength(value, 'utf8')})`);
  }
}

export function zeroPad(buf, blockSize = 16) {
  const rem = buf.length % blockSize;
  if (rem === 0) return buf; // Java sample adds nothing when already aligned
  return Buffer.concat([buf, Buffer.alloc(blockSize - rem, 0)]);
}

export function encrypt(plaintext, key, iv) {
  checkKey('AES key', key);
  checkKey('AES IV', iv);
  const cipher = crypto.createCipheriv('aes-128-cbc', Buffer.from(key, 'utf8'), Buffer.from(iv, 'utf8'));
  cipher.setAutoPadding(false);
  const data = zeroPad(Buffer.from(plaintext, 'utf8'));
  return Buffer.concat([cipher.update(data), cipher.final()]).toString('base64');
}

export function decrypt(base64, key, iv) {
  checkKey('AES key', key);
  checkKey('AES IV', iv);
  const decipher = crypto.createDecipheriv('aes-128-cbc', Buffer.from(key, 'utf8'), Buffer.from(iv, 'utf8'));
  decipher.setAutoPadding(false);
  const out = Buffer.concat([decipher.update(Buffer.from(base64, 'base64')), decipher.final()]);
  let end = out.length;
  while (end > 0 && out[end - 1] === 0) end -= 1;
  return out.subarray(0, end).toString('utf8');
}

/** Build the `parameters` value for /auth_user/login. */
export function loginParameters(loginName, password, key, iv) {
  return encrypt(JSON.stringify({ LoginName: loginName, PassWord: password }), key, iv);
}
