import type { OrderDocument } from "../orders/orders.model.js";
import type { PaymentDocument } from "./payments.model.js";

export interface SslcommerzBuyerInfo {
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
}

export interface SslcommerzSessionResult {
  gatewayPageUrl: string;
  sessionKey: string;
}

export interface SslcommerzValidationResult {
  status: string;
  tran_id?: string;
  val_id?: string;
  bank_tran_id?: string;
  amount?: string | number;
  currency_type?: string;
  currency?: string;
  risk_level?: string | number;
  risk_title?: string;
  error?: string;
}

export interface SslcommerzTranQueryResult {
  APIConnect?: string;
  no_of_trans_found?: number | string;
  element?: SslcommerzValidationResult[];
}

export interface SslcommerzRefundResult {
  APIConnect?: string;
  bank_tran_id?: string;
  trans_id?: string;
  refund_ref_id?: string;
  status?: string;
  errorReason?: string;
}

export interface SslcommerzRefundStatusResult {
  APIConnect?: string;
  bank_tran_id?: string;
  tran_id?: string;
  refund_ref_id?: string;
  status?: string;
  errorReason?: string;
  initiated_on?: string;
  refunded_on?: string;
}

const SSLCOMMERZ_MIN_BDT = 10;
const SSLCOMMERZ_MAX_BDT = 500000;

// env থেকে SSLCommerz কনফিগারেশন ও base URL বের করা হয়।
function getSslcommerzConfig(): {
  storeId: string;
  storePassword: string;
  baseUrl: string;
} {
  const storeId = process.env.SSLCOMMERZ_STORE_ID?.trim();
  const storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD?.trim();
  if (!storeId || !storePassword) {
    throw new Error("SSLCommerz credentials are not configured");
  }

  const isLive = process.env.SSLCOMMERZ_IS_LIVE?.trim().toLowerCase() === "true";
  const baseUrl = isLive
    ? "https://securepay.sslcommerz.com"
    : "https://sandbox.sslcommerz.com";

  return { storeId, storePassword, baseUrl };
}

// server URL env থেকে নিয়ে trailing slash সরানো হয়।
function getServerBaseUrl(): string {
  return (
    process.env.SERVER_URL ||
    `http://localhost:${process.env.PORT || "5000"}`
  ).replace(/\/+$/, "");
}

// SSLCommerz-এর BDT সীমা (10 থেকে 500,000 BDT) যাচাই করে minor unit বের করা হয়।
export function getSslcommerzChargeAmount(
  amountBdt: number,
): { currency: "bdt"; amountMinor: number } {
  const amountMinor = Math.round(amountBdt * 100);
  if (
    !Number.isFinite(amountBdt) ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    Math.abs(amountBdt * 100 - amountMinor) > 0.000001
  ) {
    throw new Error("The BDT order amount must have at most two decimal places");
  }

  if (amountBdt < SSLCOMMERZ_MIN_BDT) {
    throw new Error(
      `SSLCommerz requires a minimum payment of BDT ${SSLCOMMERZ_MIN_BDT}`,
    );
  }
  if (amountBdt > SSLCOMMERZ_MAX_BDT) {
    throw new Error(
      `SSLCommerz supports a maximum payment of BDT ${SSLCOMMERZ_MAX_BDT.toLocaleString("en-US")} per transaction`,
    );
  }

  return { currency: "bdt", amountMinor };
}

// SSLCommerz v4 সেশন তৈরি করে GatewayPageURL ও sessionkey ফেরত দেওয়া হয়।
export async function createSslcommerzSession(
  payment: PaymentDocument,
  order: OrderDocument,
  buyer: SslcommerzBuyerInfo,
): Promise<SslcommerzSessionResult> {
  const { storeId, storePassword, baseUrl } = getSslcommerzConfig();
  const serverUrl = getServerBaseUrl();

  const payload = new URLSearchParams({
    store_id: storeId,
    store_passwd: storePassword,
    total_amount: payment.amount.toFixed(2),
    currency: "BDT",
    tran_id: payment.transactionId,
    success_url: `${serverUrl}/api/payments/sslcommerz/success`,
    fail_url: `${serverUrl}/api/payments/sslcommerz/fail`,
    cancel_url: `${serverUrl}/api/payments/sslcommerz/cancel`,
    ipn_url: `${serverUrl}/api/payments/sslcommerz/ipn`,
    shipping_method: "NO",
    product_name: order.listingSnapshot.title.slice(0, 200),
    product_category: "Marketplace",
    product_profile: "general",
    cus_name: buyer.name.slice(0, 50),
    cus_email: buyer.email.slice(0, 50),
    cus_add1: buyer.address.slice(0, 50),
    cus_city: buyer.city.slice(0, 50),
    cus_postcode: "1000",
    cus_country: "Bangladesh",
    cus_phone: buyer.phone.slice(0, 20),
    value_a: order._id.toString(),
    value_b: payment.transactionId,
  });

  const response = await fetch(`${baseUrl}/gwprocess/v4/api.php`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: payload.toString(),
  });

  if (!response.ok) {
    throw new Error("SSLCommerz session request failed");
  }

  const data = (await response.json()) as {
    status?: string;
    GatewayPageURL?: string;
    sessionkey?: string;
    failedreason?: string;
  };

  if (
    data.status !== "SUCCESS" ||
    !data.GatewayPageURL ||
    !data.sessionkey
  ) {
    throw new Error(data.failedreason || "Could not create SSLCommerz session");
  }

  return {
    gatewayPageUrl: data.GatewayPageURL,
    sessionKey: data.sessionkey,
  };
}

// val_id দিয়ে SSLCommerz validation API থেকে পেমেন্ট যাচাই করা হয়।
export async function validateSslcommerzTransaction(
  valId: string,
): Promise<SslcommerzValidationResult> {
  const { storeId, storePassword, baseUrl } = getSslcommerzConfig();
  const query = new URLSearchParams({
    val_id: valId,
    store_id: storeId,
    store_passwd: storePassword,
    v: "1",
    format: "json",
  });

  const response = await fetch(
    `${baseUrl}/validator/api/validationserverAPI.php?${query.toString()}`,
    { method: "GET" },
  );
  if (!response.ok) {
    throw new Error("SSLCommerz validation request failed");
  }

  return (await response.json()) as SslcommerzValidationResult;
}

// tran_id দিয়ে SSLCommerz থেকে প্রকৃত transaction status জানা হয়।
export async function querySslcommerzByTranId(
  tranId: string,
): Promise<SslcommerzTranQueryResult> {
  const { storeId, storePassword, baseUrl } = getSslcommerzConfig();
  const query = new URLSearchParams({
    tran_id: tranId,
    store_id: storeId,
    store_passwd: storePassword,
    v: "1",
    format: "json",
  });

  const response = await fetch(
    `${baseUrl}/validator/api/merchantTransIDvalidationAPI.php?${query.toString()}`,
    { method: "GET" },
  );
  if (!response.ok) {
    throw new Error("SSLCommerz transaction query failed");
  }

  return (await response.json()) as SslcommerzTranQueryResult;
}

// bank_tran_id দিয়ে SSLCommerz refund অনুরোধ পাঠানো হয়।
export async function refundSslcommerzPayment(
  bankTranId: string,
  amountBdt: number,
  remarks: string,
  refeId: string,
): Promise<SslcommerzRefundResult> {
  const { storeId, storePassword, baseUrl } = getSslcommerzConfig();
  const query = new URLSearchParams({
    bank_tran_id: bankTranId,
    refund_amount: amountBdt.toFixed(2),
    refund_remarks: remarks.slice(0, 200),
    refe_id: refeId,
    store_id: storeId,
    store_passwd: storePassword,
    v: "1",
    format: "json",
  });

  const response = await fetch(
    `${baseUrl}/validator/api/merchantTransIDvalidationAPI.php?${query.toString()}`,
    { method: "GET" },
  );
  if (!response.ok) {
    throw new Error("SSLCommerz refund request failed");
  }

  return (await response.json()) as SslcommerzRefundResult;
}

// refund_ref_id দিয়ে SSLCommerz refund status যাচাই করা হয়।
export async function getSslcommerzRefundStatus(
  refundRefId: string,
): Promise<SslcommerzRefundStatusResult> {
  const { storeId, storePassword, baseUrl } = getSslcommerzConfig();
  const query = new URLSearchParams({
    refund_ref_id: refundRefId,
    store_id: storeId,
    store_passwd: storePassword,
    format: "json",
  });

  const response = await fetch(
    `${baseUrl}/validator/api/merchantTransIDvalidationAPI.php?${query.toString()}`,
    { method: "GET" },
  );
  if (!response.ok) {
    throw new Error("SSLCommerz refund status query failed");
  }

  return (await response.json()) as SslcommerzRefundStatusResult;
}
