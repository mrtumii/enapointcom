// Asks Apple whether the App Store Connect key works and can see the app. It only reads, and never prints a secret.
import { createPrivateKey, sign } from 'node:crypto';

const BUNDLE = 'com.enapoint.app';
const API = process.env.ASC_API || 'https://api.appstoreconnect.apple.com'; // the test points this at a fake Apple
const clean = (v) => (v || '').replace(/[\s"]/g, '');
const stop = (message) => { console.log(`::error::${message}`); process.exit(1); };

// The same clean-up as check-secrets.sh: whole file, one line, or without its BEGIN and END lines.
const body = (process.env.ASC_PRIVATE_KEY || '').replace(/\\n/g, ' ').replace(/[^A-Za-z0-9+/=]/g, '')
  .replace('BEGINPRIVATEKEY', '').replace('ENDPRIVATEKEY', '');
const key = createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' });

const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const unsigned = `${part({ alg: 'ES256', kid: clean(process.env.ASC_KEY_ID), typ: 'JWT' })}.${part({
  iss: clean(process.env.ASC_ISSUER_ID), iat: now - 30, exp: now + 600, aud: 'appstoreconnect-v1',
})}`;
const token = `${unsigned}.${sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;

const res = await fetch(`${API}/v1/apps?filter[bundleId]=${BUNDLE}&fields[apps]=bundleId`, {
  headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000),
}).catch(() => stop('Could not reach Apple. Run this again later'));
const data = await res.json().catch(() => ({}));

if (res.status === 401) stop('Apple does not accept this key. ASC_KEY_ID, ASC_ISSUER_ID and ASC_PRIVATE_KEY must all belong to the same key: the Key ID is in the name of the .p8 file, AuthKey_<Key ID>.p8');
if (res.status === 403) stop(`Apple knows this key but refuses it (${data.errors?.[0]?.code || 'no reason given'}). Give the key Admin access, and look for an agreement waiting to be accepted in App Store Connect, under Business`);
if (!res.ok) stop(`Apple answered ${res.status}. Run this again later`);
if (!data.data?.some((app) => app.attributes?.bundleId === BUNDLE)) stop(`The key works, but this Apple account has no app with the bundle ID ${BUNDLE}. Create it in App Store Connect first`);
console.log('Apple accepts the key, and the app is there.');
