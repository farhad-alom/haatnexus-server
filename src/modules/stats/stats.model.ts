import type { Document, ObjectId } from "mongodb";
import { db } from "../../config/db.js";

export interface UserStatsResponse {
  totalOrders: number;
  totalAmountSpent: number;
  wishlistCount: number;
  recentOrders: Document[];
  recentReviews: Document[];
}

export interface SellerStatsResponse {
  listingsByStatus: {
    active: number;
    pending: number;
    sold: number;
  };
  totalOrdersReceived: number;
  totalSalesRevenue: number;
  pendingShipments: number;
  recentOrders: Document[];
  monthlyRevenueTrend: Array<{ month: string; revenue: number }>;
  monthlyOrderTrend: Array<{ month: string; orders: number }>;
}

export interface StatsOrderRecord extends Document {
  _id: ObjectId;
  buyerId: ObjectId;
  sellerId: ObjectId;
  amount: number;
  status: string;
  paymentStatus: string;
  createdAt: Date;
}

export const statsOrdersCollection =
  db.collection<StatsOrderRecord>("orders");
export const statsListingsCollection = db.collection("listings");
export const statsUsersCollection = db.collection("users");
export const statsReviewsCollection = db.collection("reviews");
