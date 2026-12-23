import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";
import type { OrderDocument } from "../orders/orders.model.js";

export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";
export type PaymentCurrency = "usd" | "bdt";
export type PaymentMethod = "stripe" | "sslcommerz";

// Stripe ও SSLCommerz-এর প্রয়োজনীয় ছোট reference-গুলো রাখা হয়।
export interface PaymentGatewayResponse {
  stripeSessionId?: string;
  stripePaymentIntentId?: string;
  stripeRefundId?: string;
  stripeRefundStatus?: string;
  sslcommerzSessionKey?: string;
  sslcommerzValId?: string;
  sslcommerzBankTranId?: string;
  sslcommerzRefundRefId?: string;
  sslcommerzRefundStatus?: string;
  sslcommerzRiskLevel?: number;
  riskActionLock?: "approve" | "refund";
  refundRequired?: boolean;
  refundOrderMode?: "always" | "if-unpaid";
  fulfillmentStatus?: "processing" | "complete";
}

// payment ডকুমেন্টের ফিল্ডের ধরন নির্ধারণ করা হয়।
export interface PaymentDocument {
  _id: ObjectId;
  orderId: ObjectId;
  transactionId: string;
  amount: number;
  currency: PaymentCurrency;
  chargeAmountMinor: number;
  method: PaymentMethod;
  status: PaymentStatus;
  gatewayResponse: PaymentGatewayResponse;
  createdAt: Date;
  updatedAt: Date;
}

// admin payment তালিকায় buyer ও seller-এর সংক্ষিপ্ত তথ্য রাখা হয়।
export interface PaymentUserSummary {
  _id: ObjectId;
  name?: string;
  email?: string;
  profileImage?: string;
}

export interface AdminPaymentRecord extends PaymentDocument {
  order: OrderDocument | null;
  buyer: PaymentUserSummary | null;
  seller: PaymentUserSummary | null;
}

// PDF receipt-এ প্রয়োজনীয় অল্প payment, order এবং user data রাখা হয়।
export interface PaymentReceiptData {
  transactionId: string;
  date: Date;
  amountBdt: number;
  currency: PaymentCurrency;
  amountUsd?: number;
  method: string;
  status: "paid";
  orderId: string;
  listingTitle: string;
  buyer: { name: string; email: string; address: string; phone: string };
  seller: { name: string; email: string; address: string };
}

// payments ও users কালেকশনের রেফারেন্স রাখা হয়।
export const paymentsCollection = db.collection<PaymentDocument>("payments");
