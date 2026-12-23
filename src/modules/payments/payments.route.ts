import express, { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import { onlyAdmin, onlySeller } from "../../middlewares/roles.js";
import {
  handleCreateCheckout,
  handleGetCheckoutQuote,
  handleGetAllPayments,
  handleGetMyPayments,
  handleGetSellerPayments,
  handlePaymentCallback,
  handleRefundPayment,
  handleResolveRiskPayment,
  handleDownloadPaymentReceipt,
  handleSslcommerzSuccess,
  handleSslcommerzFail,
  handleSslcommerzCancel,
  handleSslcommerzIpn,
} from "./payments.controller.js";

// buyer, seller, admin এবং Stripe/SSLCommerz callback route তৈরি করা হয়।
const router = Router();
const sslcommerzParser = express.urlencoded({ extended: false });

// Stripe browser callback-এ session server-side যাচাই হয়।
router.get("/callback", handlePaymentCallback);

// SSLCommerz public callback ও IPN route-এ form-urlencoded body parse করা হয়।
router.post("/sslcommerz/success", sslcommerzParser, handleSslcommerzSuccess);
router.post("/sslcommerz/fail", sslcommerzParser, handleSslcommerzFail);
router.post("/sslcommerz/cancel", sslcommerzParser, handleSslcommerzCancel);
router.post("/sslcommerz/ipn", sslcommerzParser, handleSslcommerzIpn);

// buyer নিজের order-এর checkout ও payments ব্যবহার করে।
router.get("/quote", verifyToken, handleGetCheckoutQuote);
router.post("/checkout", verifyToken, handleCreateCheckout);
router.get("/mine", verifyToken, handleGetMyPayments);
router.get("/:orderId/receipt", verifyToken, handleDownloadPaymentReceipt);

// approved seller নিজের sales payment দেখে।
router.get("/sales", verifyToken, onlySeller, handleGetSellerPayments);

// admin সব payment দেখে এবং refund পরিচালনা করে।
router.get("/", verifyToken, onlyAdmin, handleGetAllPayments);
router.patch("/:orderId/refund", verifyToken, onlyAdmin, handleRefundPayment);
router.patch("/:orderId/resolve-risk", verifyToken, onlyAdmin, handleResolveRiskPayment);

export default router;
