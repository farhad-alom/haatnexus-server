import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";

export type ListingCondition = "new" | "like-new" | "used" | "refurbished";
export type ListingStatus = "pending" | "approved" | "rejected" | "sold" | "active";

// লিস্টিং ডকুমেন্টের ফিল্ডের ধরন নির্ধারণ করা হয়।
export interface ListingDocument {
  _id: ObjectId;
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: ObjectId;
  condition: ListingCondition;
  location: string;
  sellerId: ObjectId;
  status: ListingStatus;
  isFeatured: boolean;
  views: number;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// নতুন লিস্টিং তৈরির অনুমোদিত ইনপুট রাখা হয়।
export interface CreateListingInput {
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: ObjectId;
  condition: ListingCondition;
  location: string;
  sellerId: string;
}

// লিস্টিং আপডেটের অনুমোদিত ফিল্ড রাখা হয়।
export interface UpdateListingInput {
  title?: string;
  description?: string;
  images?: string[];
  price?: number;
  categoryId?: ObjectId;
  condition?: ListingCondition;
  location?: string;
}

// লিস্টিংয়ের category ও order রেফারেন্সের ধরন রাখা হয়।
interface CategoryReference {
  _id: ObjectId;
  isActive: boolean;
}

// listings, categories ও orders কালেকশনের রেফারেন্স রাখা হয়।
export const listingsCollection = db.collection<ListingDocument>("listings");
export const categoriesCollection =
  db.collection<CategoryReference>("categories");
export const ordersCollection = db.collection("orders");
