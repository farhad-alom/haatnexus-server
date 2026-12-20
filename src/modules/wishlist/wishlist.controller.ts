import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { sendResponse } from "../../utils/sendResponse.js";
import {
  addWishlistListing,
  getWishlistListings,
  removeWishlistListing,
} from "./wishlist.service.js";

// wishlist listing id-র route parameter যাচাই করে add করা হয়।
export async function handleAddWishlist(req: Request, res: Response) {
  const listingId = typeof req.params.listingId === "string"
    ? req.params.listingId
    : "";
  if (!ObjectId.isValid(listingId)) {
    return sendResponse(res, 400, false, "Invalid listing id");
  }

  try {
    const result = await addWishlistListing(req.user!.id, listingId);
    if (result === "unavailable") {
      return sendResponse(res, 404, false, "Active listing not found");
    }
    return sendResponse(res, 200, true, "Listing added to wishlist");
  } catch {
    return sendResponse(res, 500, false, "Failed to update wishlist");
  }
}

// wishlist থেকে listing remove করা হয়।
export async function handleRemoveWishlist(req: Request, res: Response) {
  const listingId = typeof req.params.listingId === "string"
    ? req.params.listingId
    : "";
  if (!ObjectId.isValid(listingId)) {
    return sendResponse(res, 400, false, "Invalid listing id");
  }

  try {
    await removeWishlistListing(req.user!.id, listingId);
    return sendResponse(res, 200, true, "Listing removed from wishlist");
  } catch {
    return sendResponse(res, 500, false, "Failed to update wishlist");
  }
}

// login user-এর active wishlist listing আনা হয়।
export async function handleGetWishlist(req: Request, res: Response) {
  try {
    const listings = await getWishlistListings(req.user!.id);
    return sendResponse(res, 200, true, "Wishlist retrieved", listings);
  } catch {
    return sendResponse(res, 500, false, "Failed to retrieve wishlist");
  }
}
