/// <reference path="../types/express.d.ts" />
import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { db } from "../config/db.js";
import { sendResponse } from "../utils/sendResponse.js";

interface AuthUserRecord {
  _id: ObjectId;
  email: string;
  role?: string;
  sellerStatus?: string;
  isBanned?: boolean;
}

const betterAuthUrl = (process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(
  /\/+$/,
  ""
);

// BetterAuth JWKS এন্ডপয়েন্ট থেকে পাবলিক কী লোড করা হবে
const jwks = createRemoteJWKSet(new URL(`${betterAuthUrl}/api/auth/jwks`));

// Bearer JWT টোকেন যাচাই ও ফ্রেশ ইউজার লোড করার মিডলওয়্যার
export async function verifyToken(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;

    // Authorization হেডার আছে কিনা চেক
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return sendResponse(res, 401, false, "Unauthorized: Missing or invalid token");
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return sendResponse(res, 401, false, "Unauthorized: Token is empty");
    }

    // JWKS দিয়ে টোকেন, issuer এবং audience যাচাই
    const { payload } = await jwtVerify(token, jwks, {
      issuer: betterAuthUrl,
      audience: betterAuthUrl,
    });

    const userId =
      typeof payload.sub === "string"
        ? payload.sub
        : typeof payload.id === "string"
          ? payload.id
          : "";

    if (!userId || !ObjectId.isValid(userId)) {
      return sendResponse(res, 401, false, "Unauthorized: Invalid token subject");
    }

    // ডাটাবেস থেকে সবসময় ফ্রেশ ইউজার তথ্য (role, sellerStatus, isBanned) নেওয়া
    const user = await db
      .collection<AuthUserRecord>("users")
      .findOne({ _id: new ObjectId(userId) });

    if (!user) {
      return sendResponse(res, 403, false, "Forbidden: User account not found");
    }

    if (user.isBanned === true) {
      return sendResponse(res, 403, false, "Forbidden: Your account has been banned");
    }

    // রিকোয়েস্টে ইউজারের প্রয়োজনীয় তথ্য যোগ করা
    req.user = {
      id: user._id.toString(),
      email: user.email,
      role: user.role || "user",
      sellerStatus: user.sellerStatus,
    };

    return next();
  } catch {
    return sendResponse(res, 401, false, "Unauthorized: Invalid or expired token");
  }
}

// token থাকলে যাচাই করে, না থাকলে public route চালাতে দেওয়া হয়।
export function optionalVerifyToken(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (!req.headers.authorization) {
    return next();
  }

  return verifyToken(req, res, next);
}
