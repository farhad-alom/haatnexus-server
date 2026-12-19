import type { NextFunction, Request, Response } from "express";
import { sendResponse } from "../utils/sendResponse.js";

// সব আনহ্যান্ডেল্ড এরর এখানে JSON হিসেবে যাবে
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
) {
  // প্রোডাকশনে স্ট্যাক ট্রেস ফাঁস করা হবে না
  if (process.env.NODE_ENV !== "production") {
    console.error(err);
  }

  return sendResponse(res, 500, false, "Internal server error");
}
