import type { Request, Response } from "express";
import { sendResponse } from "../../utils/sendResponse.js";
import type { UpdateMeInput } from "./users.model.js";
import { getUserById, updateUserById } from "./users.service.js";

// লগইন করা ইউজারের নিজের তথ্য রিটার্ন করা
export async function handleGetMe(req: Request, res: Response) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    const user = await getUserById(userId);
    if (!user) {
      return sendResponse(res, 404, false, "User not found");
    }

    return sendResponse(res, 200, true, "User profile fetched successfully", user);
  } catch {
    return sendResponse(res, 500, false, "Failed to fetch user profile");
  }
}

// লগইন করা ইউজারের নিজের প্রোফাইল আপডেট করা
export async function handleUpdateMe(req: Request, res: Response) {
  try {
    const userId = req.user?.id;
    const role = req.user?.role;
    if (!userId || !role) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      return sendResponse(res, 400, false, "Request body is required");
    }

    const updates: UpdateMeInput = {};

    // হাতে-কলমে ফিল্ড ভ্যালিডেশন
    if (body.name !== undefined) {
      if (typeof body.name !== "string" || body.name.trim().length < 2) {
        return sendResponse(res, 400, false, "Name must be at least 2 characters");
      }
      updates.name = body.name.trim();
    }

    if (body.profileImage !== undefined) {
      if (typeof body.profileImage !== "string" || !body.profileImage.trim()) {
        return sendResponse(res, 400, false, "Profile image must be a valid URL");
      }
      updates.profileImage = body.profileImage.trim();
    }

    if (body.phone !== undefined) {
      if (typeof body.phone !== "string") {
        return sendResponse(res, 400, false, "Phone must be a string");
      }
      updates.phone = body.phone.trim();
    }

    if (body.address !== undefined) {
      if (typeof body.address !== "string") {
        return sendResponse(res, 400, false, "Address must be a string");
      }
      updates.address = body.address.trim();
    }

    if (body.businessName !== undefined) {
      if (role !== "seller") {
        return sendResponse(res, 403, false, "Only sellers can update businessName");
      }
      if (typeof body.businessName !== "string" || body.businessName.trim().length < 2) {
        return sendResponse(res, 400, false, "Business name must be at least 2 characters");
      }
      updates.businessName = body.businessName.trim();
    }

    if (body.businessDescription !== undefined) {
      if (role !== "seller") {
        return sendResponse(res, 403, false, "Only sellers can update businessDescription");
      }
      if (
        typeof body.businessDescription !== "string" ||
        body.businessDescription.trim().length < 10
      ) {
        return sendResponse(
          res,
          400,
          false,
          "Business description must be at least 10 characters"
        );
      }
      updates.businessDescription = body.businessDescription.trim();
    }

    if (Object.keys(updates).length === 0) {
      return sendResponse(res, 400, false, "No valid fields provided to update");
    }

    const updatedUser = await updateUserById(userId, role, updates);
    if (!updatedUser) {
      return sendResponse(res, 404, false, "User not found");
    }

    return sendResponse(res, 200, true, "Profile updated successfully", updatedUser);
  } catch {
    return sendResponse(res, 500, false, "Failed to update profile");
  }
}
