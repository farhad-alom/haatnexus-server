import type { Document, ObjectId } from "mongodb";
import type { ListingDocument } from "../listings/listings.model.js";
import { listingsCollection } from "../listings/listings.model.js";
import type { OrderDocument } from "../orders/orders.model.js";
import { ordersCollection } from "../orders/orders.model.js";
import type { SellerApplicationStatus } from "../sellerApplications/sellerApplications.model.js";
import { sellerApplicationsCollection } from "../sellerApplications/sellerApplications.model.js";
import type { UserDocument } from "../users/users.model.js";
import { usersCollection } from "../users/users.model.js";

// অ্যাডমিন তালিকার নিরাপদ ইউজার তথ্য নির্ধারণ করা হয়।
export interface AdminUserView extends Document {
  _id: ObjectId;
  name: string;
  email: string;
  role: UserDocument["role"];
  sellerStatus?: UserDocument["sellerStatus"];
  isBanned?: boolean;
  profileImage?: string;
  phone?: string;
  address?: string;
  businessName?: string;
  businessDescription?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

// pagination response-এর সাধারণ ধরন নির্ধারণ করা হয়।
export interface AdminPage<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// order query-র database filter-গুলো রাখা হয়।
export interface AdminOrderFilters {
  search?: string;
  status?: OrderDocument["status"];
  paymentStatus?: OrderDocument["paymentStatus"];
  dateFrom?: Date;
  dateTo?: Date;
}

// seller আবেদনের filter-এর অনুমোদিত মান রাখা হয়।
export type AdminSellerStatus = SellerApplicationStatus;

// অ্যাডমিন মডিউল বিদ্যমান টাইপ করা collection ব্যবহার করে।
export const adminUsersCollection = usersCollection;
export const adminListingsCollection = listingsCollection;
export const adminOrdersCollection = ordersCollection;
export const adminSellerApplicationsCollection = sellerApplicationsCollection;
export type AdminListingRecord = ListingDocument;
