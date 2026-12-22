// Client for Acrel remote control (document section 1.3):
//   POST {base}/auth_user/login   form: params=<AES(base64) of {"LoginName","PassWord"}>
//     The document calls the field "parameters"; iot.acrel-eem.com refuses that and wants
//     "params" (checked 2026-12-22), so both are sent.
//   POST {base}/entry/home/control  header token: <token>, JSON {gatewaySn, meterSn, method, value}
import { loginParameters } from './crypto.js';

const TOKEN_ERRORS = new Set(['10004', '10005', '10006']); // does not exist / timeout / error

export class AcrelError extends Error {
  constructor(code, message, data) {
    super(`Acrel ${code || 'error'}: ${message || 'request failed'}`);
    this.code = code;
    this.data = data;
  }
}

export class AcrelClient {
  constructor({ baseUrl, loginName, password, aesKey, aesIv, switchMethod = 'FORCESWITCH', enabled = true, fetchImpl = fetch, logger = console }) {
    this.baseUrl = baseUrl;
    this.loginName = loginName;
    this.password = password;
    this.aesKey = aesKey;
    this.aesIv = aesIv;
    this.switchMethod = switchMethod;
    this.enabled = enabled;
    this.fetch = fetchImpl;
    this.log = logger;
    this.token = null;
    this.loggingIn = null;
  }

  async #post(path, { form, json, token }) {
    const headers = {};
    let body;
    if (form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    }
    if (token) headers.token = token;
    const res = await this.fetch(`${this.baseUrl}${path}`, { method: 'POST', headers, body, signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new AcrelError(String(res.status), `non-JSON response: ${text.slice(0, 200)}`); }
    if (String(data.success) !== '1') throw new AcrelError(String(data.errorCode || res.status), data.errorMsg, data.data);
    return data.data;
  }

  async login() {
    if (this.loggingIn) return this.loggingIn;
    this.loggingIn = (async () => {
      const parameters = loginParameters(this.loginName, this.password, this.aesKey, this.aesIv);
      const data = await this.#post('/auth_user/login', { form: { params: parameters, parameters } });
      if (!data?.token) throw new AcrelError('NO_TOKEN', 'login returned no token');
      this.token = data.token;
      return this.token;
    })();
    try { return await this.loggingIn; } finally { this.loggingIn = null; }
  }

  /** Send a control command. Logs in first, and once more if the token has expired. */
  async control(gatewaySn, meterSn, method, value = {}) {
    const payload = { gatewaySn, meterSn, method, value };
    if (!this.enabled) {
      this.log.info?.(`[acrel] control disabled, would send ${JSON.stringify(payload)}`);
      return { dryRun: true };
    }
    if (!this.token) await this.login();
    try {
      return await this.#post('/entry/home/control', { json: payload, token: this.token });
    } catch (err) {
      if (err instanceof AcrelError && TOKEN_ERRORS.has(err.code)) {
        await this.login();
        return this.#post('/entry/home/control', { json: payload, token: this.token });
      }
      throw err;
    }
  }

  refresh(gatewaySn, meterSn) {
    return this.control(gatewaySn, meterSn, 'REFRESH', {});
  }

  /** on=true closes the relay (power on); on=false opens it (power off). Appendix 2. */
  setRelay(gatewaySn, meterSn, on) {
    if (this.switchMethod === 'SWITCH') {
      return this.control(gatewaySn, meterSn, 'SWITCH', { Switch: on ? '1' : '0' });
    }
    return this.control(gatewaySn, meterSn, 'FORCESWITCH', { ForceSwitch: on ? 1 : 0 });
  }
}
