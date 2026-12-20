import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { sendResponse } from "../../utils/sendResponse.js";
import {
  createReview,
  deleteReview,
  getAllReviews,
  getLatestReviews,
  getMyReviews,
  getSellerReviews,
} from "./reviews.service.js";

// request body object এবং অনুমোদিত field আছে কিনা যাচাই করা হয়।
function getBody(body: unknown): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  return body as Record<string, unknown>;
}

// buyer delivered order-এর জন্য review জমা দেয়।
export async function handleCreateReview(req: Request, res: Response) {
  const body = getBody(req.body);
  if (
    !body ||
    Object.keys(body).some(
      (key) => key !== "orderId" && key !== "rating" && key !== "comment",
    )
  ) {
    return sendResponse(res, 400, false, "Invalid review fields");
  }
  if (typeof body.orderId !== "string" || !ObjectId.isValid(body.orderId)) {
    return sendResponse(res, 400, false, "A valid orderId is required");
  }
  if (
    typeof body.rating !== "number" ||
    !Number.isInteger(body.rating) ||
    body.rating < 1 ||
    body.rating > 5
  ) {
    return sendResponse(res, 400, false, "Rating must be a whole number from 1 to 5");
  }
  if (
    typeof body.comment !== "string" ||
    !body.comment.trim() ||
    body.comment.trim().length > 500
  ) {
    return sendResponse(res, 400, false, "Comment is required and must be 500 characters or fewer");
  }

  try {
    const result = await createReview(
      req.user!.id,
      body.orderId,
      body.rating,
      body.comment.trim(),
    );
    if (result.kind === "order-not-found") {
      return sendResponse(res, 404, false, "Order not found");
    }
    if (result.kind === "forbidden") {
      return sendResponse(res, 403, false, "Forbidden: This order belongs to another buyer");
    }
    if (result.kind === "not-delivered") {
      return sendResponse(res, 409, false, "Only delivered orders can be reviewed");
    }
    if (result.kind === "duplicate") {
      return sendResponse(res, 409, false, "This order has already been reviewed");
    }
    return sendResponse(res, 201, true, "Review submitted successfully", result.review);
  } catch {
    return sendResponse(res, 500, false, "Failed to submit review");
  }
}

// login buyer-এর নিজের review আনা হয়।
export async function handleGetMyReviews(req: Request, res: Response) {
  try {
    const reviews = await getMyReviews(req.user!.id);
    return sendResponse(res, 200, true, "Reviews retrieved", reviews);
  } catch {
    return sendResponse(res, 500, false, "Failed to retrieve reviews");
  }
}

// public seller profile-এর সব review আনা হয়।
export async function handleGetSellerReviews(req: Request, res: Response) {
  const sellerId = typeof req.params.sellerId === "string" ? req.params.sellerId : "";
  if (!ObjectId.isValid(sellerId)) {
    return sendResponse(res, 400, false, "Invalid seller id");
  }
  try {
    const reviews = await getSellerReviews(sellerId);
    return sendResponse(res, 200, true, "Seller reviews retrieved", reviews);
  } catch {
    return sendResponse(res, 500, false, "Failed to retrieve seller reviews");
  }
}

// homepage-এর newest 10 testimonial review আনা হয়।
export async function handleGetLatestReviews(req: Request, res: Response) {
  try {
    const reviews = await getLatestReviews();
    return sendResponse(res, 200, true, "Latest reviews retrieved", reviews);
  } catch {
    return sendResponse(res, 500, false, "Failed to retrieve latest reviews");
  }
}

// admin সব review দেখতে পারে।
export async function handleGetAllReviews(req: Request, res: Response) {
  try {
    const reviews = await getAllReviews();
    return sendResponse(res, 200, true, "Admin reviews retrieved", reviews);
  } catch {
    return sendResponse(res, 500, false, "Failed to retrieve admin reviews");
  }
}

// admin review id দিয়ে review মুছে ফেলতে পারে।
export async function handleDeleteReview(req: Request, res: Response) {
  const id = typeof req.params.id === "string" ? req.params.id : "";
  if (!ObjectId.isValid(id)) {
    return sendResponse(res, 400, false, "Invalid review id");
  }
  try {
    const deleted = await deleteReview(id);
    if (!deleted) {
      return sendResponse(res, 404, false, "Review not found");
    }
    return sendResponse(res, 200, true, "Review deleted successfully");
  } catch {
    return sendResponse(res, 500, false, "Failed to delete review");
  }
}
