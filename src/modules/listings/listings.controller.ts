import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { createNotification } from "../notifications/notifications.service.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { sendEmail } from "../../utils/sendEmail.js";
import { usersCollection } from "../users/users.model.js";
import type {
  ListingCondition,
  ListingSort,
  ListingStatus,
  UpdateListingInput,
} from "./listings.model.js";
import {
  createListing,
  getAdminFeaturedListings,
  getAdminListings,
  getListingDetails,
  getPublicListings,
  getListingsBySeller,
  isActiveCategory,
  removeListingByAdmin,
  softDeleteListing,
  toggleListingFeatured,
  updateListingReviewStatus,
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
const PUBLIC_SORTS: ListingSort[] = [
  "newest",
  "price_asc",
  "price_desc",
  "popular",
];
const ADMIN_SORTS: ListingSort[] = [
  "newest",
  "oldest",
  "price_asc",
  "price_desc",
  "popular",
];
const LISTING_STATUSES: ListingStatus[] = [
  "pending",
  "approved",
  "rejected",
  "sold",
  "active",
];

// request body object কি না যাচাই করা হয়।
function getBody(body: unknown): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  return body as Record<string, unknown>;
}

// query parameter একক string কি না যাচাই করা হয়।
function getQueryString(value: unknown): string | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    return null;
  }
  return value.trim();
}

// page ও limit-এর পূর্ণসংখ্যা মান হাতে যাচাই করা হয়।
function getPagination(
  req: Request,
  defaultLimit: number,
): { page: number; limit: number } | null {
  const pageText = getQueryString(req.query.page);
  const limitText = getQueryString(req.query.limit);
  if (pageText === null || limitText === null) {
    return null;
  }

  const page = pageText === undefined ? 1 : Number(pageText);
  const limit = limitText === undefined ? defaultLimit : Number(limitText);
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    return null;
  }
  return { page, limit };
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

// URL query অনুযায়ী public active listing search করা হয়।
export async function handleGetPublicListings(req: Request, res: Response) {
  try {
    const search = getQueryString(req.query.search);
    const category = getQueryString(req.query.category);
    const minPriceText = getQueryString(req.query.minPrice);
    const maxPriceText = getQueryString(req.query.maxPrice);
    const condition = getQueryString(req.query.condition);
    const location = getQueryString(req.query.location);
    const sortText = getQueryString(req.query.sort);
    const featuredText = getQueryString(req.query.featured);
    if (
      search === null ||
      category === null ||
      minPriceText === null ||
      maxPriceText === null ||
      condition === null ||
      location === null ||
      sortText === null ||
      featuredText === null
    ) {
      return sendResponse(res, 400, false, "Invalid listing query parameters");
    }

    const featured =
      featuredText === undefined ? false : featuredText === "true";
    if (
      (featuredText !== undefined &&
        featuredText !== "true" &&
        featuredText !== "false") ||
      (search !== undefined && search.length > 100) ||
      (location !== undefined && (!location || location.length > 100))
    ) {
      return sendResponse(res, 400, false, "Invalid listing query parameters");
    }

    const pagination = getPagination(req, featured ? 8 : 20);
    if (!pagination) {
      return sendResponse(res, 400, false, "Page must be positive and limit must be between 1 and 100");
    }

    const sort = sortText === undefined ? "newest" : sortText;
    if (!PUBLIC_SORTS.includes(sort as ListingSort)) {
      return sendResponse(res, 400, false, "Select a valid listing sort");
    }

    let categoryId;
    if (category !== undefined) {
      if (!ObjectId.isValid(category)) {
        return sendResponse(res, 400, false, "Select a valid category");
      }
      categoryId = new ObjectId(category);
    }

    let minPrice: number | undefined;
    let maxPrice: number | undefined;
    if (minPriceText !== undefined) {
      if (!minPriceText) {
        return sendResponse(res, 400, false, "Minimum price must be zero or greater");
      }
      minPrice = Number(minPriceText);
      if (!Number.isFinite(minPrice) || minPrice < 0) {
        return sendResponse(res, 400, false, "Minimum price must be zero or greater");
      }
    }
    if (maxPriceText !== undefined) {
      if (!maxPriceText) {
        return sendResponse(res, 400, false, "Maximum price must be zero or greater");
      }
      maxPrice = Number(maxPriceText);
      if (!Number.isFinite(maxPrice) || maxPrice < 0) {
        return sendResponse(res, 400, false, "Maximum price must be zero or greater");
      }
    }
    if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
      return sendResponse(res, 400, false, "Minimum price cannot exceed maximum price");
    }
    if (
      condition !== undefined &&
      !VALID_CONDITIONS.includes(condition as ListingCondition)
    ) {
      return sendResponse(res, 400, false, "Select a valid listing condition");
    }

    const filters = {
      search: search || undefined,
      categoryId,
      minPrice,
      maxPrice,
      condition: condition as ListingCondition | undefined,
      location: location || undefined,
      featured,
    };
    const data = await getPublicListings(
      filters,
      sort as ListingSort,
      pagination.page,
      pagination.limit,
    );
    return sendResponse(res, 200, true, "Listings fetched successfully", data);
  } catch {
    return sendResponse(res, 500, false, "Failed to fetch listings");
  }
}

// active listing এবং নিজের বা admin-এর pending listing details দেখানো হয়।
export async function handleGetListingDetails(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid listing id");
    }

    const listing = await getListingDetails(
      id,
      req.user?.id,
      req.user?.role,
    );
    if (!listing) {
      return sendResponse(res, 404, false, "Listing not found");
    }
    return sendResponse(res, 200, true, "Listing fetched successfully", listing);
  } catch {
    return sendResponse(res, 500, false, "Failed to fetch listing");
  }
}

// admin-এর listing search, status filter ও pagination চালানো হয়।
export async function handleGetAdminListings(req: Request, res: Response) {
  try {
    const search = getQueryString(req.query.search);
    const status = getQueryString(req.query.status);
    const sortText = getQueryString(req.query.sort);
    const pinned = getQueryString(req.query.pinned);
    if (
      search === null ||
      status === null ||
      sortText === null ||
      pinned === null ||
      (pinned !== undefined && pinned !== "true" && pinned !== "false")
    ) {
      return sendResponse(res, 400, false, "Invalid admin listing query parameters");
    }
    if (search !== undefined && search.length > 100) {
      return sendResponse(res, 400, false, "Search must be 100 characters or fewer");
    }

    const pagination = getPagination(req, 20);
    if (!pagination) {
      return sendResponse(res, 400, false, "Page must be positive and limit must be between 1 and 100");
    }

    const sort = sortText === undefined ? "newest" : sortText;
    if (!ADMIN_SORTS.includes(sort as ListingSort)) {
      return sendResponse(res, 400, false, "Select a valid listing sort");
    }
    if (
      status !== undefined &&
      !LISTING_STATUSES.includes(status as ListingStatus)
    ) {
      return sendResponse(res, 400, false, "Select a valid listing status");
    }

    const data = await getAdminListings(
      search || undefined,
      status as ListingStatus | undefined,
      sort as ListingSort,
      pagination.page,
      pagination.limit,
      pinned === "true",
    );
    return sendResponse(res, 200, true, "Admin listings fetched successfully", data);
  } catch {
    return sendResponse(res, 500, false, "Failed to fetch admin listings");
  }
}

// admin homepage-এ automatic ও pinned featured picks দেখানো হয়।
export async function handleGetAdminFeaturedListings(_req: Request, res: Response) {
  try {
    const listings = await getAdminFeaturedListings();
    return sendResponse(res, 200, true, "Featured listings retrieved", listings);
  } catch {
    return sendResponse(res, 500, false, "Failed to retrieve featured listings");
  }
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

// pending listing-এর review status admin পরিবর্তন করে।
async function handleReviewListing(
  req: Request,
  res: Response,
  status: "active" | "rejected",
) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid listing id");
    }

    const listing = await updateListingReviewStatus(id, status);
    if (!listing) {
      return sendResponse(res, 404, false, "Pending listing not found");
    }

    // লিস্টিং review-এর ফল seller-কে জানানোর notification তৈরি করা হয়।
    await createNotification(
      listing.sellerId,
      status === "active"
        ? `Your listing "${listing.title}" was approved`
        : `Your listing "${listing.title}" was rejected`,
      `/listings/${listing._id.toString()}`,
    );
    // listing review-এর ফল seller-কে email-এও জানানো হয়।
    try {
      const seller = await usersCollection.findOne(
        { _id: listing.sellerId },
        { projection: { email: 1 } },
      );
      if (seller?.email) {
        const approved = status === "active";
        await sendEmail(
          seller.email,
          approved ? "Your listing was approved" : "Your listing was rejected",
          `<p>Your HaatNexus listing was ${approved ? "approved and is now active" : "rejected by the admin"}.</p>`,
        );
      }
    } catch {
      console.error("Listing review email could not be prepared");
    }
    const message =
      status === "active" ? "Listing approved successfully" : "Listing rejected successfully";
    return sendResponse(res, 200, true, message, listing);
  } catch {
    return sendResponse(res, 500, false, "Failed to review listing");
  }
}

// admin-এর approval action চালানো হয়।
export async function handleApproveListing(req: Request, res: Response) {
  return handleReviewListing(req, res, "active");
}

// admin-এর rejection action চালানো হয়।
export async function handleRejectListing(req: Request, res: Response) {
  return handleReviewListing(req, res, "rejected");
}

// admin featured listing চালু বা বন্ধ করে।
export async function handleToggleFeaturedListing(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid listing id");
    }

    const result = await toggleListingFeatured(id);
    if (result.kind === "not-found") {
      return sendResponse(res, 404, false, "Listing not found");
    }
    if (result.kind === "inactive") {
      return sendResponse(res, 409, false, "Only active listings can be pinned");
    }
    return sendResponse(res, 200, true, "Listing pin status updated", result.listing);
  } catch {
    return sendResponse(res, 500, false, "Failed to update featured status");
  }
}

// admin অনুপযুক্ত listing soft delete করে order history সংরক্ষণ করে।
export async function handleAdminDeleteListing(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid listing id");
    }

    const deleted = await removeListingByAdmin(id);
    if (!deleted) {
      return sendResponse(res, 404, false, "Listing not found");
    }
    return sendResponse(res, 200, true, "Listing removed successfully");
  } catch {
    return sendResponse(res, 500, false, "Failed to remove listing");
  }
}
