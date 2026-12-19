import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";

export type SellerApplicationStatus = "pending" | "approved" | "rejected";

// sellerApplications কালেকশনের ডকুমেন্ট টাইপ
export interface SellerApplicationDocument {
  _id: ObjectId;
  userId: ObjectId;
  businessName: string;
  businessDescription: string;
  nidOrDocument: string;
  status: SellerApplicationStatus;
  reviewedBy?: ObjectId;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt?: Date;
}

// নতুন আবেদন তৈরির ইনপুট টাইপ
export interface CreateSellerApplicationInput {
  userId: string;
  businessName: string;
  businessDescription: string;
  nidOrDocument: string;
}

// অ্যাডমিন তালিকায় ইউজারের সংক্ষিপ্ত তথ্যসহ আবেদনের টাইপ
export interface SellerApplicationWithUser extends SellerApplicationDocument {
  applicant?: {
    _id: ObjectId;
    name: string;
    email: string;
    profileImage?: string;
    role: string;
    sellerStatus?: string;
  };
}

// sellerApplications ও users কালেকশন রেফারেন্স
export const sellerApplicationsCollection =
  db.collection<SellerApplicationDocument>("sellerApplications");
export const usersCollection = db.collection("users");
