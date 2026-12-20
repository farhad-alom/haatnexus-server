import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import { onlySeller } from "../../middlewares/roles.js";
import {
  handleCreateListing,
  handleDeleteListing,
  handleGetMyListings,
  handleUpdateListing,
} from "./listings.controller.js";

// listings মডিউলের seller route তৈরি করা হয়।
const router = Router();

// সব listing route-এ approved seller যাচাই করা হয়।
router.use(verifyToken, onlySeller);

// seller নিজের listing তৈরি, দেখা, সম্পাদনা ও soft delete করতে পারে।
router.post("/", handleCreateListing);
router.get("/mine", handleGetMyListings);
router.patch("/:id", handleUpdateListing);
router.delete("/:id", handleDeleteListing);

export default router;
