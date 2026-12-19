import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";

// ইউজার ডকুমেন্টের টাইপ (BetterAuth users কালেকশনের সাথে সামঞ্জস্যপূর্ণ)
export interface UserDocument {
  _id: ObjectId;
  name: string;
  email: string;
  profileImage?: string;
  role: "user" | "seller" | "admin";
  sellerStatus?: "pending" | "approved" | "rejected";
  phone?: string;
  address?: string;
  businessName?: string;
  businessDescription?: string;
  isBanned: boolean;
  wishlist: string[];
  createdAt?: Date;
  updatedAt?: Date;
}

// নিজের প্রোফাইল আপডেটের অনুমোদিত ফিল্ড
export interface UpdateMeInput {
  name?: string;
  profileImage?: string;
  phone?: string;
  address?: string;
  businessName?: string;
  businessDescription?: string;
}

// users কালেকশন রেফারেন্স
export const usersCollection = db.collection<UserDocument>("users");
