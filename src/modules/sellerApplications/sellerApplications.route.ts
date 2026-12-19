import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import { anyLoggedIn, onlyAdmin } from "../../middlewares/roles.js";
import {
  handleApproveSellerApplication,
  handleCreateSellerApplication,
  handleGetAllSellerApplications,
  handleGetMySellerApplication,
  handleRejectSellerApplication,
} from "./sellerApplications.controller.js";

// sellerApplications মডিউলের রাউটার
const router = Router();

// লগইন করা ইউজারের আবেদন জমা ও নিজের সর্বশেষ আবেদন দেখা
router.post("/", verifyToken, anyLoggedIn, handleCreateSellerApplication);
router.get("/me", verifyToken, anyLoggedIn, handleGetMySellerApplication);

// শুধু অ্যাডমিন: সব আবেদন দেখা এবং approve / reject করা
router.get("/", verifyToken, onlyAdmin, handleGetAllSellerApplications);
router.patch("/:id/approve", verifyToken, onlyAdmin, handleApproveSellerApplication);
router.patch("/:id/reject", verifyToken, onlyAdmin, handleRejectSellerApplication);

export default router;
