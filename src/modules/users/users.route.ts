import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import { anyLoggedIn } from "../../middlewares/roles.js";
import { handleGetMe, handleUpdateMe } from "./users.controller.js";

// users মডিউলের রাউটার
const router = Router();

// নিজের প্রোফাইল দেখা ও আপডেট করা (শুধু লগইন করা ইউজার)
router.get("/me", verifyToken, anyLoggedIn, handleGetMe);
router.patch("/me", verifyToken, anyLoggedIn, handleUpdateMe);

export default router;
