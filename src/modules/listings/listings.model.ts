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
  soldOrderId?: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

// public ও admin response-এর seller এবং category তথ্য রাখা হয়।
export interface ListingWithDetails extends ListingDocument {
  seller: {
    _id: ObjectId;
    name: string;
    businessName?: string;
    image?: string;
    location?: string;
    averageRating: number;
    reviewCount: number;
  } | null;
  category: {
    _id: ObjectId;
    name: string;
  } | null;
  averageRating: number;
  reviewCount: number;
}

// listing query-র sort এবং pagination তথ্য রাখা হয়।
export type ListingSort =
  | "newest"
  | "oldest"
  | "price_asc"
  | "price_desc"
  | "popular";

export interface ListingPage {
  items: ListingWithDetails[];
  total: number;
  page: number;
  totalPages: number;
}

// admin featured card-এর নিরাপদ field রাখা হয়।
export interface AdminFeaturedListing {
  _id: string;
  category: string;
  title: string;
  image: string;
  price: number;
  sellerName: string;
  salesCount: number;
  reason: "Pinned by admin" | "Top seller" | "Newest";
}

export interface PublicListingFilters {
  search?: string;
  categoryId?: ObjectId;
  minPrice?: number;
  maxPrice?: number;
  condition?: ListingCondition;
  location?: string;
  featured?: boolean;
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
  name: string;
}

// seller-এর public profile fields lookup-এর জন্য রাখা হয়।
interface SellerReference {
  _id: ObjectId;
  name: string;
  businessName?: string;
  profileImage?: string;
  address?: string;
}

// listings, categories, users ও orders কালেকশনের রেফারেন্স রাখা হয়।
export const listingsCollection = db.collection<ListingDocument>("listings");
export const categoriesCollection =
  db.collection<CategoryReference>("categories");
export const usersCollection = db.collection<SellerReference>("users");
export const ordersCollection = db.collection("orders");
