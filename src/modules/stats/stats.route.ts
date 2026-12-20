import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import {
  anyLoggedIn,
  onlyAdmin,
  onlySeller,
} from "../../middlewares/roles.js";
import {
  handleGetAdminStats,
  handleGetSellerStats,
  handleGetUserStats,
} from "./stats.controller.js";

const router = Router();

router.get("/user", verifyToken, anyLoggedIn, handleGetUserStats);
router.get("/seller", verifyToken, onlySeller, handleGetSellerStats);
router.get("/admin", verifyToken, onlyAdmin, handleGetAdminStats);

export default router;
