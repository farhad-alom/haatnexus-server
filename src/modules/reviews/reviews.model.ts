import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";

// review ডকুমেন্টের ফিল্ডের ধরন নির্ধারণ করা হয়।
export interface ReviewDocument {
  _id: ObjectId;
  orderId: ObjectId;
  reviewerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  rating: number;
  comment: string;
  createdAt: Date;
}

// public review response-এর reviewer তথ্য রাখা হয়।
export interface PublicReview {
  _id: ObjectId;
  orderId: ObjectId;
  reviewerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  rating: number;
  comment: string;
  createdAt: Date;
  reviewer: {
    _id: ObjectId;
    name: string;
    image?: string;
  } | null;
  listing?: {
    _id: ObjectId;
    title: string;
  } | null;
}

// reviews ও users/listings/orders কালেকশনের রেফারেন্স রাখা হয়।
export const reviewsCollection = db.collection<ReviewDocument>("reviews");
export const reviewOrdersCollection = db.collection("orders");
export const reviewUsersCollection = db.collection("users");
export const reviewListingsCollection = db.collection("listings");
