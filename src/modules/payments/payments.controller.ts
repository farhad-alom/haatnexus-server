import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import type Stripe from "stripe";
import { createNotification } from "../notifications/notifications.service.js";
import { getOrderById } from "../orders/orders.service.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { sendEmail } from "../../utils/sendEmail.js";
import { usersCollection } from "../users/users.model.js";
import type {
  PaymentDocument,
  PaymentGatewayResponse,
  PaymentMethod,
} from "./payments.model.js";
import {
  acquireRiskActionLock,
  findPaymentByTransactionId,
  findPaymentForSession,
  confirmOrderForPayment,
  getCheckoutQuoteSource,
  getAllPayments,
  getPaymentByOrder,
  getPaymentReceiptData,
  getPaymentsByBuyer,
  getPaymentsBySeller,
  getRiskFlaggedPaymentByOrder,
  markOrderRefunded,
  markPaymentFailed,
  markPaymentFulfilled,
  markPaymentPaid,
  markPaymentRefunded,
  markPaymentRefundRequired,
  markListingSold,
  markSslcommerzPaymentPaid,
  markSslcommerzPaymentRefunded,
  markSslcommerzPaymentRiskFlag,
  prepareCheckout,
  reactivateListing,
  releaseRiskActionLock,
  saveCheckoutSession,
  saveSslcommerzRefundPending,
  saveSslcommerzSession,
} from "./payments.service.js";
import { createPaymentReceiptPdf } from "./payments.receipt.js";
import {
  createCheckoutSession,
  expireCheckoutSession,
  getPaymentIntentId,
  getStripeChargeAmount,
  refundStripePayment,
  retrieveCheckoutSession,
} from "./stripe.gateway.js";
import {
  createSslcommerzSession,
  getSslcommerzChargeAmount,
  getSslcommerzRefundStatus,
  querySslcommerzByTranId,
  refundSslcommerzPayment,
  validateSslcommerzTransaction,
  type SslcommerzValidationResult,
} from "./sslcommerz.gateway.js";

// body object কি না যাচাই করা হয়।
function getBody(body: unknown): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  return body as Record<string, unknown>;
}

// web success ও cancel page-এর নির্দিষ্ট redirect তৈরি করা হয়।
function redirectToCheckoutResult(
  res: Response,
  orderId: string | null,
  result: "success" | "cancel",
  reason?: string,
) {
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
  const redirectUrl = new URL(
    result === "success" ? "/payment/success" : "/payment/cancel",
    clientUrl,
  );
  if (orderId) {
    redirectUrl.searchParams.set("orderId", orderId);
  }
  if (reason) {
    redirectUrl.searchParams.set("reason", reason);
  }
  return res.redirect(303, redirectUrl.toString());
}

// listing price দিয়ে Stripe-এর authoritative USD quote ফেরত দেওয়া হয়।
export async function handleGetCheckoutQuote(req: Request, res: Response) {
  const listingId = req.query.listingId;
  if (typeof listingId !== "string" || !ObjectId.isValid(listingId)) {
    return sendResponse(res, 400, false, "A valid listingId is required");
  }

  try {
    const source = await getCheckoutQuoteSource(listingId, req.user!.id);
    if (source.kind === "not-found") {
      return sendResponse(res, 404, false, "Listing not found");
    }
    if (source.kind === "unavailable") {
      return sendResponse(res, 409, false, "Listing is no longer available");
    }
    if (source.kind === "forbidden") {
      return sendResponse(res, 403, false, "You cannot buy your own listing");
    }

    try {
      const charge = getStripeChargeAmount(source.amountBdt);
      return sendResponse(res, 200, true, "USD payment quote retrieved", {
        currency: charge.currency,
        amountMinor: charge.amountMinor,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Invalid payment configuration";
      return sendResponse(res, 500, false, message);
    }
  } catch (error) {
    console.error("Get checkout quote failed:", error);
    return sendResponse(res, 500, false, "Failed to get checkout quote");
  }
}

// checkout preparation-এর error-গুলো API status-এ রূপান্তর করা হয়।
function sendCheckoutPreparationError(
  res: Response,
  kind: string,
) {
  if (kind === "not-found") {
    return sendResponse(res, 404, false, "Order not found");
  }
  if (kind === "forbidden") {
    return sendResponse(res, 403, false, "Forbidden: This order belongs to another buyer");
  }
  if (kind === "already-paid") {
    return sendResponse(res, 409, false, "This order already has a paid payment");
  }
  if (kind === "listing-unavailable") {
    return sendResponse(res, 409, false, "Listing is no longer available");
  }
  return sendResponse(res, 409, false, "Order is not waiting for payment");
}

// paid Stripe session-এর metadata ও amount আমাদের record-এর সঙ্গে মেলানো হয়।
function isSessionValid(
  session: Stripe.Checkout.Session,
  payment: PaymentDocument,
): boolean {
  return (
    session.mode === "payment" &&
    session.currency === payment.currency &&
    session.amount_total === payment.chargeAmountMinor &&
    session.metadata?.orderId === payment.orderId.toString() &&
    session.metadata?.transactionId === payment.transactionId &&
    session.payment_status === "paid"
  );
}

// SSLCommerz validation response-এ status, tran_id, currency_type এবং numeric amount মেলানো হয়।
function isSslcommerzValidationValid(
  result: SslcommerzValidationResult,
  payment: PaymentDocument,
): boolean {
  const status = String(result.status || "").toUpperCase();
  const currencyType = String(result.currency_type || "").toUpperCase();
  const validatedAmount = Number(result.amount);
  const validatedMinor = Math.round(validatedAmount * 100);

  return (
    (status === "VALID" || status === "VALIDATED") &&
    result.tran_id === payment.transactionId &&
    currencyType === "BDT" &&
    Number.isFinite(validatedAmount) &&
    validatedMinor === payment.chargeAmountMinor
  );
}

// SSLCommerz risk_level 1 কি না যাচাই করা হয়।
function isSslcommerzHighRisk(result: SslcommerzValidationResult): boolean {
  return Number(result.risk_level) === 1;
}

// Stripe refund গ্রহণের পর payment ও order-এ refund status লেখা হয়।
async function refundPaidSession(
  payment: PaymentDocument,
  paymentIntentId: string,
  orderMode: "always" | "if-unpaid",
) {
  await markPaymentRefundRequired(payment._id, paymentIntentId, orderMode);
  const refund = await refundStripePayment(
    paymentIntentId,
    payment.transactionId,
  );
  await markOrderRefunded(payment.orderId, orderMode === "if-unpaid");
  await markPaymentRefunded(payment._id, refund.id, refund.status || "pending");
}

// SSLCommerz auto-refund প্রয়োজন হলে চেষ্টা করে; confirm হলেই refunded করা হয়।
async function autoRefundSslcommerz(
  payment: PaymentDocument,
  bankTranId: string,
  orderMode: "always" | "if-unpaid",
) {
  const refeId = `RF${randomBytes(10).toString("hex").toUpperCase()}`;
  const refundResult = await refundSslcommerzPayment(
    bankTranId,
    payment.amount,
    "Automatic refund: order could not be fulfilled",
    refeId,
  );
  const refundStatus = String(refundResult.status || "").toLowerCase();
  const refundRefId = refundResult.refund_ref_id || refeId;

  if (
    refundResult.APIConnect === "DONE" &&
    (refundStatus === "success" || refundStatus === "refunded")
  ) {
    await markOrderRefunded(payment.orderId, orderMode === "if-unpaid");
    await markSslcommerzPaymentRefunded(payment._id, refundRefId, refundStatus);
  } else {
    await saveSslcommerzRefundPending(
      payment._id,
      refundRefId,
      refundStatus || "processing",
    );
  }
}

// Stripe ও SSLCommerz দুটোর paid order fulfill, notification ও email পাঠানোর shared helper।
async function fulfillPaidOrder(
  payment: PaymentDocument,
  triggerAutoRefund: (orderMode: "always" | "if-unpaid") => Promise<void>,
): Promise<"success" | "order-no-longer-payable" | "order-not-found" | "listing-already-sold"> {
  const orderConfirmed = await confirmOrderForPayment(
    payment.orderId,
    payment.amount,
  );
  if (!orderConfirmed) {
    await triggerAutoRefund("if-unpaid");
    return "order-no-longer-payable";
  }

  const paidOrder = await getOrderById(payment.orderId.toString());
  if (!paidOrder) {
    await triggerAutoRefund("if-unpaid");
    return "order-not-found";
  }

  const listingStatus = await markListingSold(
    paidOrder.listingId,
    paidOrder._id,
  );
  if (listingStatus === "unavailable") {
    await triggerAutoRefund("always");
    return "listing-already-sold";
  }

  const newlyFulfilled = await markPaymentFulfilled(payment._id);
  if (newlyFulfilled) {
    const gatewayName = payment.method === "sslcommerz" ? "SSLCommerz" : "Stripe";
    const chargeLine =
      payment.currency === "usd"
        ? `<p>Amount charged by ${gatewayName}: USD ${(payment.chargeAmountMinor / 100).toFixed(2)}</p>`
        : `<p>Amount charged via ${gatewayName}: BDT ${(payment.chargeAmountMinor / 100).toFixed(2)}</p>`;

    await createNotification(
      paidOrder.buyerId,
      `Payment successful for "${paidOrder.listingSnapshot.title}"`,
      `/dashboard/user/orders/${paidOrder._id.toString()}`,
    );
    await createNotification(
      paidOrder.sellerId,
      `New order placed for "${paidOrder.listingSnapshot.title}"`,
      `/dashboard/seller/sales`,
    );

    // payment-এর পরে buyer-কে gateway ও currency সহ email পাঠানো হয়।
    try {
      const buyer = await usersCollection.findOne(
        { _id: paidOrder.buyerId },
        { projection: { email: 1 } },
      );
      if (buyer?.email) {
        await sendEmail(
          buyer.email,
          "Your HaatNexus payment was successful",
          `<p>Your HaatNexus payment was successful via ${gatewayName}.</p><p>Order amount: BDT ${paidOrder.amount.toFixed(2)}</p>${chargeLine}<p>Transaction: ${payment.transactionId}</p>`,
        );
      }
    } catch {
      console.error("Buyer payment email could not be prepared");
    }

    // seller-কে নতুন paid order-এর সংক্ষিপ্ত তথ্য পাঠানো হয়।
    try {
      const seller = await usersCollection.findOne(
        { _id: paidOrder.sellerId },
        { projection: { email: 1 } },
      );
      if (seller?.email) {
        await sendEmail(
          seller.email,
          "You received a new HaatNexus order",
          `<p>A new paid order was placed on HaatNexus via ${gatewayName}.</p><p>Order amount: BDT ${paidOrder.amount.toFixed(2)}</p>${chargeLine}<p>Order: ${paidOrder._id.toString()}</p>`,
        );
      }
    } catch {
      console.error("Seller order email could not be prepared");
    }
  }

  return "success";
}

// existing pending Stripe session safely বন্ধ করা হয়; expire না হলে error ফেরত দেয়।
async function closePendingStripePayment(
  payment: PaymentDocument,
): Promise<{ kind: "closed" } | { kind: "already-paid" } | { kind: "error"; message: string }> {
  const sessionId = payment.gatewayResponse.stripeSessionId;
  if (!sessionId) {
    await markPaymentFailed(payment._id, payment.gatewayResponse);
    return { kind: "closed" };
  }

  let currentSession: Stripe.Checkout.Session;
  try {
    currentSession = await retrieveCheckoutSession(sessionId);
  } catch {
    return {
      kind: "error",
      message: "Could not verify the previous Stripe session. Please try again.",
    };
  }

  if (currentSession.payment_status === "paid") {
    return { kind: "already-paid" };
  }

  if (currentSession.status === "open") {
    try {
      const expired = await expireCheckoutSession(sessionId);
      if (expired.payment_status === "paid") {
        return { kind: "already-paid" };
      }
      if (expired.status === "open") {
        return {
          kind: "error",
          message: "Previous Stripe checkout session could not be expired.",
        };
      }
    } catch {
      return {
        kind: "error",
        message: "Previous Stripe checkout session could not be expired.",
      };
    }
  }

  await markPaymentFailed(payment._id, {
    stripeSessionId: currentSession.id,
  });
  return { kind: "closed" };
}

// existing pending SSLCommerz payment query করে paid না হলে failed করা হয়।
async function closePendingSslcommerzPayment(
  payment: PaymentDocument,
): Promise<{ kind: "closed" } | { kind: "already-paid" } | { kind: "error"; message: string }> {
  try {
    const queryResult = await querySslcommerzByTranId(payment.transactionId);
    const elements = Array.isArray(queryResult.element)
      ? queryResult.element
      : [];
    const hasPaid = elements.some((item) => {
      const status = String(item.status || "").toUpperCase();
      return status === "VALID" || status === "VALIDATED";
    });
    if (hasPaid) {
      return { kind: "already-paid" };
    }
  } catch {
    return {
      kind: "error",
      message: "Could not verify the previous SSLCommerz payment. Please try again.",
    };
  }

  await markPaymentFailed(payment._id, payment.gatewayResponse);
  return { kind: "closed" };
}

// logged-in buyer-এর database order দিয়ে Stripe বা SSLCommerz checkout শুরু করা হয়।
export async function handleCreateCheckout(req: Request, res: Response) {
  const body = getBody(req.body);
  if (
    !body ||
    Object.keys(body).some((key) => key !== "orderId" && key !== "method") ||
    typeof body.orderId !== "string" ||
    !ObjectId.isValid(body.orderId)
  ) {
    return sendResponse(res, 400, false, "A valid orderId is required");
  }

  const rawMethod = body.method === undefined ? "stripe" : body.method;
  if (rawMethod !== "stripe" && rawMethod !== "sslcommerz") {
    return sendResponse(res, 400, false, "Invalid payment method");
  }
  const method: PaymentMethod = rawMethod;

  try {
    const order = await getOrderById(body.orderId);
    if (!order) {
      return sendResponse(res, 404, false, "Order not found");
    }
    if (order.buyerId.toString() !== req.user!.id) {
      return sendResponse(res, 403, false, "Forbidden: This order belongs to another buyer");
    }

    let charge: { currency: "usd" | "bdt"; amountMinor: number };
    try {
      charge =
        method === "sslcommerz"
          ? getSslcommerzChargeAmount(order.amount)
          : getStripeChargeAmount(order.amount);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Invalid payment configuration";
      const status = method === "sslcommerz" ? 400 : 500;
      return sendResponse(res, status, false, message);
    }

    let preparation = await prepareCheckout(
      body.orderId,
      req.user!.id,
      order.amount,
      charge.currency,
      charge.amountMinor,
      method,
    );
    if (preparation.kind !== "ready") {
      return sendCheckoutPreparationError(res, preparation.kind);
    }

    let payment = preparation.payment;

    // risk_level=1 এর কারণে payment manual review-তে থাকলে buyer আর নতুন payment শুরু করতে পারবে না।
    if (payment.gatewayResponse.sslcommerzRiskLevel === 1) {
      return sendResponse(
        res,
        409,
        false,
        "This order has a payment under manual security review and cannot be retried",
      );
    }

    const existingMethod: PaymentMethod = payment.method || "stripe";

    // অন্য gateway-এর pending payment থাকলে নিরাপদভাবে বন্ধ করে নতুন payment তৈরি করা হয়।
    if (existingMethod !== method) {
      const closed =
        existingMethod === "stripe"
          ? await closePendingStripePayment(payment)
          : await closePendingSslcommerzPayment(payment);
      if (closed.kind === "already-paid") {
        return sendResponse(
          res,
          409,
          false,
          "Payment is complete and its confirmation is processing",
        );
      }
      if (closed.kind === "error") {
        return sendResponse(res, 409, false, closed.message);
      }

      preparation = await prepareCheckout(
        body.orderId,
        req.user!.id,
        order.amount,
        charge.currency,
        charge.amountMinor,
        method,
      );
      if (preparation.kind !== "ready") {
        return sendCheckoutPreparationError(res, preparation.kind);
      }
      payment = preparation.payment;
    }

    if (method === "sslcommerz") {
      // আগে থেকে pending SSLCommerz payment থাকলে পুরনোটি বন্ধ করে নতুন tran_id নেওয়া হয়।
      if (payment.gatewayResponse.sslcommerzSessionKey) {
        const closed = await closePendingSslcommerzPayment(payment);
        if (closed.kind === "already-paid") {
          return sendResponse(
            res,
            409,
            false,
            "Payment is complete and its confirmation is processing",
          );
        }
        if (closed.kind === "error") {
          return sendResponse(res, 409, false, closed.message);
        }

        preparation = await prepareCheckout(
          body.orderId,
          req.user!.id,
          order.amount,
          charge.currency,
          charge.amountMinor,
          "sslcommerz",
        );
        if (preparation.kind !== "ready") {
          return sendCheckoutPreparationError(res, preparation.kind);
        }
        payment = preparation.payment;
      }

      const buyer = await usersCollection.findOne(
        { _id: order.buyerId },
        { projection: { name: 1, email: 1 } },
      );

      let sslSession: { gatewayPageUrl: string; sessionKey: string };
      try {
        sslSession = await createSslcommerzSession(payment, preparation.order, {
          name: order.shippingAddress.name || buyer?.name || "Buyer",
          email: buyer?.email || "customer@haatnexus.com",
          phone: order.shippingAddress.phone,
          address: order.shippingAddress.address,
          city: order.shippingAddress.city,
        });
      } catch (error) {
        await markPaymentFailed(payment._id, payment.gatewayResponse);
        const message =
          error instanceof Error
            ? error.message
            : "Could not start SSLCommerz checkout";
        console.error("SSLCommerz session creation failed");
        return sendResponse(res, 502, false, message);
      }

      const saved = await saveSslcommerzSession(payment._id, sslSession.sessionKey);
      if (!saved) {
        return sendResponse(res, 409, false, "Payment is no longer pending");
      }

      return sendResponse(res, 201, true, "SSLCommerz checkout session created", {
        url: sslSession.gatewayPageUrl,
        orderId: order._id,
        transactionId: payment.transactionId,
        method: "sslcommerz",
        currency: "bdt",
        amountMinor: payment.chargeAmountMinor,
      });
    }

    // Stripe checkout session reuse / create
    if (payment.gatewayResponse.stripeSessionId) {
      const currentSession = await retrieveCheckoutSession(
        payment.gatewayResponse.stripeSessionId,
      );
      if (
        currentSession.status === "open" &&
        currentSession.payment_status === "unpaid" &&
        currentSession.url
      ) {
        return sendResponse(res, 200, true, "Existing checkout session reused", {
          url: currentSession.url,
          orderId: order._id,
          transactionId: payment.transactionId,
          method: "stripe",
          currency: payment.currency,
          amountMinor: payment.chargeAmountMinor,
        });
      }

      if (currentSession.payment_status === "paid") {
        return sendResponse(
          res,
          409,
          false,
          "Payment is complete and its confirmation is processing",
        );
      }

      await markPaymentFailed(payment._id, {
        stripeSessionId: currentSession.id,
      });
      preparation = await prepareCheckout(
        body.orderId,
        req.user!.id,
        order.amount,
        charge.currency,
        charge.amountMinor,
        "stripe",
      );
      if (preparation.kind !== "ready") {
        return sendCheckoutPreparationError(res, preparation.kind);
      }
      payment = preparation.payment;
    }

    let session: Stripe.Checkout.Session;
    try {
      session = await createCheckoutSession(payment, preparation.order);
    } catch {
      await markPaymentFailed(payment._id, payment.gatewayResponse);
      console.error("Stripe Checkout session creation failed");
      return sendResponse(res, 502, false, "Could not start Stripe Checkout");
    }

    if (!session.url) {
      await markPaymentFailed(payment._id, { stripeSessionId: session.id });
      return sendResponse(res, 502, false, "Stripe did not return a checkout URL");
    }

    const saved = await saveCheckoutSession(payment._id, session.id);
    if (!saved) {
      return sendResponse(res, 409, false, "Payment is no longer pending");
    }

    return sendResponse(res, 201, true, "Stripe Checkout session created", {
      url: session.url,
      orderId: order._id,
      transactionId: payment.transactionId,
      method: "stripe",
      currency: payment.currency,
      amountMinor: payment.chargeAmountMinor,
    });
  } catch {
    console.error("Create payment checkout failed");
    return sendResponse(res, 500, false, "Failed to create payment checkout");
  }
}

// Stripe callback session server-side যাচাই করে order/payment/listing update করা হয়।
export async function handlePaymentCallback(req: Request, res: Response) {
  const sessionId = req.query.session_id;
  if (typeof sessionId !== "string" || !sessionId.trim()) {
    return redirectToCheckoutResult(res, null, "cancel", "invalid-session");
  }

  try {
    let session = await retrieveCheckoutSession(sessionId);
    const transactionId = session.metadata?.transactionId;
    let payment = await findPaymentForSession(session.id, transactionId);
    if (
      !payment ||
      (payment.gatewayResponse.stripeSessionId &&
        payment.gatewayResponse.stripeSessionId !== session.id) ||
      session.metadata?.orderId !== payment.orderId.toString() ||
      session.metadata?.transactionId !== payment.transactionId
    ) {
      return redirectToCheckoutResult(res, null, "cancel", "payment-not-found");
    }

    if (payment.status === "refunded") {
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "refunded",
      );
    }
    if (
      payment.status === "paid" &&
      payment.gatewayResponse.fulfillmentStatus === "complete" &&
      !payment.gatewayResponse.refundRequired
    ) {
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "success",
      );
    }

    if (session.payment_status !== "paid") {
      if (session.status === "open") {
        try {
          session = await expireCheckoutSession(session.id);
        } catch {
          session = await retrieveCheckoutSession(session.id);
        }
      }

      if (session.payment_status !== "paid") {
        const gatewayResponse: PaymentGatewayResponse = {
          stripeSessionId: session.id,
        };
        await markPaymentFailed(payment._id, gatewayResponse);
        return redirectToCheckoutResult(
          res,
          payment.orderId.toString(),
          "cancel",
          "payment-incomplete",
        );
      }
    }

    const paymentIntentId = getPaymentIntentId(session);
    if (!paymentIntentId) {
      return sendResponse(res, 502, false, "Stripe paid session has no payment intent");
    }

    if (!isSessionValid(session, payment)) {
      await refundPaidSession(payment, paymentIntentId, "if-unpaid");
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "payment-verification-failed",
      );
    }

    if (
      payment.status !== "pending" &&
      !(
        payment.status === "paid" &&
        payment.gatewayResponse.fulfillmentStatus === "processing"
      )
    ) {
      await refundPaidSession(
        payment,
        paymentIntentId,
        payment.gatewayResponse.refundOrderMode || "if-unpaid",
      );
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "payment-already-closed",
      );
    }

    if (payment.status === "pending") {
      const paidResult = await markPaymentPaid(payment._id, paymentIntentId);
      if (paidResult === "duplicate-paid") {
        await refundPaidSession(payment, paymentIntentId, "if-unpaid");
        return redirectToCheckoutResult(
          res,
          payment.orderId.toString(),
          "cancel",
          "duplicate-payment",
        );
      }
      if (paidResult === "not-pending") {
        const currentPayment = await findPaymentForSession(session.id);
        if (
          currentPayment?.status === "paid" &&
          currentPayment.gatewayResponse.fulfillmentStatus === "complete" &&
          !currentPayment.gatewayResponse.refundRequired
        ) {
          return redirectToCheckoutResult(
            res,
            payment.orderId.toString(),
            "success",
          );
        }
        if (
          currentPayment?.status === "paid" &&
          currentPayment.gatewayResponse.fulfillmentStatus === "processing" &&
          !currentPayment.gatewayResponse.refundRequired
        ) {
          payment = currentPayment;
        } else {
          await refundPaidSession(
            currentPayment || payment,
            paymentIntentId,
            currentPayment?.gatewayResponse.refundOrderMode || "if-unpaid",
          );
          return redirectToCheckoutResult(
            res,
            payment.orderId.toString(),
            "cancel",
            "payment-already-closed",
          );
        }
      }
    }

    const fulfillment = await fulfillPaidOrder(payment, (orderMode) =>
      refundPaidSession(payment!, paymentIntentId, orderMode),
    );
    if (fulfillment !== "success") {
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        fulfillment,
      );
    }
    return redirectToCheckoutResult(
      res,
      payment.orderId.toString(),
      "success",
    );
  } catch {
    console.error("Stripe payment callback processing failed");
    return sendResponse(res, 502, false, "Could not verify or process Stripe payment");
  }
}

// SSLCommerz success ও IPN দুটির জন্য shared server-side validation ও fulfillment লজিক।
async function processSslcommerzValidatedCallback(
  body: Record<string, unknown>,
): Promise<{ result: "success" | "cancel"; orderId: string | null; reason?: string }> {
  const tranId = typeof body.tran_id === "string" ? body.tran_id.trim() : "";
  const valId = typeof body.val_id === "string" ? body.val_id.trim() : "";

  if (!tranId || !valId) {
    return { result: "cancel", orderId: null, reason: "invalid-callback" };
  }

  let payment = await findPaymentByTransactionId(tranId);
  if (!payment || payment.method !== "sslcommerz") {
    return { result: "cancel", orderId: null, reason: "payment-not-found" };
  }

  if (payment.status === "refunded") {
    return {
      result: "cancel",
      orderId: payment.orderId.toString(),
      reason: "refunded",
    };
  }
  if (
    payment.status === "paid" &&
    payment.gatewayResponse.fulfillmentStatus === "complete" &&
    !payment.gatewayResponse.refundRequired
  ) {
    return { result: "success", orderId: payment.orderId.toString() };
  }

  const validation = await validateSslcommerzTransaction(valId);
  const bankTranId =
    typeof validation.bank_tran_id === "string" ? validation.bank_tran_id : "";

  if (!isSslcommerzValidationValid(validation, payment)) {
    return {
      result: "cancel",
      orderId: payment.orderId.toString(),
      reason: "payment-verification-failed",
    };
  }

  // risk_level 1 হলে order auto-confirm না করে manual review-এর জন্য রাখা হয়।
  if (isSslcommerzHighRisk(validation)) {
    await markSslcommerzPaymentRiskFlag(payment._id, valId, bankTranId, 1);
    return {
      result: "cancel",
      orderId: payment.orderId.toString(),
      reason: "manual-review",
    };
  }

  if (
    payment.status !== "pending" &&
    !(
      payment.status === "paid" &&
      payment.gatewayResponse.fulfillmentStatus === "processing"
    )
  ) {
    if (bankTranId) {
      await autoRefundSslcommerz(
        payment,
        bankTranId,
        payment.gatewayResponse.refundOrderMode || "if-unpaid",
      );
    }
    return {
      result: "cancel",
      orderId: payment.orderId.toString(),
      reason: "payment-already-closed",
    };
  }

  if (payment.status === "pending") {
    const paidResult = await markSslcommerzPaymentPaid(
      payment._id,
      valId,
      bankTranId,
    );
    if (paidResult === "duplicate-paid") {
      if (bankTranId) {
        await autoRefundSslcommerz(payment, bankTranId, "if-unpaid");
      }
      return {
        result: "cancel",
        orderId: payment.orderId.toString(),
        reason: "duplicate-payment",
      };
    }
    if (paidResult === "not-pending") {
      const currentPayment = await findPaymentByTransactionId(tranId);
      if (
        currentPayment?.status === "paid" &&
        currentPayment.gatewayResponse.fulfillmentStatus === "complete" &&
        !currentPayment.gatewayResponse.refundRequired
      ) {
        return { result: "success", orderId: payment.orderId.toString() };
      }
      if (
        currentPayment?.status === "paid" &&
        currentPayment.gatewayResponse.fulfillmentStatus === "processing" &&
        !currentPayment.gatewayResponse.refundRequired
      ) {
        payment = currentPayment;
      } else {
        if (bankTranId) {
          await autoRefundSslcommerz(
            currentPayment || payment,
            bankTranId,
            currentPayment?.gatewayResponse.refundOrderMode || "if-unpaid",
          );
        }
        return {
          result: "cancel",
          orderId: payment.orderId.toString(),
          reason: "payment-already-closed",
        };
      }
    }
  }

  const fulfillment = await fulfillPaidOrder(payment, async (orderMode) => {
    if (bankTranId) {
      await autoRefundSslcommerz(payment!, bankTranId, orderMode);
    }
  });
  if (fulfillment !== "success") {
    return {
      result: "cancel",
      orderId: payment.orderId.toString(),
      reason: fulfillment,
    };
  }

  return { result: "success", orderId: payment.orderId.toString() };
}

// SSLCommerz success callback (POST form-urlencoded)
export async function handleSslcommerzSuccess(req: Request, res: Response) {
  try {
    const body = getBody(req.body) || {};
    const outcome = await processSslcommerzValidatedCallback(body);
    return redirectToCheckoutResult(
      res,
      outcome.orderId,
      outcome.result,
      outcome.reason,
    );
  } catch {
    console.error("SSLCommerz success callback processing failed");
    return redirectToCheckoutResult(res, null, "cancel", "verification-error");
  }
}

// SSLCommerz IPN callback (POST form-urlencoded)
export async function handleSslcommerzIpn(req: Request, res: Response) {
  try {
    const body = getBody(req.body) || {};
    const outcome = await processSslcommerzValidatedCallback(body);
    return sendResponse(res, 200, true, "IPN processed", outcome);
  } catch {
    console.error("SSLCommerz IPN processing failed");
    return sendResponse(res, 502, false, "Could not process SSLCommerz IPN");
  }
}

// public fail/cancel callback কখনো অন্ধভাবে বিশ্বাস না করে আগে SSLCommerz-এ verify করা হয়।
async function handleSslcommerzFailOrCancel(req: Request, res: Response) {
  const body = getBody(req.body) || {};
  const tranId = typeof body.tran_id === "string" ? body.tran_id.trim() : "";
  if (!tranId) {
    return redirectToCheckoutResult(res, null, "cancel", "invalid-callback");
  }

  try {
    const payment = await findPaymentByTransactionId(tranId);
    if (!payment || payment.method !== "sslcommerz") {
      return redirectToCheckoutResult(res, null, "cancel", "payment-not-found");
    }

    if (payment.status === "paid") {
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "success",
      );
    }
    if (payment.status === "refunded") {
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "refunded",
      );
    }
    if (payment.status !== "pending") {
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "payment-incomplete",
      );
    }
    if (payment.gatewayResponse.sslcommerzRiskLevel === 1) {
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "manual-review",
      );
    }

    // SSLCommerz-এর প্রকৃত transaction status যাচাই করে তবেই failed করা হয়।
    const queryResult = await querySslcommerzByTranId(payment.transactionId);
    const elements = Array.isArray(queryResult.element)
      ? queryResult.element
      : [];

    const paidElement = elements.find((item) => {
      const status = String(item.status || "").toUpperCase();
      return status === "VALID" || status === "VALIDATED";
    });
    if (paidElement) {
      if (paidElement.val_id) {
        const outcome = await processSslcommerzValidatedCallback({
          tran_id: payment.transactionId,
          val_id: paidElement.val_id,
        });
        return redirectToCheckoutResult(
          res,
          outcome.orderId,
          outcome.result,
          outcome.reason,
        );
      }
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "payment-processing",
      );
    }

    const hasPending = elements.some((item) => {
      const status = String(item.status || "").toUpperCase();
      return status === "PENDING" || status === "PROCESSING";
    });
    if (!hasPending) {
      await markPaymentFailed(payment._id, payment.gatewayResponse);
    }

    return redirectToCheckoutResult(
      res,
      payment.orderId.toString(),
      "cancel",
      "payment-incomplete",
    );
  } catch {
    console.error("SSLCommerz fail/cancel verification failed");
    return redirectToCheckoutResult(res, null, "cancel", "verification-error");
  }
}

export async function handleSslcommerzFail(req: Request, res: Response) {
  return handleSslcommerzFailOrCancel(req, res);
}

export async function handleSslcommerzCancel(req: Request, res: Response) {
  return handleSslcommerzFailOrCancel(req, res);
}

// logged-in buyer-এর payment তালিকা পাঠানো হয়।
export async function handleGetMyPayments(req: Request, res: Response) {
  try {
    const payments = await getPaymentsByBuyer(req.user!.id);
    return sendResponse(res, 200, true, "Payments retrieved", payments);
  } catch {
    console.error("Get buyer payments failed");
    return sendResponse(res, 500, false, "Failed to retrieve payments");
  }
}

// approved seller-এর sales payment তালিকা পাঠানো হয়।
export async function handleGetSellerPayments(req: Request, res: Response) {
  try {
    const payments = await getPaymentsBySeller(req.user!.id);
    return sendResponse(res, 200, true, "Seller payments retrieved", payments);
  } catch {
    console.error("Get seller payments failed");
    return sendResponse(res, 500, false, "Failed to retrieve seller payments");
  }
}

// admin-এর payment তালিকায় order, buyer ও seller তথ্য পাঠানো হয়।
export async function handleGetAllPayments(_req: Request, res: Response) {
  try {
    const payments = await getAllPayments();
    return sendResponse(res, 200, true, "Payments retrieved", payments);
  } catch {
    console.error("Get admin payments failed");
    return sendResponse(res, 500, false, "Failed to retrieve payments");
  }
}

// শুধু paid order-এর authorized user-কে PDF receipt দেওয়া হয়।
export async function handleDownloadPaymentReceipt(req: Request, res: Response) {
  const orderId = req.params.orderId;
  if (typeof orderId !== "string" || !ObjectId.isValid(orderId)) {
    return sendResponse(res, 400, false, "Invalid order id");
  }
  if (!req.user) {
    return sendResponse(res, 401, false, "Authentication required");
  }

  try {
    const result = await getPaymentReceiptData(orderId, req.user.id, req.user.role);
    if (result.kind === "not-found") {
      return sendResponse(res, 404, false, "Order not found");
    }
    if (result.kind === "forbidden") {
      return sendResponse(res, 403, false, "You cannot download this order receipt");
    }
    if (result.kind === "not-paid") {
      return sendResponse(res, 409, false, "Receipt is available only for paid orders");
    }

    const pdf = await createPaymentReceiptPdf(result.data);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="haatnexus-receipt-${orderId.slice(-8)}.pdf"`,
    );
    res.setHeader("Content-Length", String(pdf.length));
    return res.status(200).send(pdf);
  } catch {
    console.error("Payment receipt generation failed");
    return sendResponse(res, 500, false, "Could not generate payment receipt");
  }
}

// admin payment.method অনুযায়ী Stripe বা SSLCommerz refund করে।
export async function handleRefundPayment(req: Request, res: Response) {
  const orderId = req.params.orderId;
  if (typeof orderId !== "string" || !ObjectId.isValid(orderId)) {
    return sendResponse(res, 400, false, "Invalid order id");
  }

  try {
    const payment = await getPaymentByOrder(orderId);
    if (!payment) {
      return sendResponse(res, 404, false, "Payment not found");
    }
    if (payment.status === "refunded") {
      return sendResponse(res, 200, true, "Payment was already refunded", payment);
    }
    if (payment.status !== "paid") {
      return sendResponse(res, 409, false, "Only paid payments can be refunded");
    }

    const order = await getOrderById(orderId);
    if (!order) {
      return sendResponse(res, 409, false, "Order details are unavailable");
    }

    // SSLCommerz refund path
    if (payment.method === "sslcommerz") {
      const bankTranId = payment.gatewayResponse.sslcommerzBankTranId;
      if (!bankTranId) {
        return sendResponse(
          res,
          409,
          false,
          "SSLCommerz bank transaction reference is unavailable",
        );
      }

      // আগে থেকে processing refund থাকলে status query করে দেখা হয়।
      const existingRefId = payment.gatewayResponse.sslcommerzRefundRefId;
      if (existingRefId) {
        const statusResult = await getSslcommerzRefundStatus(existingRefId);
        const currentStatus = String(statusResult.status || "").toLowerCase();
        if (currentStatus === "refunded" || currentStatus === "success") {
          await markOrderRefunded(payment.orderId, false);
          await reactivateListing(order.listingId, payment.orderId);
          const newlyRefunded = await markSslcommerzPaymentRefunded(
            payment._id,
            existingRefId,
            currentStatus,
          );
          if (newlyRefunded) {
            await createNotification(
              order.buyerId,
              `Payment refunded for "${order.listingSnapshot.title}"`,
              `/dashboard/user/orders/${order._id.toString()}`,
            );
          }
          return sendResponse(res, 200, true, "Payment refunded", {
            orderId: payment.orderId,
            refundId: existingRefId,
            refundStatus: currentStatus,
          });
        }
        if (currentStatus === "processing" || currentStatus === "initiated") {
          return sendResponse(res, 202, true, "SSLCommerz refund is still processing", {
            orderId: payment.orderId,
            refundId: existingRefId,
            refundStatus: currentStatus,
          });
        }
      }

      const refeId = `RF${randomBytes(10).toString("hex").toUpperCase()}`;
      const refundResult = await refundSslcommerzPayment(
        bankTranId,
        payment.amount,
        `Admin refund for order ${order._id.toString()}`,
        refeId,
      );
      const refundStatus = String(refundResult.status || "").toLowerCase();
      const refundRefId = refundResult.refund_ref_id || refeId;

      if (refundResult.APIConnect !== "DONE") {
        return sendResponse(
          res,
          502,
          false,
          refundResult.errorReason || "SSLCommerz refund request failed",
        );
      }

      if (refundStatus === "success" || refundStatus === "refunded") {
        await markOrderRefunded(payment.orderId, false);
        await reactivateListing(order.listingId, payment.orderId);
        const newlyRefunded = await markSslcommerzPaymentRefunded(
          payment._id,
          refundRefId,
          refundStatus,
        );
        if (newlyRefunded) {
          await createNotification(
            order.buyerId,
            `Payment refunded for "${order.listingSnapshot.title}"`,
            `/dashboard/user/orders/${order._id.toString()}`,
          );
        }
        return sendResponse(res, 200, true, "Payment refunded", {
          orderId: payment.orderId,
          refundId: refundRefId,
          refundStatus,
        });
      }

      if (refundStatus === "processing" || refundStatus === "initiated") {
        await saveSslcommerzRefundPending(
          payment._id,
          refundRefId,
          refundStatus,
        );
        return sendResponse(res, 202, true, "SSLCommerz refund is processing", {
          orderId: payment.orderId,
          refundId: refundRefId,
          refundStatus,
        });
      }

      return sendResponse(
        res,
        502,
        false,
        refundResult.errorReason || "SSLCommerz could not process this refund",
      );
    }

    // Stripe refund path
    const paymentIntentId = payment.gatewayResponse.stripePaymentIntentId;
    if (!paymentIntentId) {
      return sendResponse(res, 409, false, "Payment refund details are unavailable");
    }

    await markPaymentRefundRequired(payment._id, paymentIntentId, "always");
    const refund = await refundStripePayment(
      paymentIntentId,
      payment.transactionId,
    );
    await markOrderRefunded(payment.orderId, false);
    await reactivateListing(order.listingId, payment.orderId);
    const newlyRefunded = await markPaymentRefunded(
      payment._id,
      refund.id,
      refund.status || "pending",
    );

    if (newlyRefunded) {
      await createNotification(
        order.buyerId,
        `Payment refunded for "${order.listingSnapshot.title}"`,
        `/dashboard/user/orders/${order._id.toString()}`,
      );
    }
    return sendResponse(res, 200, true, "Payment refunded", {
      orderId: payment.orderId,
      refundId: refund.id,
      refundStatus: refund.status,
    });
  } catch {
    console.error("Admin payment refund failed");
    return sendResponse(res, 502, false, "Could not refund payment");
  }
}

// admin risk_level=1 হিসেবে আটকে থাকা SSLCommerz পেমেন্ট approve বা refund করে।
export async function handleResolveRiskPayment(req: Request, res: Response) {
  const orderId = req.params.orderId;
  if (typeof orderId !== "string" || !ObjectId.isValid(orderId)) {
    return sendResponse(res, 400, false, "Invalid order id");
  }

  const body = getBody(req.body);
  if (
    !body ||
    Object.keys(body).some((key) => key !== "action") ||
    (body.action !== "approve" && body.action !== "refund")
  ) {
    return sendResponse(res, 400, false, "Action must be approve or refund");
  }
  const action = body.action;

  try {
    const existing = await getRiskFlaggedPaymentByOrder(orderId);
    if (!existing) {
      return sendResponse(
        res,
        404,
        false,
        "No risk-flagged pending payment found for this order",
      );
    }

    const lockedPayment = await acquireRiskActionLock(existing._id, action);
    if (!lockedPayment) {
      return sendResponse(
        res,
        409,
        false,
        "This risk-flagged payment is already being processed",
      );
    }

    try {
      const order = await getOrderById(orderId);
      if (!order) {
        await releaseRiskActionLock(lockedPayment._id);
        return sendResponse(res, 404, false, "Order not found");
      }

      const existingRefId = lockedPayment.gatewayResponse.sslcommerzRefundRefId;
      const existingRefundStatus = String(
        lockedPayment.gatewayResponse.sslcommerzRefundStatus || "",
      ).toLowerCase();

      // refund ইতিমধ্যে শুরু/processing হয়ে থাকলে approve বন্ধ রেখে শুধু refund status চেক করা হয়।
      if (
        existingRefId ||
        existingRefundStatus === "processing" ||
        existingRefundStatus === "initiated"
      ) {
        if (action === "approve") {
          await releaseRiskActionLock(lockedPayment._id);
          return sendResponse(
            res,
            409,
            false,
            "Refund is already processing for this payment; approval is blocked",
          );
        }

        if (!existingRefId) {
          await releaseRiskActionLock(lockedPayment._id);
          return sendResponse(
            res,
            409,
            false,
            "SSLCommerz refund reference is unavailable",
          );
        }

        const statusResult = await getSslcommerzRefundStatus(existingRefId);
        const currentStatus = String(statusResult.status || "").toLowerCase();
        if (currentStatus === "refunded" || currentStatus === "success") {
          await markOrderRefunded(lockedPayment.orderId, false);
          await markSslcommerzPaymentRefunded(
            lockedPayment._id,
            existingRefId,
            currentStatus,
          );
          await createNotification(
            order.buyerId,
            `Payment refunded for "${order.listingSnapshot.title}"`,
            `/dashboard/user/orders/${order._id.toString()}`,
          );
          return sendResponse(res, 200, true, "Payment refunded", {
            orderId: lockedPayment.orderId,
            refundId: existingRefId,
            refundStatus: currentStatus,
          });
        }
        if (currentStatus === "processing" || currentStatus === "initiated") {
          await releaseRiskActionLock(lockedPayment._id);
          return sendResponse(
            res,
            202,
            true,
            "SSLCommerz refund is still processing",
            {
              orderId: lockedPayment.orderId,
              refundId: existingRefId,
              refundStatus: currentStatus,
            },
          );
        }

        await releaseRiskActionLock(lockedPayment._id);
        return sendResponse(
          res,
          502,
          false,
          statusResult.errorReason || "Could not verify SSLCommerz refund status",
        );
      }

      if (action === "approve") {
        const valId = lockedPayment.gatewayResponse.sslcommerzValId;
        if (!valId) {
          await releaseRiskActionLock(lockedPayment._id);
          return sendResponse(
            res,
            409,
            false,
            "SSLCommerz validation reference is unavailable",
          );
        }

        // approve করার আগে SSLCommerz validation API আবার যাচাই করা হয়।
        const validation = await validateSslcommerzTransaction(valId);
        const bankTranId =
          typeof validation.bank_tran_id === "string" && validation.bank_tran_id
            ? validation.bank_tran_id
            : lockedPayment.gatewayResponse.sslcommerzBankTranId || "";

        if (!isSslcommerzValidationValid(validation, lockedPayment)) {
          await releaseRiskActionLock(lockedPayment._id);
          return sendResponse(
            res,
            409,
            false,
            "SSLCommerz re-validation failed for tran_id, amount, or BDT",
          );
        }

        const paidResult = await markSslcommerzPaymentPaid(
          lockedPayment._id,
          valId,
          bankTranId,
        );
        if (paidResult !== "updated") {
          await releaseRiskActionLock(lockedPayment._id);
          return sendResponse(
            res,
            409,
            false,
            "Payment could not be marked as paid",
          );
        }

        const fulfillment = await fulfillPaidOrder(
          lockedPayment,
          async (orderMode) => {
            if (bankTranId) {
              await autoRefundSslcommerz(lockedPayment, bankTranId, orderMode);
            }
          },
        );
        if (fulfillment !== "success") {
          return sendResponse(
            res,
            409,
            false,
            "Listing was already sold or unavailable; automatic refund was triggered instead",
            { outcome: fulfillment },
          );
        }

        return sendResponse(
          res,
          200,
          true,
          "Risk-flagged payment approved and order confirmed",
          { orderId: lockedPayment.orderId },
        );
      }

      // action === "refund"
      const bankTranId = lockedPayment.gatewayResponse.sslcommerzBankTranId;
      if (!bankTranId) {
        await releaseRiskActionLock(lockedPayment._id);
        return sendResponse(
          res,
          409,
          false,
          "SSLCommerz bank transaction reference is unavailable",
        );
      }

      const refeId = `RF${randomBytes(10).toString("hex").toUpperCase()}`;
      const refundResult = await refundSslcommerzPayment(
        bankTranId,
        lockedPayment.amount,
        `Admin risk refund for order ${order._id.toString()}`,
        refeId,
      );
      const refundStatus = String(refundResult.status || "").toLowerCase();
      const refundRefId = refundResult.refund_ref_id || refeId;

      if (refundResult.APIConnect !== "DONE") {
        await releaseRiskActionLock(lockedPayment._id);
        return sendResponse(
          res,
          502,
          false,
          refundResult.errorReason || "SSLCommerz refund request failed",
        );
      }

      if (refundStatus === "success" || refundStatus === "refunded") {
        await markOrderRefunded(lockedPayment.orderId, false);
        await markSslcommerzPaymentRefunded(
          lockedPayment._id,
          refundRefId,
          refundStatus,
        );
        await createNotification(
          order.buyerId,
          `Payment refunded for "${order.listingSnapshot.title}"`,
          `/dashboard/user/orders/${order._id.toString()}`,
        );
        return sendResponse(res, 200, true, "Payment refunded", {
          orderId: lockedPayment.orderId,
          refundId: refundRefId,
          refundStatus,
        });
      }

      if (refundStatus === "processing" || refundStatus === "initiated") {
        await saveSslcommerzRefundPending(
          lockedPayment._id,
          refundRefId,
          refundStatus,
        );
        await releaseRiskActionLock(lockedPayment._id);
        return sendResponse(
          res,
          202,
          true,
          "SSLCommerz refund is processing",
          {
            orderId: lockedPayment.orderId,
            refundId: refundRefId,
            refundStatus,
          },
        );
      }

      await releaseRiskActionLock(lockedPayment._id);
      return sendResponse(
        res,
        502,
        false,
        refundResult.errorReason || "SSLCommerz could not process this refund",
      );
    } catch (error) {
      await releaseRiskActionLock(lockedPayment._id);
      throw error;
    }
  } catch {
    console.error("Resolve risk payment failed");
    return sendResponse(res, 502, false, "Could not resolve risk-flagged payment");
  }
}
