import type { Request, Response } from "express";
import { sendResponse } from "../../utils/sendResponse.js";
import { uploadImageToImgBB } from "./upload.service.js";

// প্রতি IP প্রতি মিনিটে কতবার আপলোড হয়েছে সেটার হিসাব
const uploadLimits = new Map<string, { count: number; resetAt: number }>();

// base64 সাইজ (bytes) বের করার হেল্পার
function getBase64SizeInBytes(base64Text: string): number {
  const padding = base64Text.endsWith("==") ? 2 : base64Text.endsWith("=") ? 1 : 0;
  return Math.floor((base64Text.length * 3) / 4) - padding;
}

// সিম্পল in-memory rate limit
function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const oneMinute = 60 * 1000;
  const existing = uploadLimits.get(ip);

  // নতুন উইন্ডো শুরু
  if (!existing || now > existing.resetAt) {
    uploadLimits.set(ip, { count: 1, resetAt: now + oneMinute });
    return false;
  }

  // লিমিট crossed হলে block
  if (existing.count >= 10) {
    return true;
  }

  existing.count += 1;
  return false;
}

// ইমেজ আপলোড কন্ট্রোলার
export async function handleUploadImage(req: Request, res: Response) {
  try {
    const ip = req.ip || req.socket.remoteAddress || "unknown";

    // rate limit চেক
    if (isRateLimited(ip)) {
      return sendResponse(res, 429, false, "Too many upload requests. Please try again later.");
    }

    const image = req.body?.image;

    // image আছে কিনা চেক
    if (!image || typeof image !== "string") {
      return sendResponse(res, 400, false, "Image is required");
    }

    const trimmed = image.trim();
    if (!trimmed) {
      return sendResponse(res, 400, false, "Image is required");
    }

    // data URL হলে শুধু base64 অংশ নেওয়া
    let base64Data = trimmed;
    const dataUrlMatch = trimmed.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/);
    if (dataUrlMatch) {
      base64Data = dataUrlMatch[1];
    } else if (trimmed.startsWith("data:")) {
      return sendResponse(res, 400, false, "Invalid image format");
    }

    // base64 ফরম্যাট চেক
    const base64Pattern = /^(?:[A-Za-z0-9+/]+={0,2})$/;
    if (!base64Pattern.test(base64Data)) {
      return sendResponse(res, 400, false, "Image must be a valid base64 string");
    }

    const sizeInBytes = getBase64SizeInBytes(base64Data);
    const maxSize = 5 * 1024 * 1024;

    // 5MB সাইজ লিমিট চেক
    if (sizeInBytes > maxSize) {
      return sendResponse(res, 400, false, "Image size must be under 5 MB");
    }

    // ImgBB তে আপলোড
    const url = await uploadImageToImgBB(base64Data);

    return sendResponse(res, 200, true, "Image uploaded successfully", { url });
  } catch (error) {
    // API key না থাকলে পরিষ্কার মেসেজ
    if (error instanceof Error && error.message === "IMGBB_API_KEY is missing") {
      return sendResponse(res, 500, false, "Image upload is not configured");
    }

    return sendResponse(res, 500, false, "Image upload failed");
  }
}
