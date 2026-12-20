import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";

export interface WishlistUserDocument {
  _id: ObjectId;
  wishlist?: unknown[];
}

export const wishlistUsersCollection =
  db.collection<WishlistUserDocument>("users");
export const wishlistListingsCollection = db.collection("listings");
