import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import {
  handleAddWishlist,
  handleGetWishlist,
  handleRemoveWishlist,
} from "./wishlist.controller.js";

const router = Router();

router.get("/", verifyToken, handleGetWishlist);
router.post("/:listingId", verifyToken, handleAddWishlist);
router.delete("/:listingId", verifyToken, handleRemoveWishlist);

export default router;
