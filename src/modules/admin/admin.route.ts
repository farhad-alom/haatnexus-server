import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import { onlyAdmin } from "../../middlewares/roles.js";
import {
  handleBanUser,
  handleApproveSeller,
  handleGetAdminOrderDetails,
  handleGetAdminOrders,
  handleGetAdminSellerDetails,
  handleGetAdminSellers,
  handleGetAdminUserDetails,
  handleGetAdminUsers,
  handlePromoteUser,
  handleRejectSeller,
  handleSuspendSeller,
  handleUnbanUser,
} from "./admin.controller.js";

const router = Router();

// admin router-এর бүх endpoint admin token-оор хамгаалагдана।
router.use(verifyToken, onlyAdmin);

router.get("/users", handleGetAdminUsers);
router.get("/users/:id", handleGetAdminUserDetails);
router.patch("/users/:id/ban", handleBanUser);
router.patch("/users/:id/unban", handleUnbanUser);
router.patch("/users/:id/promote", handlePromoteUser);

router.get("/sellers", handleGetAdminSellers);
router.get("/sellers/:id", handleGetAdminSellerDetails);
router.patch("/sellers/:id/approve", handleApproveSeller);
router.patch("/sellers/:id/reject", handleRejectSeller);
router.patch("/sellers/:id/suspend", handleSuspendSeller);

router.get("/orders", handleGetAdminOrders);
router.get("/orders/:id", handleGetAdminOrderDetails);

export default router;
