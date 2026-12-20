import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded";
export type PaymentStatus = "unpaid" | "paid" | "failed" | "refunded";

// অর্ডারের ঠিকানার প্রয়োজনীয় তথ্য রাখা হয়।
export interface ShippingAddress {
  name: string;
  phone: string;
  address: string;
  city: string;
}

// অর্ডারের সময়কার listing তথ্য আলাদা করে রাখা হয়।
export interface ListingSnapshot {
  title: string;
  image: string;
  price: number;
}

// অর্ডারের status পরিবর্তনের সময়রেখা রাখা হয়।
export interface OrderStatusHistoryEntry {
  status: OrderStatus;
  date: Date;
}

// অর্ডার ডকুমেন্টের ফিল্ডের ধরন নির্ধারণ করা হয়।
export interface OrderDocument {
  _id: ObjectId;
  buyerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  amount: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  shippingAddress: ShippingAddress;
  listingSnapshot: ListingSnapshot;
  statusHistory: OrderStatusHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

// অর্ডার তৈরির জন্য listing থেকে প্রয়োজনীয় তথ্য নেওয়া হয়।
export interface OrderListingReference {
  _id: ObjectId;
  title: string;
  images: string[];
  price: number;
  sellerId: ObjectId;
  status: string;
  isDeleted?: boolean;
  soldOrderId?: ObjectId;
}

// orders ও listings কালেকশনের রেফারেন্স রাখা হয়।
export const ordersCollection = db.collection<OrderDocument>("orders");
export const orderListingsCollection =
  db.collection<OrderListingReference>("listings");
