import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import { onlyAdmin, onlyUser } from "../../middlewares/roles.js";
import {
  handleCreateReview,
  handleDeleteReview,
  handleGetAllReviews,
  handleGetLatestReviews,
  handleGetMyReviews,
  handleGetSellerReviews,
} from "./reviews.controller.js";

// public এবং protected review route তৈরি করা হয়।
const router = Router();

router.get("/latest", handleGetLatestReviews);
router.get("/seller/:sellerId", handleGetSellerReviews);
router.get("/mine", verifyToken, onlyUser, handleGetMyReviews);
router.get("/", verifyToken, onlyAdmin, handleGetAllReviews);
router.post("/", verifyToken, onlyUser, handleCreateReview);
router.delete("/:id", verifyToken, onlyAdmin, handleDeleteReview);

export default router;
