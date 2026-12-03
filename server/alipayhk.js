import crypto from 'crypto';

const DEFAULT_GATEWAY = 'https://api-sea-global.alipayplus.com/gateway.do';

function normalizePem(raw, type) {
  let key = String(raw || '').trim().replace(/\\n/g, '\n');
  if (!key) return '';
  if (key.includes('BEGIN')) return key;
  const body = key.replace(/\s+/g, '');
  const lines = body.match(/.{1,64}/g) || [body];
  return `-----BEGIN ${type}-----\n${lines.join('\n')}\n-----END ${type}-----`;
}

export function alipayHkConfigured() {
  return !!(
    String(process.env.ALIPAYHK_PARTNER_ID || '').trim()
    && String(process.env.ALIPAYHK_PRIVATE_KEY || '').trim()
    && String(process.env.ALIPAYHK_PUBLIC_KEY || '').trim()
  );
}

function gatewayUrl() {
  return String(process.env.ALIPAYHK_GATEWAY || DEFAULT_GATEWAY).trim() || DEFAULT_GATEWAY;
}

function buildSignContent(params) {
  return Object.keys(params)
    .filter((k) => k !== 'sign' && k !== 'sign_type' && params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
}

export function signAlipayHkParams(params) {
  const privateKey = normalizePem(process.env.ALIPAYHK_PRIVATE_KEY, 'RSA PRIVATE KEY');
  if (!privateKey) throw new Error('尚未設定 ALIPAYHK_PRIVATE_KEY');
  const content = buildSignContent(params);
  const signType = String(params.sign_type || 'RSA2').toUpperCase();
  const signer = crypto.createSign(signType === 'RSA' ? 'RSA-SHA1' : 'RSA-SHA256');
  signer.update(content, 'utf8');
  signer.end();
  try {
    return signer.sign(privateKey, 'base64');
  } catch {
    const pkcs8 = normalizePem(process.env.ALIPAYHK_PRIVATE_KEY, 'PRIVATE KEY');
    const s2 = crypto.createSign(signType === 'RSA' ? 'RSA-SHA1' : 'RSA-SHA256');
    s2.update(content, 'utf8');
    s2.end();
    return s2.sign(pkcs8, 'base64');
  }
}

export function verifyAlipayHkParams(params) {
  const publicKey = normalizePem(process.env.ALIPAYHK_PUBLIC_KEY, 'PUBLIC KEY');
  if (!publicKey) return false;
  const sign = String(params.sign || '');
  const signType = String(params.sign_type || 'RSA2').toUpperCase();
  if (!sign) return false;
  const content = buildSignContent(params);
  const verifier = crypto.createVerify(signType === 'RSA' ? 'RSA-SHA1' : 'RSA-SHA256');
  verifier.update(content, 'utf8');
  verifier.end();
  try {
    return verifier.verify(publicKey, sign, 'base64');
  } catch {
    return false;
  }
}

export function buildAlipayHkCheckoutUrl({
  outTradeNo,
  amount,
  subject,
  notifyUrl,
  referUrl,
}) {
  if (!alipayHkConfigured()) throw new Error('尚未設定 AlipayHK（PARTNER／私鑰／公鑰）');
  const partner = String(process.env.ALIPAYHK_PARTNER_ID || '').trim();
  const fee = Number(amount);
  if (!Number.isFinite(fee) || fee < 0.01) throw new Error('AlipayHK 金額無效');
  const params = {
    service: 'create_forex_trade',
    partner,
    _input_charset: 'UTF-8',
    sign_type: 'RSA2',
    notify_url: String(notifyUrl || '').trim(),
    subject: String(subject || '店舖結賬').slice(0, 256),
    out_trade_no: String(outTradeNo).slice(0, 64),
    currency: 'HKD',
    total_fee: fee.toFixed(2),
    refer_url: String(referUrl || process.env.ALIPAYHK_REFER_URL || notifyUrl || '').trim(),
    product_code: 'NEW_WAP_OVERSEAS_SELLER',
    qr_pay_mode: '4',
    qrcode_width: String(process.env.ALIPAYHK_QR_WIDTH || '200'),
    payment_inst: 'ALIPAYHK',
  };
  const secondaryId = String(process.env.ALIPAYHK_SECONDARY_MERCHANT_ID || '').trim();
  if (secondaryId) {
    params.secondary_merchant_id = secondaryId;
    params.secondary_merchant_name = String(process.env.ALIPAYHK_SECONDARY_MERCHANT_NAME || 'Store').slice(0, 32);
    params.secondary_merchant_industry = String(process.env.ALIPAYHK_SECONDARY_MERCHANT_INDUSTRY || '5499').slice(0, 4);
  }
  if (!params.refer_url) throw new Error('尚未設定 ALIPAYHK_REFER_URL');
  params.sign = signAlipayHkParams(params);
  const q = new URLSearchParams();
  Object.keys(params).forEach((k) => q.set(k, params[k]));
  return `${gatewayUrl()}?${q.toString()}`;
}

export async function verifyAlipayHkNotifyId(notifyId) {
  const partner = String(process.env.ALIPAYHK_PARTNER_ID || '').trim();
  const id = String(notifyId || '').trim();
  if (!partner || !id) return false;
  try {
    const url = `${gatewayUrl()}?service=notify_verify&partner=${encodeURIComponent(partner)}&notify_id=${encodeURIComponent(id)}`;
    const res = await fetch(url, { method: 'GET' });
    const text = (await res.text()).trim().toLowerCase();
    return text === 'true';
  } catch {
    return false;
  }
}
