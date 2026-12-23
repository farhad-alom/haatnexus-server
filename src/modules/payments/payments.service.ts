import { randomBytes } from "node:crypto";
import { MongoServerError, ObjectId, type Filter } from "mongodb";
import {
  ordersCollection,
  orderListingsCollection,
  type OrderDocument,
} from "../orders/orders.model.js";
import {
  paymentsCollection,
  type AdminPaymentRecord,
  type PaymentCurrency,
  type PaymentDocument,
  type PaymentGatewayResponse,
  type PaymentMethod,
  type PaymentReceiptData,
} from "./payments.model.js";
import { usersCollection } from "../users/users.model.js";

export type CheckoutPreparationResult =
  | { kind: "ready"; order: OrderDocument; payment: PaymentDocument }
  | {
      kind:
        | "not-found"
        | "forbidden"
        | "invalid-order"
        | "listing-unavailable"
        | "already-paid";
    };

export type CheckoutQuoteResult =
  | { kind: "ready"; amountBdt: number }
  | { kind: "not-found" }
  | { kind: "unavailable" }
  | { kind: "forbidden" };

// একই order-এর pending payment খুঁজে পাওয়া হয়।
export async function getPendingPayment(
  orderId: ObjectId,
): Promise<PaymentDocument | null> {
  return paymentsCollection.findOne({ orderId, status: "pending" });
}

// buyer-এর জন্য active listing-এর মূল্য database থেকে নেওয়া হয়।
export async function getCheckoutQuoteSource(
  listingIdText: string,
  buyerIdText: string,
): Promise<CheckoutQuoteResult> {
  if (!ObjectId.isValid(listingIdText) || !ObjectId.isValid(buyerIdText)) {
    return { kind: "not-found" };
  }

  const listing = await orderListingsCollection.findOne({
    _id: new ObjectId(listingIdText),
  });
  if (!listing) {
    return { kind: "not-found" };
  }
  if (listing.status !== "active" || listing.isDeleted === true) {
    return { kind: "unavailable" };
  }
  if (listing.sellerId.equals(new ObjectId(buyerIdText))) {
    return { kind: "forbidden" };
  }
  const seller = await usersCollection.findOne(
    { _id: listing.sellerId },
    { projection: { isBanned: 1 } },
  );
  if (!seller || seller.isBanned === true) {
    return { kind: "unavailable" };
  }

  return { kind: "ready", amountBdt: listing.price };
}

// SSLCommerz tran_id সীমা (সর্বোচ্চ ৩০ অক্ষর) মেনে unique transaction id তৈরি করা হয়।
function createTransactionId(): string {
  return `HN${randomBytes(12).toString("hex").toUpperCase()}`;
}

// buyer, order ও listing যাচাই করে pending payment তৈরি বা পুনরায় ব্যবহার করা হয়।
export async function prepareCheckout(
  orderIdText: string,
  buyerIdText: string,
  expectedAmountBdt: number,
  currency: PaymentCurrency,
  chargeAmountMinor: number,
  method: PaymentMethod = "stripe",
): Promise<CheckoutPreparationResult> {
  if (!ObjectId.isValid(orderIdText) || !ObjectId.isValid(buyerIdText)) {
    return { kind: "not-found" };
  }

  const orderId = new ObjectId(orderIdText);
  const buyerId = new ObjectId(buyerIdText);
  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order) {
    return { kind: "not-found" };
  }
  if (!order.buyerId.equals(buyerId)) {
    return { kind: "forbidden" };
  }
  if (order.amount !== expectedAmountBdt) {
    return { kind: "invalid-order" };
  }
  if (order.status !== "pending" || order.paymentStatus !== "unpaid") {
    return { kind: "invalid-order" };
  }

  const listing = await orderListingsCollection.findOne({
    _id: order.listingId,
    status: "active",
    isDeleted: { $ne: true },
  });
  if (!listing) {
    return { kind: "listing-unavailable" };
  }
  const seller = await usersCollection.findOne(
    { _id: listing.sellerId },
    { projection: { isBanned: 1 } },
  );
  if (!seller || seller.isBanned === true) {
    return { kind: "listing-unavailable" };
  }

  const paidPayment = await paymentsCollection.findOne({
    orderId,
    status: "paid",
  });
  if (paidPayment) {
    return { kind: "already-paid" };
  }

  const pendingPayment = await getPendingPayment(orderId);
  if (pendingPayment) {
    return { kind: "ready", order, payment: pendingPayment };
  }

  const now = new Date();
  const document: Omit<PaymentDocument, "_id"> = {
    orderId,
    transactionId: createTransactionId(),
    amount: order.amount,
    currency,
    chargeAmountMinor,
    method,
    status: "pending",
    gatewayResponse: {},
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await paymentsCollection.insertOne(
      document as PaymentDocument,
    );
    return {
      kind: "ready",
      order,
      payment: { _id: result.insertedId, ...document },
    };
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) {
      throw error;
    }

    const concurrentPayment = await getPendingPayment(orderId);
    if (!concurrentPayment) {
      throw error;
    }
    return { kind: "ready", order, payment: concurrentPayment };
  }
}

// Stripe session id ও URL payment record-এ সংরক্ষণ করা হয়।
export async function saveCheckoutSession(
  paymentId: ObjectId,
  sessionId: string,
): Promise<boolean> {
  const result = await paymentsCollection.updateOne(
    { _id: paymentId, status: "pending" },
    {
      $set: {
        "gatewayResponse.stripeSessionId": sessionId,
        updatedAt: new Date(),
      },
    },
  );
  return result.matchedCount === 1;
}

// SSLCommerz sessionkey payment record-এ সংরক্ষণ করা হয়।
export async function saveSslcommerzSession(
  paymentId: ObjectId,
  sessionKey: string,
): Promise<boolean> {
  const result = await paymentsCollection.updateOne(
    { _id: paymentId, status: "pending" },
    {
      $set: {
        "gatewayResponse.sslcommerzSessionKey": sessionKey,
        updatedAt: new Date(),
      },
    },
  );
  return result.matchedCount === 1;
}

// transactionId দিয়ে payment খুঁজে পাওয়া হয়।
export async function findPaymentByTransactionId(
  transactionId: string,
): Promise<PaymentDocument | null> {
  return paymentsCollection.findOne({ transactionId });
}

// session id অথবা transaction id দিয়ে payment খুঁজে পাওয়া হয়।
export async function findPaymentForSession(
  sessionId: string,
  transactionId?: string,
): Promise<PaymentDocument | null> {
  const bySession = await paymentsCollection.findOne({
    "gatewayResponse.stripeSessionId": sessionId,
  });
  if (bySession || !transactionId) {
    return bySession;
  }
  return paymentsCollection.findOne({ transactionId });
}

// order id দিয়ে paid payment আগে, না থাকলে সর্বশেষ refunded payment আনা হয়।
export async function getPaymentByOrder(
  orderIdText: string,
): Promise<PaymentDocument | null> {
  if (!ObjectId.isValid(orderIdText)) {
    return null;
  }
  const orderId = new ObjectId(orderIdText);
  const paidPayment = await paymentsCollection.findOne({
    orderId,
    status: "paid",
  });
  if (paidPayment) {
    return paidPayment;
  }
  return paymentsCollection.findOne(
    { orderId, status: "refunded" },
    { sort: { updatedAt: -1 } },
  );
}

// manual security review (risk_level=1) অবস্থায় থাকা pending payment আনা হয়।
export async function getRiskFlaggedPaymentByOrder(
  orderIdText: string,
): Promise<PaymentDocument | null> {
  if (!ObjectId.isValid(orderIdText)) {
    return null;
  }
  return paymentsCollection.findOne({
    orderId: new ObjectId(orderIdText),
    status: "pending",
    "gatewayResponse.sslcommerzRiskLevel": 1,
  });
}

// double-click ঠেকাতে risk payment-এ atomic lock নেওয়া হয়।
export async function acquireRiskActionLock(
  paymentId: ObjectId,
  action: "approve" | "refund",
): Promise<PaymentDocument | null> {
  return paymentsCollection.findOneAndUpdate(
    {
      _id: paymentId,
      status: "pending",
      "gatewayResponse.sslcommerzRiskLevel": 1,
      "gatewayResponse.riskActionLock": { $exists: false },
    },
    {
      $set: {
        "gatewayResponse.riskActionLock": action,
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" },
  );
}

// transient error হলে atomic risk lock ছেড়ে দেওয়া হয়।
export async function releaseRiskActionLock(
  paymentId: ObjectId,
): Promise<void> {
  await paymentsCollection.updateOne(
    { _id: paymentId, status: "pending" },
    {
      $unset: { "gatewayResponse.riskActionLock": "" },
      $set: { updatedAt: new Date() },
    },
  );
}

// buyer, seller বা admin-এর জন্য paid order receipt data আনা হয়।
export async function getPaymentReceiptData(
  orderIdText: string,
  requesterId: string,
  requesterRole: string,
): Promise<
  | { kind: "ready"; data: PaymentReceiptData }
  | { kind: "not-found" }
  | { kind: "forbidden" }
  | { kind: "not-paid" }
> {
  if (!ObjectId.isValid(orderIdText) || !ObjectId.isValid(requesterId)) {
    return { kind: "not-found" };
  }

  const orderId = new ObjectId(orderIdText);
  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order) return { kind: "not-found" };

  const isBuyer = order.buyerId.equals(new ObjectId(requesterId));
  const isSeller = order.sellerId.equals(new ObjectId(requesterId));
  if (requesterRole !== "admin" && !isBuyer && !isSeller) {
    return { kind: "forbidden" };
  }
  if (order.paymentStatus !== "paid") return { kind: "not-paid" };

  const payment = await paymentsCollection.findOne({ orderId, status: "paid" });
  if (!payment) return { kind: "not-paid" };

  const [buyer, seller] = await Promise.all([
    usersCollection.findOne({ _id: order.buyerId }, { projection: { name: 1, email: 1 } }),
    usersCollection.findOne({ _id: order.sellerId }, { projection: { name: 1, email: 1, address: 1, businessName: 1 } }),
  ]);

  const paymentCurrency = payment.currency || "usd";
  const paymentMethod = payment.method || "stripe";

  return {
    kind: "ready",
    data: {
      transactionId: payment.transactionId,
      date: payment.updatedAt,
      amountBdt: payment.amount,
      currency: paymentCurrency,
      amountUsd:
        paymentCurrency === "usd" ? payment.chargeAmountMinor / 100 : undefined,
      method: paymentMethod === "sslcommerz" ? "SSLCommerz" : "Stripe",
      status: "paid",
      orderId: order._id.toString(),
      listingTitle: order.listingSnapshot.title,
      buyer: {
        name: order.shippingAddress.name || buyer?.name || "Buyer",
        email: buyer?.email || "Not provided",
        address: `${order.shippingAddress.address}, ${order.shippingAddress.city}`,
        phone: order.shippingAddress.phone,
      },
      seller: {
        name: seller?.businessName || seller?.name || "Seller",
        email: seller?.email || "Not provided",
        address: seller?.address || "Not provided",
      },
    },
  };
}

// pending payment-কে failed করে session summary সংরক্ষণ করা হয়।
export async function markPaymentFailed(
  paymentId: ObjectId,
  gatewayResponse: PaymentGatewayResponse,
): Promise<void> {
  await paymentsCollection.updateOne(
    { _id: paymentId, status: "pending" },
    {
      $set: {
        status: "failed",
        gatewayResponse,
        updatedAt: new Date(),
      },
    },
  );
}

// refund দরকার হলে retry-র জন্য সেই অবস্থা সংরক্ষণ করা হয়।
export async function markPaymentRefundRequired(
  paymentId: ObjectId,
  paymentIntentId: string,
  orderMode: "always" | "if-unpaid",
): Promise<void> {
  await paymentsCollection.updateOne(
    { _id: paymentId, status: { $in: ["pending", "paid", "failed"] } },
    {
      $set: {
        "gatewayResponse.stripePaymentIntentId": paymentIntentId,
        "gatewayResponse.refundRequired": true,
        "gatewayResponse.refundOrderMode": orderMode,
        updatedAt: new Date(),
      },
    },
  );
}

// যাচাইকৃত paid session-কে একবারই paid করা হয়।
export async function markPaymentPaid(
  paymentId: ObjectId,
  paymentIntentId: string,
): Promise<"updated" | "not-pending" | "duplicate-paid"> {
  try {
    const result = await paymentsCollection.updateOne(
      { _id: paymentId, status: "pending" },
      {
        $set: {
          status: "paid",
          "gatewayResponse.stripePaymentIntentId": paymentIntentId,
          "gatewayResponse.refundRequired": false,
          "gatewayResponse.fulfillmentStatus": "processing",
          updatedAt: new Date(),
        },
        $unset: { "gatewayResponse.refundOrderMode": "" },
      },
    );
    return result.modifiedCount === 1 ? "updated" : "not-pending";
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      return "duplicate-paid";
    }
    throw error;
  }
}

// যাচাইকৃত SSLCommerz পেমেন্টকে একবারই paid করা হয়।
export async function markSslcommerzPaymentPaid(
  paymentId: ObjectId,
  valId: string,
  bankTranId: string,
): Promise<"updated" | "not-pending" | "duplicate-paid"> {
  try {
    const result = await paymentsCollection.updateOne(
      { _id: paymentId, status: "pending" },
      {
        $set: {
          status: "paid",
          "gatewayResponse.sslcommerzValId": valId,
          "gatewayResponse.sslcommerzBankTranId": bankTranId,
          "gatewayResponse.refundRequired": false,
          "gatewayResponse.fulfillmentStatus": "processing",
          updatedAt: new Date(),
        },
        $unset: { "gatewayResponse.refundOrderMode": "" },
      },
    );
    return result.modifiedCount === 1 ? "updated" : "not-pending";
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      return "duplicate-paid";
    }
    throw error;
  }
}

// SSLCommerz risk_level=1 হলে order auto-confirm না করে manual review-এর জন্য ফ্ল্যাগ করা হয়।
export async function markSslcommerzPaymentRiskFlag(
  paymentId: ObjectId,
  valId: string,
  bankTranId: string,
  riskLevel: number,
): Promise<void> {
  await paymentsCollection.updateOne(
    { _id: paymentId, status: "pending" },
    {
      $set: {
        "gatewayResponse.sslcommerzValId": valId,
        "gatewayResponse.sslcommerzBankTranId": bankTranId,
        "gatewayResponse.sslcommerzRiskLevel": riskLevel,
        updatedAt: new Date(),
      },
    },
  );
}

// SSLCommerz refund processing অবস্থায় থাকলে reference সংরক্ষণ করা হয়।
export async function saveSslcommerzRefundPending(
  paymentId: ObjectId,
  refundRefId: string,
  refundStatus: string,
): Promise<void> {
  await paymentsCollection.updateOne(
    { _id: paymentId, status: { $in: ["pending", "paid"] } },
    {
      $set: {
        "gatewayResponse.sslcommerzRefundRefId": refundRefId,
        "gatewayResponse.sslcommerzRefundStatus": refundStatus,
        updatedAt: new Date(),
      },
    },
  );
}

// SSLCommerz refund নিশ্চিত হলে payment refunded করা হয়।
export async function markSslcommerzPaymentRefunded(
  paymentId: ObjectId,
  refundRefId: string,
  refundStatus: string,
): Promise<boolean> {
  const result = await paymentsCollection.updateOne(
    { _id: paymentId, status: { $in: ["pending", "paid", "failed"] } },
    {
      $set: {
        status: "refunded",
        "gatewayResponse.sslcommerzRefundRefId": refundRefId,
        "gatewayResponse.sslcommerzRefundStatus": refundStatus,
        "gatewayResponse.refundRequired": false,
        updatedAt: new Date(),
      },
    },
  );
  return result.modifiedCount === 1;
}

// Stripe refund সফল হলে payment-এর refund summary ও status সংরক্ষণ করা হয়।
export async function markPaymentRefunded(
  paymentId: ObjectId,
  refundId: string,
  refundStatus: string,
): Promise<boolean> {
  const result = await paymentsCollection.updateOne(
    { _id: paymentId, status: { $in: ["pending", "paid", "failed"] } },
    {
      $set: {
        status: "refunded",
        "gatewayResponse.stripeRefundId": refundId,
        "gatewayResponse.stripeRefundStatus": refundStatus,
        "gatewayResponse.refundRequired": false,
        updatedAt: new Date(),
      },
    },
  );
  return result.modifiedCount === 1;
}

// পরবর্তী callback-এ paid order-এর processing আবার চালানো যায়।
export async function markPaymentFulfilled(
  paymentId: ObjectId,
): Promise<boolean> {
  const result = await paymentsCollection.updateOne(
    {
      _id: paymentId,
      status: "paid",
      "gatewayResponse.fulfillmentStatus": "processing",
      "gatewayResponse.refundRequired": { $ne: true },
    },
    {
      $set: {
        "gatewayResponse.fulfillmentStatus": "complete",
        updatedAt: new Date(),
      },
    },
  );
  return result.modifiedCount === 1;
}

// order-কে confirmed করে, আগে সম্পন্ন হলে একই অবস্থায় রাখে।
export async function confirmOrderForPayment(
  orderId: ObjectId,
  amount: number,
): Promise<boolean> {
  const existingOrder = await ordersCollection.findOne({ _id: orderId });
  if (!existingOrder || existingOrder.amount !== amount) {
    return false;
  }
  if (
    existingOrder.paymentStatus === "paid" &&
    ["confirmed", "shipped", "delivered"].includes(existingOrder.status)
  ) {
    return true;
  }

  const now = new Date();
  const result = await ordersCollection.updateOne(
    {
      _id: orderId,
      amount,
      status: "pending",
      paymentStatus: "unpaid",
    },
    {
      $set: {
        status: "confirmed",
        paymentStatus: "paid",
        updatedAt: now,
      },
      $push: { statusHistory: { status: "confirmed", date: now } },
    },
  );
  return result.modifiedCount === 1;
}

// listing active হলে sold হয়, একই order আগে sold করলে callback আবার চলতে পারে।
export async function markListingSold(
  listingId: ObjectId,
  orderId: ObjectId,
): Promise<"sold" | "same-order" | "unavailable"> {
  const result = await orderListingsCollection.updateOne(
    { _id: listingId, status: "active", isDeleted: { $ne: true } },
    {
      $set: {
        status: "sold",
        soldOrderId: orderId,
        updatedAt: new Date(),
      },
    },
  );
  if (result.modifiedCount === 1) {
    return "sold";
  }

  const sameOrderListing = await orderListingsCollection.findOne({
    _id: listingId,
    status: "sold",
    soldOrderId: orderId,
  });
  return sameOrderListing ? "same-order" : "unavailable";
}

// refunded order history-তে refund ধাপ যোগ করা হয়।
export async function markOrderRefunded(
  orderId: ObjectId,
  onlyIfNotPaid: boolean,
): Promise<void> {
  const filter: Filter<OrderDocument> = {
    _id: orderId,
    status: { $ne: "refunded" },
  };
  if (onlyIfNotPaid) {
    filter.paymentStatus = { $ne: "paid" };
  }

  const now = new Date();
  await ordersCollection.updateOne(
    filter,
    {
      $set: {
        status: "refunded",
        paymentStatus: "refunded",
        updatedAt: now,
      },
      $push: { statusHistory: { status: "refunded", date: now } },
    },
  );
}

// refund-এর পর বিক্রি হওয়া listing আবার active করা হয়।
export async function reactivateListing(
  listingId: ObjectId,
  orderId: ObjectId,
): Promise<void> {
  await orderListingsCollection.updateOne(
    { _id: listingId, status: "sold", soldOrderId: orderId },
    {
      $set: { status: "active", updatedAt: new Date() },
      $unset: { soldOrderId: "" },
    },
  );
}

// buyer-এর payment তালিকা order মালিকানা দিয়ে সীমিত করা হয়।
export async function getPaymentsByBuyer(
  buyerIdText: string,
): Promise<PaymentDocument[]> {
  const buyerId = new ObjectId(buyerIdText);
  return paymentsCollection
    .aggregate<PaymentDocument>([
      {
        $lookup: {
          from: "orders",
          localField: "orderId",
          foreignField: "_id",
          as: "order",
        },
      },
      { $unwind: "$order" },
      { $match: { "order.buyerId": buyerId } },
      { $sort: { createdAt: -1 } },
      { $unset: "order" },
    ])
    .toArray();
}

// seller-এর payment তালিকা order মালিকানা দিয়ে সীমিত করা হয়।
export async function getPaymentsBySeller(
  sellerIdText: string,
): Promise<PaymentDocument[]> {
  const sellerId = new ObjectId(sellerIdText);
  return paymentsCollection
    .aggregate<PaymentDocument>([
      {
        $lookup: {
          from: "orders",
          localField: "orderId",
          foreignField: "_id",
          as: "order",
        },
      },
      { $unwind: "$order" },
      { $match: { "order.sellerId": sellerId } },
      { $sort: { createdAt: -1 } },
      { $unset: "order" },
    ])
    .toArray();
}

// admin-এর payment তালিকায় order, buyer ও seller যুক্ত করা হয়।
export async function getAllPayments(): Promise<AdminPaymentRecord[]> {
  return paymentsCollection
    .aggregate<AdminPaymentRecord>([
      {
        $lookup: {
          from: "orders",
          localField: "orderId",
          foreignField: "_id",
          as: "order",
        },
      },
      {
        $unwind: {
          path: "$order",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "order.buyerId",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, email: 1, profileImage: 1 } }],
          as: "buyerDocuments",
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "order.sellerId",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, email: 1, profileImage: 1 } }],
          as: "sellerDocuments",
        },
      },
      {
        $set: {
          buyer: { $arrayElemAt: ["$buyerDocuments", 0] },
          seller: { $arrayElemAt: ["$sellerDocuments", 0] },
        },
      },
      { $unset: ["buyerDocuments", "sellerDocuments"] },
      { $sort: { createdAt: -1 } },
    ])
    .toArray();
}
