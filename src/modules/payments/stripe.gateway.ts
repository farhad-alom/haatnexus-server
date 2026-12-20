import Stripe from "stripe";
import type { PaymentCurrency, PaymentDocument } from "./payments.model.js";
import type { OrderDocument } from "../orders/orders.model.js";

let stripeClient: Stripe | null = null;

// Stripe client key পাওয়া গেলেই তৈরি করা হয়।
function getStripeClient(): Stripe {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) {
    throw new Error("STRIPE_SECRET_KEY is not configured");
  }

  if (!stripeClient) {
    stripeClient = new Stripe(secretKey);
  }
  return stripeClient;
}

// listing-এর BDT amount সবসময় USD-তে রূপান্তর করে Stripe minor unit বের করা হয়।
export function getStripeChargeAmount(
  amountBdt: number,
): { currency: PaymentCurrency; amountMinor: number } {
  const configuredCurrency = (process.env.STRIPE_CURRENCY || "usd")
    .trim()
    .toLowerCase();
  if (configuredCurrency !== "usd") {
    throw new Error("STRIPE_CURRENCY must be USD");
  }

  const amountBdtMinor = Math.round(amountBdt * 100);
  if (
    !Number.isSafeInteger(amountBdtMinor) ||
    amountBdtMinor <= 0 ||
    Math.abs(amountBdt * 100 - amountBdtMinor) > 0.000001
  ) {
    throw new Error("The BDT order amount must have at most two decimal places");
  }

  const rateText = process.env.BDT_TO_USD_RATE?.trim();
  const rate = rateText ? Number(rateText) : Number.NaN;
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error("A positive BDT_TO_USD_RATE is required for USD charges");
  }

  const amountMinor = Math.round(amountBdtMinor * rate);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error("The converted charge amount is invalid");
  }

  if (amountMinor < 50) {
    throw new Error("The converted USD amount is below Stripe's minimum charge");
  }

  return { currency: "usd", amountMinor };
}

// order data দিয়ে Stripe Checkout session তৈরি করা হয়।
export async function createCheckoutSession(
  payment: PaymentDocument,
  order: OrderDocument,
): Promise<Stripe.Checkout.Session> {
  const serverUrl = (
    process.env.SERVER_URL ||
    `http://localhost:${process.env.PORT || "5000"}`
  ).replace(/\/+$/, "");
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );

  return getStripeClient().checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: payment.currency,
            unit_amount: payment.chargeAmountMinor,
            product_data: { name: order.listingSnapshot.title },
          },
          quantity: 1,
        },
      ],
      metadata: {
        orderId: order._id.toString(),
        transactionId: payment.transactionId,
      },
      client_reference_id: order._id.toString(),
      success_url: `${serverUrl}/api/payments/callback?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${serverUrl}/api/payments/callback?session_id={CHECKOUT_SESSION_ID}&cancelled=1`,
      payment_intent_data: {
        metadata: {
          orderId: order._id.toString(),
          transactionId: payment.transactionId,
        },
      },
      submit_type: "pay",
      custom_text: {
        submit: {
          message:
            "Your Stripe charge is in USD; the order keeps its original BDT amount.",
        },
      },
    },
    { idempotencyKey: payment.transactionId },
  );
}

// Stripe থেকে Checkout session server-side নেওয়া হয়।
export async function retrieveCheckoutSession(
  sessionId: string,
): Promise<Stripe.Checkout.Session> {
  return getStripeClient().checkout.sessions.retrieve(sessionId);
}

// unpaid খোলা session বন্ধ করা হয় যাতে সেটি পরে আর pay করা না যায়।
export async function expireCheckoutSession(
  sessionId: string,
): Promise<Stripe.Checkout.Session> {
  return getStripeClient().checkout.sessions.expire(sessionId);
}

// Stripe payment intent দিয়ে refund তৈরি করা হয়।
export async function refundStripePayment(
  paymentIntentId: string,
  transactionId: string,
): Promise<Stripe.Refund> {
  return getStripeClient().refunds.create(
    { payment_intent: paymentIntentId },
    { idempotencyKey: `refund-${transactionId}` },
  );
}

// Checkout session থেকে payment intent id বের করা হয়।
export function getPaymentIntentId(
  session: Stripe.Checkout.Session,
): string | null {
  if (typeof session.payment_intent === "string") {
    return session.payment_intent;
  }
  return session.payment_intent?.id || null;
}
