import { Router } from "express";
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
  handleDownloadPaymentReceipt,
} from "./payments.controller.js";

// buyer, seller, admin এবং Stripe callback route তৈরি করা হয়।
const router = Router();

// Stripe browser callback-এ session server-side যাচাই হয়।
router.get("/callback", handlePaymentCallback);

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

export default router;
