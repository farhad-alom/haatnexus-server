/// <reference path="../types/express.d.ts" />
import type { NextFunction, Request, Response } from "express";
import { sendResponse } from "../utils/sendResponse.js";

// লগইন করা যেকোনো ইউজার অনুমোদিত
export function anyLoggedIn(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return sendResponse(res, 401, false, "Unauthorized: Login required");
  }

  return next();
}

// শুধু admin রোল অনুমোদিত
export function onlyAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return sendResponse(res, 401, false, "Unauthorized: Login required");
  }

  if (req.user.role !== "admin") {
    return sendResponse(res, 403, false, "Forbidden: Admin access required");
  }

  return next();
}

// ক্রেতা (user বা seller উভয়ই) রুট ব্যবহার করতে পারবে
export function onlyUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return sendResponse(res, 401, false, "Unauthorized: Login required");
  }

  if (req.user.role !== "user" && req.user.role !== "seller") {
    return sendResponse(res, 403, false, "Forbidden: Buyer access required");
  }

  return next();
}

// শুধু অনুমোদিত (approved) seller রুট ব্যবহার করতে পারবে
export function onlySeller(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return sendResponse(res, 401, false, "Unauthorized: Login required");
  }

  if (req.user.role !== "seller" || req.user.sellerStatus !== "approved") {
    return sendResponse(res, 403, false, "Forbidden: Approved seller access required");
  }

  return next();
}
