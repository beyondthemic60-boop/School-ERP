/**
 * Payment gateway adapter. Uses Razorpay when keys are set; otherwise a built-in sandbox that
 * signs orders with the JWT secret so the full pay-and-confirm flow can be exercised in dev/tests.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { env } from './env';

export interface GatewayOrder {
  orderId: string;
  amountPaise: number;
  currency: 'INR';
  keyId: string;
  provider: 'razorpay' | 'sandbox';
}

const useRazorpay = () => !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
const secret = () => (useRazorpay() ? env.RAZORPAY_KEY_SECRET : env.JWT_SECRET);

export async function createOrder(amountRupees: number, receipt: string): Promise<GatewayOrder> {
  const amountPaise = Math.round(amountRupees * 100);
  if (useRazorpay()) {
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Basic ' + Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64'),
      },
      body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt }),
    });
    if (!res.ok) throw new Error(`Razorpay order failed: ${res.status}`);
    const o = (await res.json()) as { id: string };
    return { orderId: o.id, amountPaise, currency: 'INR', keyId: env.RAZORPAY_KEY_ID, provider: 'razorpay' };
  }
  return { orderId: `sandbox_order_${randomBytes(8).toString('hex')}`, amountPaise, currency: 'INR', keyId: 'sandbox', provider: 'sandbox' };
}

/** Razorpay signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret) */
export function signPayment(orderId: string, paymentId: string) {
  return createHmac('sha256', secret()).update(`${orderId}|${paymentId}`).digest('hex');
}

export function verifyPayment(orderId: string, paymentId: string, signature: string) {
  const expected = signPayment(orderId, paymentId);
  return expected.length === signature.length && createHmac('sha256', 'x').update(expected).digest('hex') === createHmac('sha256', 'x').update(signature).digest('hex');
}

/** Sandbox only: simulates the gateway's checkout returning a payment id and signature. */
export function sandboxCheckout(orderId: string) {
  if (useRazorpay()) throw new Error('Sandbox checkout is disabled when Razorpay keys are set');
  const gatewayPaymentId = `sandbox_pay_${randomBytes(6).toString('hex')}`;
  return { orderId, gatewayPaymentId, signature: signPayment(orderId, gatewayPaymentId) };
}
