import { randomBytes } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { LIMITS } from '../constants';
import { sha256 } from '../utils/crypto';

const ISSUER = 'Connectly';

const totpFor = (secretBase32: string, label: string) =>
  new OTPAuth.TOTP({
    issuer: ISSUER,
    label,
    algorithm: 'SHA1', // the default every authenticator app supports
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

export async function generateTotpSetup(accountLabel: string) {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = totpFor(secret.base32, accountLabel);
  const otpauthUrl = totp.toString();
  return {
    secretBase32: secret.base32,
    otpauthUrl,
    qrDataUrl: await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 240 }),
  };
}

/** Accepts the current code plus one 30s step either side to tolerate clock drift. */
export function verifyTotp(secretBase32: string, token: string, accountLabel = 'user'): boolean {
  return totpFor(secretBase32, accountLabel).validate({ token, window: 1 }) !== null;
}

const normalizeRecoveryCode = (code: string) => code.toLowerCase().replace(/[^a-f0-9]/g, '');

export const hashRecoveryCode = (code: string): string => sha256(normalizeRecoveryCode(code));

/** Plain codes are shown to the user exactly once; only hashes are stored. */
export function generateRecoveryCodes(): { plain: string[]; hashes: string[] } {
  const plain = Array.from({ length: LIMITS.MAX_RECOVERY_CODES }, () => {
    const hex = randomBytes(6).toString('hex');
    return `${hex.slice(0, 6)}-${hex.slice(6)}`;
  });
  return { plain, hashes: plain.map(hashRecoveryCode) };
}
