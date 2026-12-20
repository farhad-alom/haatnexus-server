import type { Request, Response } from "express";
import { sendResponse } from "../../utils/sendResponse.js";
import {
  getAdminStats,
  getSellerStats,
  getUserStats,
} from "./stats.service.js";

// login user-এর dashboard stats aggregation result পাঠানো হয়।
export async function handleGetUserStats(req: Request, res: Response) {
  try {
    const stats = await getUserStats(req.user!.id);
    return sendResponse(res, 200, true, "User statistics retrieved", stats);
  } catch (error) {
    console.error("Get user statistics failed:", error);
    return sendResponse(res, 500, false, "Failed to retrieve user statistics");
  }
}

// approved seller-এর dashboard stats aggregation result পাঠানো হয়।
export async function handleGetSellerStats(req: Request, res: Response) {
  try {
    const stats = await getSellerStats(req.user!.id);
    return sendResponse(res, 200, true, "Seller statistics retrieved", stats);
  } catch (error) {
    console.error("Get seller statistics failed:", error);
    return sendResponse(res, 500, false, "Failed to retrieve seller statistics");
  }
}

// admin dashboard-এর aggregation statistics response-এ পাঠানো হয়।
export async function handleGetAdminStats(_req: Request, res: Response) {
  try {
    const stats = await getAdminStats();
    return sendResponse(res, 200, true, "Admin statistics retrieved", stats);
  } catch (error) {
    console.error("Get admin statistics failed:", error);
    return sendResponse(res, 500, false, "Failed to retrieve admin statistics");
  }
}
