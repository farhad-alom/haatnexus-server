import { ObjectId } from "mongodb";
import {
  categoriesCollection,
  listingsCollection,
  type CategoryDocument,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from "./categories.model.js";

// সব ক্যাটাগরি তালিকা আনা (পাবলিকের জন্য শুধু অ্যাক্টিভ, অ্যাডমিনের জন্য সব)
export async function getCategories(includeAll: boolean): Promise<CategoryDocument[]> {
  const filter = includeAll ? {} : { isActive: true };
  return categoriesCollection.find(filter).sort({ name: 1 }).toArray();
}

// নামের মাধ্যমে ডুপ্লিকেট ক্যাটাগরি চেক করা
export async function findCategoryByName(
  name: string,
  excludeId?: string
): Promise<CategoryDocument | null> {
  const filter: Record<string, unknown> = { name };
  if (excludeId && ObjectId.isValid(excludeId)) {
    filter._id = { $ne: new ObjectId(excludeId) };
  }

  return categoriesCollection.findOne(filter);
}

// নতুন ক্যাটাগরি তৈরি করা
export async function createCategory(input: CreateCategoryInput): Promise<CategoryDocument> {
  const doc: Omit<CategoryDocument, "_id"> = {
    name: input.name,
    description: input.description,
    image: input.image,
    isActive: input.isActive,
    createdAt: new Date(),
  };

  const result = await categoriesCollection.insertOne(doc as CategoryDocument);
  return {
    _id: result.insertedId,
    ...doc,
  };
}

// আইডি দিয়ে ক্যাটাগরি আপডেট করা
export async function updateCategoryById(
  id: string,
  updates: UpdateCategoryInput
): Promise<CategoryDocument | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  const fieldsToSet: Partial<CategoryDocument> = {
    updatedAt: new Date(),
  };

  if (updates.name !== undefined) {
    fieldsToSet.name = updates.name;
  }
  if (updates.description !== undefined) {
    fieldsToSet.description = updates.description;
  }
  if (updates.image !== undefined) {
    fieldsToSet.image = updates.image;
  }
  if (updates.isActive !== undefined) {
    fieldsToSet.isActive = updates.isActive;
  }

  return categoriesCollection.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: fieldsToSet },
    { returnDocument: "after" }
  );
}

// ক্যাটাগরির অধীনে কোনো লিস্টিং আছে কিনা চেক করা
export async function hasListingsInCategory(id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) {
    return false;
  }

  const objectId = new ObjectId(id);
  const existingListing = await listingsCollection.findOne({
    categoryId: { $in: [objectId, id] },
  });

  return existingListing !== null;
}

// আইডি দিয়ে ক্যাটাগরি ডিলিট করা
export async function deleteCategoryById(id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) {
    return false;
  }

  const result = await categoriesCollection.deleteOne({ _id: new ObjectId(id) });
  return result.deletedCount === 1;
}
