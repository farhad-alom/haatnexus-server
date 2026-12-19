import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { sendResponse } from "../../utils/sendResponse.js";
import type { UpdateCategoryInput } from "./categories.model.js";
import {
  createCategory,
  deleteCategoryById,
  findCategoryByName,
  getCategories,
  hasListingsInCategory,
  updateCategoryById,
} from "./categories.service.js";

// MongoDB ডুপ্লিকেট কী এরর (11000) চেক করার হেল্পার
function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

// ক্যাটাগরি তালিকা রিটার্ন করা (পাবলিকে অ্যাক্টিভ, অ্যাডমিনের ?all=true তে সব)
export async function handleGetCategories(req: Request, res: Response) {
  try {
    const includeAll = req.query.all === "true" && req.user?.role === "admin";
    const categories = await getCategories(includeAll);
    return sendResponse(res, 200, true, "Categories fetched successfully", categories);
  } catch {
    return sendResponse(res, 500, false, "Failed to fetch categories");
  }
}

// নতুন ক্যাটাগরি তৈরি করা (শুধু অ্যাডমিন)
export async function handleCreateCategory(req: Request, res: Response) {
  try {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      return sendResponse(res, 400, false, "Request body is required");
    }

    if (typeof body.name !== "string" || body.name.trim().length < 2) {
      return sendResponse(res, 400, false, "Category name is required (min 2 characters)");
    }

    const name = body.name.trim();
    const description = typeof body.description === "string" ? body.description.trim() : "";
    const image = typeof body.image === "string" ? body.image.trim() : "";
    const isActive = typeof body.isActive === "boolean" ? body.isActive : true;

    const existing = await findCategoryByName(name);
    if (existing) {
      return sendResponse(res, 409, false, "Category with this name already exists");
    }

    const created = await createCategory({
      name,
      description,
      image,
      isActive,
    });

    return sendResponse(res, 201, true, "Category created successfully", created);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return sendResponse(res, 409, false, "Category with this name already exists");
    }
    return sendResponse(res, 500, false, "Failed to create category");
  }
}

// ক্যাটাগরি আপডেট করা (শুধু অ্যাডমিন)
export async function handleUpdateCategory(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid category id");
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      return sendResponse(res, 400, false, "Request body is required");
    }

    const updates: UpdateCategoryInput = {};

    if (body.name !== undefined) {
      if (typeof body.name !== "string" || body.name.trim().length < 2) {
        return sendResponse(res, 400, false, "Category name must be at least 2 characters");
      }
      const trimmedName = body.name.trim();
      const duplicate = await findCategoryByName(trimmedName, id);
      if (duplicate) {
        return sendResponse(res, 409, false, "Category with this name already exists");
      }
      updates.name = trimmedName;
    }

    if (body.description !== undefined) {
      if (typeof body.description !== "string") {
        return sendResponse(res, 400, false, "Description must be a string");
      }
      updates.description = body.description.trim();
    }

    if (body.image !== undefined) {
      if (typeof body.image !== "string") {
        return sendResponse(res, 400, false, "Image must be a string");
      }
      updates.image = body.image.trim();
    }

    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") {
        return sendResponse(res, 400, false, "isActive must be a boolean");
      }
      updates.isActive = body.isActive;
    }

    if (Object.keys(updates).length === 0) {
      return sendResponse(res, 400, false, "No valid fields provided to update");
    }

    const updated = await updateCategoryById(id, updates);
    if (!updated) {
      return sendResponse(res, 404, false, "Category not found");
    }

    return sendResponse(res, 200, true, "Category updated successfully", updated);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return sendResponse(res, 409, false, "Category with this name already exists");
    }
    return sendResponse(res, 500, false, "Failed to update category");
  }
}

// ক্যাটাগরি ডিলিট করা (শুধু অ্যাডমিন, এবং কোনো লিস্টিং থাকলে ডিলিট করা যাবে না)
export async function handleDeleteCategory(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid category id");
    }

    const inUse = await hasListingsInCategory(id);
    if (inUse) {
      return sendResponse(
        res,
        409,
        false,
        "Cannot delete category because it has existing listings"
      );
    }

    const deleted = await deleteCategoryById(id);
    if (!deleted) {
      return sendResponse(res, 404, false, "Category not found");
    }

    return sendResponse(res, 200, true, "Category deleted successfully");
  } catch {
    return sendResponse(res, 500, false, "Failed to delete category");
  }
}
