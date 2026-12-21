import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";

// সহকারী কেবল listing search-এর প্রয়োজনীয় field ব্যবহার করে।
export interface AssistantListingDocument {
  _id: ObjectId;
  title: string;
  description: string;
  images: string[];
  price: number;
  condition: string;
  location: string;
  categoryId: ObjectId;
  status: string;
  isDeleted?: boolean;
  isFeatured?: boolean;
  createdAt: Date;
}

// category lookup-এর নিরাপদ নাম রাখা হয়।
export interface AssistantCategoryDocument {
  _id: ObjectId;
  name: string;
  isActive: boolean;
}

// assistant প্রয়োজনীয় MongoDB collection references পায়।
export const assistantListingsCollection =
  db.collection<AssistantListingDocument>("listings");
export const assistantCategoriesCollection =
  db.collection<AssistantCategoryDocument>("categories");

// chat history-তে শুধু user ও assistant text রাখা হয়।
export interface AssistantHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

// frontend card-এর জন্য সীমিত listing field পাঠানো হয়।
export interface AssistantListingResult {
  id: string;
  title: string;
  price: number;
  image: string;
}

// assistant response-এর public shape নির্ধারণ করা হয়।
export interface AssistantChatResult {
  reply: string;
  listings: AssistantListingResult[];
}
