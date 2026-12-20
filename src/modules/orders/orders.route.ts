import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import { onlySeller } from "../../middlewares/roles.js";
import {
  handleCancelOrder,
  handleCreateOrder,
  handleDeliverOrder,
  handleGetMyOrders,
  handleGetOrder,
  handleGetSales,
  handleShipOrder,
} from "./orders.controller.js";

// authenticated order ও sales route তৈরি করা হয়।
const router = Router();

// buyer হিসেবে order তৈরি ও নিজের order দেখা হয়।
router.post("/", verifyToken, handleCreateOrder);
router.get("/mine", verifyToken, handleGetMyOrders);

// approved seller নিজের sales এবং shipping action চালায়।
router.get("/sales", verifyToken, onlySeller, handleGetSales);
router.patch("/:id/ship", verifyToken, onlySeller, handleShipOrder);

// buyer বা seller order delivered করতে এবং buyer/admin cancel করতে পারে।
router.patch("/:id/deliver", verifyToken, handleDeliverOrder);
router.patch("/:id/cancel", verifyToken, handleCancelOrder);

// নির্দিষ্ট order-এর মালিক বা admin details দেখতে পারে।
router.get("/:id", verifyToken, handleGetOrder);

export default router;
