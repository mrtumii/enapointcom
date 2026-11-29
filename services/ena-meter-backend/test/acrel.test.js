import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { encrypt, decrypt, loginParameters } from '../src/acrel/crypto.js';
import { normalizeReading, normalizeEvent, parseAcrelTime } from '../src/acrel/normalize.js';
import { AcrelClient } from '../src/acrel/client.js';
import { silent } from './memoryRepo.js';

const KEY = '1234567890123456';

test('AES-128-CBC zero padding matches OpenSSL for the document example', () => {
  // Checked against: openssl enc -aes-128-cbc -nopad (input zero-padded to 48 bytes)
  assert.equal(loginParameters('admin', '12345678', KEY, KEY), 'N3hngRHHBDaYSDBAPMOmVpjJTBrkM7hVRVBIfXXuVc3JbsLNZuZsjfkHaxkdEKeK');
  assert.equal(decrypt(encrypt('héllo wörld', KEY, KEY), KEY, KEY), 'héllo wörld');
  assert.equal(decrypt(encrypt('exactly16bytes!!', KEY, KEY), KEY, KEY), 'exactly16bytes!!');
  assert.throws(() => encrypt('x', 'short', KEY), /16 bytes/);
});

test('normalizes the document realtime example, including createTime casing and double spaces', () => {
  const r = normalizeReading({
    Pa: 0, state: 'OFFLINE', Ua: 99.9, Ub: '100', meterSn: '12207013690001', meterNo: '12207013690004_12207013690001',
    P: 0, createTime: '2022-07-08  16:55:00', PF: 1, gatewaySn: '12207013690004', EPI: 0.9, source: 'REALTIME',
  }, '+08:00');
  assert.equal(r.meterNo, '12207013690004_12207013690001');
  assert.equal(r.state, 'OFFLINE');
  assert.equal(r.epi, 0.9);
  assert.equal(r.values.Ub, 100);
  assert.equal(r.ts.toISOString(), '2022-07-08T08:55:00.000Z');
  const r2 = normalizeReading({ gatewaySn: 'G', meterSn: '1', CreateTime: '2023-12-15 14:35:00', SwitchSta: '1' }, '+00:00');
  assert.equal(r2.meterNo, 'G_1');
  assert.equal(r2.relay, 'off');
  assert.equal(parseAcrelTime('nonsense'), null);
});

test('normalizes the document event example', () => {
  const ev = normalizeEvent({
    createTime: '2022-11-23 17:25:00', meterSn: 'T001032', gatewaySn: '70100001001',
    list: [{ code: 'UHIGH1', level: '1', message: { en_US: 'Overvoltage warning' }, origInfo: { settingValue: '110.0', currentValue: '242.00' } }],
  }, '+08:00');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].code, 'UHIGH1');
  assert.equal(ev[0].messageEn, 'Overvoltage warning');
  assert.equal(ev[0].meterNo, '70100001001_T001032');
});

function mockAcrel() {
  const state = { logins: 0, controls: [], expireNext: false };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/basic/prepayment/auth_user/login') {
        const params = new URLSearchParams(body).get('parameters');
        const creds = JSON.parse(decrypt(params, KEY, KEY));
        if (creds.LoginName !== 'admin' || creds.PassWord !== 'pw') return res.end(JSON.stringify({ success: '0', errorCode: '31001', errorMsg: 'User does not exist' }));
        state.logins += 1;
        return res.end(JSON.stringify({ success: '1', errorCode: '', errorMsg: '', data: { token: `tok${state.logins}` } }));
      }
      if (req.url === '/basic/prepayment/entry/home/control') {
        if (state.expireNext) { state.expireNext = false; return res.end(JSON.stringify({ success: '0', errorCode: '10005', errorMsg: 'TOKEN timeout' })); }
        if (req.headers.token !== `tok${state.logins}`) return res.end(JSON.stringify({ success: '0', errorCode: '10006', errorMsg: 'TOKEN error' }));
        state.controls.push(JSON.parse(body));
        return res.end(JSON.stringify({ success: '1', errorCode: '', errorMsg: '', data: null }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  return new Promise((resolve) => server.listen(0, () => resolve({ server, state, url: `http://127.0.0.1:${server.address().port}/basic/prepayment` })));
}

test('client logs in with AES parameters, sends control with token, and re-logs in on token timeout', async () => {
  const { server, state, url } = await mockAcrel();
  try {
    const c = new AcrelClient({ baseUrl: url, loginName: 'admin', password: 'pw', aesKey: KEY, aesIv: KEY, logger: silent });
    await c.setRelay('SYZ21110520007', '1', false);
    assert.deepEqual(state.controls[0], { gatewaySn: 'SYZ21110520007', meterSn: '1', method: 'FORCESWITCH', value: { ForceSwitch: 0 } });
    state.expireNext = true;
    await c.setRelay('SYZ21110520007', '1', true);
    assert.equal(state.logins, 2);
    assert.deepEqual(state.controls[1].value, { ForceSwitch: 1 });

    const sw = new AcrelClient({ baseUrl: url, loginName: 'admin', password: 'pw', aesKey: KEY, aesIv: KEY, switchMethod: 'SWITCH', logger: silent });
    await sw.setRelay('G', '2', true);
    assert.deepEqual(state.controls[2], { gatewaySn: 'G', meterSn: '2', method: 'SWITCH', value: { Switch: '1' } });

    const bad = new AcrelClient({ baseUrl: url, loginName: 'admin', password: 'wrong', aesKey: KEY, aesIv: KEY, logger: silent });
    await assert.rejects(bad.refresh('G', '1'), (e) => e.code === '31001');

    const dry = new AcrelClient({ baseUrl: url, loginName: 'admin', password: 'pw', aesKey: KEY, aesIv: KEY, enabled: false, logger: silent });
    assert.deepEqual(await dry.setRelay('G', '1', false), { dryRun: true });
  } finally {
    server.close();
  }
});
