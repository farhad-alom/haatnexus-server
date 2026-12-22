import { Router } from "express";
import {
  optionalVerifyToken,
  verifyToken,
} from "../../middlewares/auth.js";
import { onlyAdmin, onlySeller } from "../../middlewares/roles.js";
import {
  handleAdminDeleteListing,
  handleApproveListing,
  handleCreateListing,
  handleDeleteListing,
  handleGetAdminListings,
  handleGetAdminFeaturedListings,
  handleGetListingDetails,
  handleGetMyListings,
  handleGetPublicListings,
  handleRejectListing,
  handleToggleFeaturedListing,
  handleUpdateListing,
} from "./listings.controller.js";

// public, seller এবং admin listing route তৈরি করা হয়।
const router = Router();

// public search, admin listing table ও seller-এর নিজের listing দেখা হয়।
router.get("/", handleGetPublicListings);
router.get("/featured/admin", verifyToken, onlyAdmin, handleGetAdminFeaturedListings);
router.get("/admin/all", verifyToken, onlyAdmin, handleGetAdminListings);
router.get("/mine", verifyToken, onlySeller, handleGetMyListings);
router.get("/:id", optionalVerifyToken, handleGetListingDetails);

// seller শুধু নিজের listing পরিচালনা করতে পারে।
router.post("/", verifyToken, onlySeller, handleCreateListing);
router.patch("/:id", verifyToken, onlySeller, handleUpdateListing);
router.delete("/:id", verifyToken, onlySeller, handleDeleteListing);

// admin pending listing review এবং moderation action চালায়।
router.patch("/:id/approve", verifyToken, onlyAdmin, handleApproveListing);
router.patch("/:id/reject", verifyToken, onlyAdmin, handleRejectListing);
router.patch("/:id/pin", verifyToken, onlyAdmin, handleToggleFeaturedListing);
router.delete("/:id/admin", verifyToken, onlyAdmin, handleAdminDeleteListing);

export default router;
