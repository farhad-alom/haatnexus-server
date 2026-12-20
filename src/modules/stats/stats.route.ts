import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import { anyLoggedIn, onlySeller } from "../../middlewares/roles.js";
import {
  handleGetSellerStats,
  handleGetUserStats,
} from "./stats.controller.js";

const router = Router();

router.get("/user", verifyToken, anyLoggedIn, handleGetUserStats);
router.get("/seller", verifyToken, onlySeller, handleGetSellerStats);

export default router;
