import crypto from "crypto";

export interface OtpDeliveryResult {
  delivered: boolean;
  channel: "console" | "sms" | "whatsapp";
  providerRef: string;
}

export interface OtpProvider {
  sendOtp(phone: string, code: string, purpose: string): Promise<OtpDeliveryResult>;
}

export class ConsoleOtpProvider implements OtpProvider {
  async sendOtp(phone: string, code: string, purpose: string): Promise<OtpDeliveryResult> {
    const providerRef = `otp_${crypto.randomBytes(4).toString("hex")}`;
    console.log(`[OTP:${purpose}] Phone: ${phone} | Code: ${code} | Ref: ${providerRef}`);
    return { delivered: true, channel: "console", providerRef };
  }
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpCode(code: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(code).digest("hex");
}