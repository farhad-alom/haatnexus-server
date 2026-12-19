import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";

// ক্যাটাগরি ডকুমেন্টের টাইপ
export interface CategoryDocument {
  _id: ObjectId;
  name: string;
  description: string;
  image: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt?: Date;
}

// নতুন ক্যাটাগরি তৈরির ইনপুট টাইপ
export interface CreateCategoryInput {
  name: string;
  description: string;
  image: string;
  isActive: boolean;
}

// ক্যাটাগরি আপডেটের ইনপুট টাইপ
export interface UpdateCategoryInput {
  name?: string;
  description?: string;
  image?: string;
  isActive?: boolean;
}

// categories ও listings কালেকশন রেফারেন্স
export const categoriesCollection = db.collection<CategoryDocument>("categories");
export const listingsCollection = db.collection("listings");
