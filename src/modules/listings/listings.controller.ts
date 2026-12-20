import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { sendResponse } from "../../utils/sendResponse.js";
import type {
  ListingCondition,
  UpdateListingInput,
} from "./listings.model.js";
import {
  createListing,
  getListingsBySeller,
  isActiveCategory,
  softDeleteListing,
  updateListingBySeller,
} from "./listings.service.js";

const VALID_CONDITIONS: ListingCondition[] = [
  "new",
  "like-new",
  "used",
  "refurbished",
];
const LISTING_FIELDS = [
  "title",
  "description",
  "images",
  "price",
  "categoryId",
  "condition",
  "location",
];

// request body object কি না যাচাই করা হয়।
function getBody(body: unknown): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  return body as Record<string, unknown>;
}

// সব image value বৈধ HTTP বা HTTPS URL কি না যাচাই করা হয়।
function getValidImages(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 5) {
    return null;
  }

  const images: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item.trim()) {
      return null;
    }
    try {
      const imageUrl = new URL(item.trim());
      if (imageUrl.protocol !== "http:" && imageUrl.protocol !== "https:") {
        return null;
      }
      images.push(imageUrl.toString());
    } catch {
      return null;
    }
  }
  return images;
}

// seller-এর নতুন listing তৈরি করে server-controlled state সেট করা হয়।
export async function handleCreateListing(req: Request, res: Response) {
  try {
    const sellerId = req.user?.id;
    if (!sellerId) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    const body = getBody(req.body);
    if (!body) {
      return sendResponse(res, 400, false, "Request body must be an object");
    }

    const invalidField = Object.keys(body).find(
      (field) => !LISTING_FIELDS.includes(field),
    );
    if (invalidField) {
      return sendResponse(
        res,
        400,
        false,
        `Field "${invalidField}" cannot be provided`,
      );
    }

    if (typeof body.title !== "string" || !body.title.trim()) {
      return sendResponse(res, 400, false, "Title is required");
    }
    if (typeof body.description !== "string" || !body.description.trim()) {
      return sendResponse(res, 400, false, "Description is required");
    }
    if (
      typeof body.price !== "number" ||
      !Number.isFinite(body.price) ||
      body.price <= 0
    ) {
      return sendResponse(res, 400, false, "Price must be a number greater than zero");
    }
    if (
      typeof body.categoryId !== "string" ||
      !ObjectId.isValid(body.categoryId) ||
      !(await isActiveCategory(body.categoryId))
    ) {
      return sendResponse(res, 400, false, "Select an active category");
    }
    if (
      typeof body.condition !== "string" ||
      !VALID_CONDITIONS.includes(body.condition as ListingCondition)
    ) {
      return sendResponse(res, 400, false, "Select a valid listing condition");
    }
    if (typeof body.location !== "string" || !body.location.trim()) {
      return sendResponse(res, 400, false, "Location is required");
    }

    const images = getValidImages(body.images);
    if (!images) {
      return sendResponse(
        res,
        400,
        false,
        "Provide between 1 and 5 valid image URLs",
      );
    }

    const listing = await createListing({
      title: body.title.trim(),
      description: body.description.trim(),
      images,
      price: body.price,
      categoryId: new ObjectId(body.categoryId),
      condition: body.condition as ListingCondition,
      location: body.location.trim(),
      sellerId,
    });
    return sendResponse(res, 201, true, "Listing submitted for review", listing);
  } catch {
    return sendResponse(res, 500, false, "Failed to create listing");
  }
}

// লগইন করা seller-এর নিজের active ও pending listing দেখানো হয়।
export async function handleGetMyListings(req: Request, res: Response) {
  try {
    const sellerId = req.user?.id;
    if (!sellerId) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    const listings = await getListingsBySeller(sellerId);
    return sendResponse(res, 200, true, "Listings fetched successfully", listings);
  } catch {
    return sendResponse(res, 500, false, "Failed to fetch your listings");
  }
}

// listing patch-এর অনুমোদিত field হাতে যাচাই করা হয়।
async function validateListingUpdates(
  body: Record<string, unknown>,
): Promise<{ updates: UpdateListingInput | null; error: string | null }> {
  const invalidField = Object.keys(body).find(
    (field) => !LISTING_FIELDS.includes(field),
  );
  if (invalidField) {
    return {
      updates: null,
      error: `Field "${invalidField}" cannot be updated`,
    };
  }
  if (Object.keys(body).length === 0) {
    return { updates: null, error: "Provide at least one field to update" };
  }

  const updates: UpdateListingInput = {};
  if (body.title !== undefined) {
    if (typeof body.title !== "string" || !body.title.trim()) {
      return { updates: null, error: "Title cannot be empty" };
    }
    updates.title = body.title.trim();
  }
  if (body.description !== undefined) {
    if (typeof body.description !== "string" || !body.description.trim()) {
      return { updates: null, error: "Description cannot be empty" };
    }
    updates.description = body.description.trim();
  }
  if (body.images !== undefined) {
    const images = getValidImages(body.images);
    if (!images) {
      return {
        updates: null,
        error: "Provide between 1 and 5 valid image URLs",
      };
    }
    updates.images = images;
  }
  if (body.price !== undefined) {
    if (
      typeof body.price !== "number" ||
      !Number.isFinite(body.price) ||
      body.price <= 0
    ) {
      return { updates: null, error: "Price must be a number greater than zero" };
    }
    updates.price = body.price;
  }
  if (body.categoryId !== undefined) {
    if (
      typeof body.categoryId !== "string" ||
      !ObjectId.isValid(body.categoryId) ||
      !(await isActiveCategory(body.categoryId))
    ) {
      return { updates: null, error: "Select an active category" };
    }
    updates.categoryId = new ObjectId(body.categoryId);
  }
  if (body.condition !== undefined) {
    if (
      typeof body.condition !== "string" ||
      !VALID_CONDITIONS.includes(body.condition as ListingCondition)
    ) {
      return { updates: null, error: "Select a valid listing condition" };
    }
    updates.condition = body.condition as ListingCondition;
  }
  if (body.location !== undefined) {
    if (typeof body.location !== "string" || !body.location.trim()) {
      return { updates: null, error: "Location cannot be empty" };
    }
    updates.location = body.location.trim();
  }

  return { updates, error: null };
}

// seller-এর নিজের listing যাচাই করে প্রয়োজন হলে অর্ডার-সংরক্ষণ নিয়ম প্রয়োগ করা হয়।
export async function handleUpdateListing(req: Request, res: Response) {
  try {
    const sellerId = req.user?.id;
    if (!sellerId) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid listing id");
    }

    const body = getBody(req.body);
    if (!body) {
      return sendResponse(res, 400, false, "Request body must be an object");
    }

    const validation = await validateListingUpdates(body);
    if (validation.error || !validation.updates) {
      return sendResponse(
        res,
        400,
        false,
        validation.error || "No valid fields provided",
      );
    }

    const result = await updateListingBySeller(
      id,
      sellerId,
      validation.updates,
    );
    if (result.orderConflict) {
      return sendResponse(
        res,
        409,
        false,
        "Cannot change title, price, or images because this listing has an order that is not cancelled",
      );
    }
    if (!result.listing) {
      return sendResponse(res, 404, false, "Listing not found");
    }

    return sendResponse(res, 200, true, "Listing updated successfully", result.listing);
  } catch {
    return sendResponse(res, 500, false, "Failed to update listing");
  }
}

// মালিকের listing soft delete করা হয়, যাতে পুরনো order থাকে।
export async function handleDeleteListing(req: Request, res: Response) {
  try {
    const sellerId = req.user?.id;
    if (!sellerId) {
      return sendResponse(res, 401, false, "Unauthorized: Login required");
    }

    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid listing id");
    }

    const deleted = await softDeleteListing(id, sellerId);
    if (!deleted) {
      return sendResponse(res, 404, false, "Listing not found");
    }

    return sendResponse(res, 200, true, "Listing deleted successfully");
  } catch {
    return sendResponse(res, 500, false, "Failed to delete listing");
  }
}
