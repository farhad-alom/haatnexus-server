import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { sendResponse } from "../../utils/sendResponse.js";
import type { SellerApplicationStatus } from "./sellerApplications.model.js";
import {
  approveSellerApplication,
  createSellerApplication,
  findApplicationById,
  findPendingApplicationByUser,
  getAllSellerApplications,
  getLatestApplicationByUser,
  rejectSellerApplication,
} from "./sellerApplications.service.js";

const VALID_STATUSES: SellerApplicationStatus[] = ["pending", "approved", "rejected"];

// লগইন করা ইউজারের সেলার আবেদন জমা দেওয়া
export async function handleCreateSellerApplication(req: Request, res: Response) {
  try {
    const userId = req.user?.id;
    const role = req.user?.role;
    const sellerStatus = req.user?.sellerStatus;

    if (!userId) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    // আগে থেকেই approved seller হলে নতুন আবেদন করতে পারবে না
    if (role === "seller" && sellerStatus === "approved") {
      return sendResponse(res, 409, false, "You are already an approved seller");
    }

    // প্রতি ইউজারের জন্য একটির বেশি pending আবেদন থাকতে পারবে না
    const existingPending = await findPendingApplicationByUser(userId);
    if (existingPending) {
      return sendResponse(res, 409, false, "You already have a pending seller application");
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      return sendResponse(res, 400, false, "Request body is required");
    }

    if (typeof body.businessName !== "string" || body.businessName.trim().length < 2) {
      return sendResponse(res, 400, false, "Business name is required (min 2 characters)");
    }

    if (
      typeof body.businessDescription !== "string" ||
      body.businessDescription.trim().length < 10
    ) {
      return sendResponse(
        res,
        400,
        false,
        "Business description is required (min 10 characters)"
      );
    }

    if (typeof body.nidOrDocument !== "string" || !body.nidOrDocument.trim()) {
      return sendResponse(res, 400, false, "NID or document image URL is required");
    }

    const created = await createSellerApplication({
      userId,
      businessName: body.businessName.trim(),
      businessDescription: body.businessDescription.trim(),
      nidOrDocument: body.nidOrDocument.trim(),
    });

    return sendResponse(res, 201, true, "Seller application submitted successfully", created);
  } catch {
    return sendResponse(res, 500, false, "Failed to submit seller application");
  }
}

// নিজের সর্বশেষ সেলার আবেদন দেখা
export async function handleGetMySellerApplication(req: Request, res: Response) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    const application = await getLatestApplicationByUser(userId);
    return sendResponse(res, 200, true, "Seller application fetched successfully", application);
  } catch {
    return sendResponse(res, 500, false, "Failed to fetch seller application");
  }
}

// অ্যাডমিনের জন্য সব সেলার আবেদন দেখা (status ফিল্টারসহ)
export async function handleGetAllSellerApplications(req: Request, res: Response) {
  try {
    const statusParam = typeof req.query.status === "string" ? req.query.status.trim() : "";

    if (statusParam && !VALID_STATUSES.includes(statusParam as SellerApplicationStatus)) {
      return sendResponse(
        res,
        400,
        false,
        "Invalid status filter. Use pending, approved, or rejected"
      );
    }

    const applications = await getAllSellerApplications(
      statusParam ? (statusParam as SellerApplicationStatus) : undefined
    );
    return sendResponse(res, 200, true, "Seller applications fetched successfully", applications);
  } catch {
    return sendResponse(res, 500, false, "Failed to fetch seller applications");
  }
}

// অ্যাডমিন কর্তৃক সেলার আবেদন অনুমোদন (approve) করা
export async function handleApproveSellerApplication(req: Request, res: Response) {
  try {
    const adminId = req.user?.id;
    if (!adminId) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid application id");
    }

    const application = await findApplicationById(id);
    if (!application) {
      return sendResponse(res, 404, false, "Seller application not found");
    }

    if (application.status !== "pending") {
      return sendResponse(res, 409, false, "Seller application has already been reviewed");
    }

    const approved = await approveSellerApplication(application, adminId);
    if (!approved) {
      return sendResponse(res, 409, false, "Seller application has already been reviewed");
    }

    return sendResponse(res, 200, true, "Seller application approved successfully", approved);
  } catch {
    return sendResponse(res, 500, false, "Failed to approve seller application");
  }
}

// অ্যাডমিন কর্তৃক সেলার আবেদন প্রত্যাখ্যান (reject) করা
export async function handleRejectSellerApplication(req: Request, res: Response) {
  try {
    const adminId = req.user?.id;
    if (!adminId) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid application id");
    }

    const application = await findApplicationById(id);
    if (!application) {
      return sendResponse(res, 404, false, "Seller application not found");
    }

    if (application.status !== "pending") {
      return sendResponse(res, 409, false, "Seller application has already been reviewed");
    }

    const rejected = await rejectSellerApplication(application, adminId);
    if (!rejected) {
      return sendResponse(res, 409, false, "Seller application has already been reviewed");
    }

    return sendResponse(res, 200, true, "Seller application rejected successfully", rejected);
  } catch {
    return sendResponse(res, 500, false, "Failed to reject seller application");
  }
}
