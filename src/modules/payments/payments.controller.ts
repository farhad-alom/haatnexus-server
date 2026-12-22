import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import type Stripe from "stripe";
import { createNotification } from "../notifications/notifications.service.js";
import { getOrderById } from "../orders/orders.service.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { sendEmail } from "../../utils/sendEmail.js";
import { usersCollection } from "../users/users.model.js";
import type { PaymentDocument, PaymentGatewayResponse } from "./payments.model.js";
import {
  findPaymentForSession,
  confirmOrderForPayment,
  getCheckoutQuoteSource,
  getAllPayments,
  getPaymentByOrder,
  getPaymentReceiptData,
  getPaymentsByBuyer,
  getPaymentsBySeller,
  markOrderRefunded,
  markPaymentFailed,
  markPaymentFulfilled,
  markPaymentPaid,
  markPaymentRefunded,
  markPaymentRefundRequired,
  markListingSold,
  prepareCheckout,
  reactivateListing,
  saveCheckoutSession,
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

// logged-in buyer-এর database order দিয়ে Stripe checkout শুরু করা হয়।
export async function handleCreateCheckout(req: Request, res: Response) {
  const body = getBody(req.body);
  if (
    !body ||
    Object.keys(body).some((key) => key !== "orderId") ||
    typeof body.orderId !== "string" ||
    !ObjectId.isValid(body.orderId)
  ) {
    return sendResponse(res, 400, false, "A valid orderId is required");
  }

  try {
    const order = await getOrderById(body.orderId);
    if (!order) {
      return sendResponse(res, 404, false, "Order not found");
    }
    if (order.buyerId.toString() !== req.user!.id) {
      return sendResponse(res, 403, false, "Forbidden: This order belongs to another buyer");
    }

    let charge: ReturnType<typeof getStripeChargeAmount>;
    try {
      charge = getStripeChargeAmount(order.amount);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Invalid payment configuration";
      return sendResponse(res, 500, false, message);
    }
    let preparation = await prepareCheckout(
      body.orderId,
      req.user!.id,
      order.amount,
      charge.currency,
      charge.amountMinor,
    );
    if (preparation.kind !== "ready") {
      return sendCheckoutPreparationError(res, preparation.kind);
    }

    let payment = preparation.payment;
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

    const orderConfirmed = await confirmOrderForPayment(
      payment.orderId,
      payment.amount,
    );
    if (!orderConfirmed) {
      await refundPaidSession(payment, paymentIntentId, "if-unpaid");
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "order-no-longer-payable",
      );
    }

    const paidOrder = await getOrderById(payment.orderId.toString());
    if (!paidOrder) {
      await refundPaidSession(payment, paymentIntentId, "if-unpaid");
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "order-not-found",
      );
    }

    const listingStatus = await markListingSold(
      paidOrder.listingId,
      paidOrder._id,
    );
    if (listingStatus === "unavailable") {
      await refundPaidSession(payment, paymentIntentId, "always");
      return redirectToCheckoutResult(
        res,
        payment.orderId.toString(),
        "cancel",
        "listing-already-sold",
      );
    }

    const newlyFulfilled = await markPaymentFulfilled(payment._id);
    if (newlyFulfilled) {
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
      // payment-এর পরে buyer-কে receipt তথ্যসহ email পাঠানো হয়।
      try {
        const buyer = await usersCollection.findOne(
          { _id: paidOrder.buyerId },
          { projection: { email: 1 } },
        );
        if (buyer?.email) {
          await sendEmail(
            buyer.email,
            "Your HaatNexus payment was successful",
            `<p>Your HaatNexus payment was successful.</p><p>Order amount: BDT ${paidOrder.amount.toFixed(2)}</p><p>Amount charged by Stripe: USD ${(payment.chargeAmountMinor / 100).toFixed(2)}</p><p>Transaction: ${payment.transactionId}</p>`,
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
            `<p>A new paid order was placed on HaatNexus.</p><p>Order amount: BDT ${paidOrder.amount.toFixed(2)}</p><p>Amount charged by Stripe: USD ${(payment.chargeAmountMinor / 100).toFixed(2)}</p><p>Order: ${paidOrder._id.toString()}</p>`,
          );
        }
      } catch {
        console.error("Seller order email could not be prepared");
      }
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

// admin payment intent ফেরত দিয়ে payment, order ও listing update করে।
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
    const paymentIntentId = payment.gatewayResponse.stripePaymentIntentId;
    if (!order || !paymentIntentId) {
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
    return sendResponse(res, 502, false, "Could not refund Stripe payment");
  }
}
