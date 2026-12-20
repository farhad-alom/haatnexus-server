import { ObjectId } from "mongodb";
import {
  categoriesCollection,
  listingsCollection,
  ordersCollection,
  type CreateListingInput,
  type ListingDocument,
  type UpdateListingInput,
} from "./listings.model.js";

// category সক্রিয় থাকলে true ফেরত দেওয়া হয়।
export async function isActiveCategory(categoryId: string): Promise<boolean> {
  if (!ObjectId.isValid(categoryId)) {
    return false;
  }

  const category = await categoriesCollection.findOne(
    { _id: new ObjectId(categoryId), isActive: true },
    { projection: { _id: 1 } },
  );
  return category !== null;
}

// অনুমোদিত seller-এর নামে pending লিস্টিং তৈরি করা হয়।
export async function createListing(
  input: CreateListingInput,
): Promise<ListingDocument> {
  const now = new Date();
  const document: Omit<ListingDocument, "_id"> = {
    title: input.title,
    description: input.description,
    images: input.images,
    price: input.price,
    categoryId: input.categoryId,
    condition: input.condition,
    location: input.location,
    sellerId: new ObjectId(input.sellerId),
    status: "pending",
    isFeatured: false,
    views: 0,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  };

  const result = await listingsCollection.insertOne(
    document as ListingDocument,
  );
  return { _id: result.insertedId, ...document };
}

// seller-এর মুছে না ফেলা নিজের লিস্টিংগুলো আনা হয়।
export async function getListingsBySeller(
  sellerId: string,
): Promise<ListingDocument[]> {
  return listingsCollection
    .find({
      sellerId: new ObjectId(sellerId),
      isDeleted: { $ne: true },
    })
    .sort({ createdAt: -1 })
    .toArray();
}

// অর্ডার থাকা লিস্টিংয়ের সংরক্ষিত ফিল্ড বদলেছে কিনা দেখা হয়।
function hasProtectedChanges(
  listing: ListingDocument,
  updates: UpdateListingInput,
): boolean {
  if (updates.title !== undefined && updates.title !== listing.title) {
    return true;
  }
  if (updates.price !== undefined && updates.price !== listing.price) {
    return true;
  }
  if (updates.images !== undefined) {
    if (updates.images.length !== listing.images.length) {
      return true;
    }
    if (updates.images.some((image, index) => image !== listing.images[index])) {
      return true;
    }
  }
  return false;
}

// শুধু মালিকের লিস্টিং আপডেট করে এবং অর্ডার সংরক্ষণের নিয়ম মানে।
export async function updateListingBySeller(
  id: string,
  sellerId: string,
  updates: UpdateListingInput,
): Promise<{
  listing: ListingDocument | null;
  orderConflict: boolean;
}> {
  if (!ObjectId.isValid(id) || !ObjectId.isValid(sellerId)) {
    return { listing: null, orderConflict: false };
  }

  const listingId = new ObjectId(id);
  const ownerId = new ObjectId(sellerId);
  const ownerFilter = {
    _id: listingId,
    sellerId: ownerId,
    isDeleted: { $ne: true },
  };
  const currentListing = await listingsCollection.findOne(ownerFilter);
  if (!currentListing) {
    return { listing: null, orderConflict: false };
  }

  if (hasProtectedChanges(currentListing, updates)) {
    const listingReference = { $in: [listingId, listingId.toString()] };
    const order = await ordersCollection.findOne({
      listingId: listingReference,
      status: { $ne: "cancelled" },
    });
    if (order) {
      return { listing: null, orderConflict: true };
    }
  }

  const fieldsToSet: Partial<ListingDocument> = {
    ...updates,
    updatedAt: new Date(),
  };
  if (currentListing.status === "active") {
    fieldsToSet.status = "pending";
  }

  const listing = await listingsCollection.findOneAndUpdate(
    ownerFilter,
    { $set: fieldsToSet },
    { returnDocument: "after" },
  );

  return { listing, orderConflict: false };
}

// শুধু মালিকের লিস্টিং soft delete করা হয়।
export async function softDeleteListing(
  id: string,
  sellerId: string,
): Promise<boolean> {
  if (!ObjectId.isValid(id) || !ObjectId.isValid(sellerId)) {
    return false;
  }

  const result = await listingsCollection.updateOne(
    {
      _id: new ObjectId(id),
      sellerId: new ObjectId(sellerId),
      isDeleted: { $ne: true },
    },
    { $set: { isDeleted: true, updatedAt: new Date() } },
  );
  return result.modifiedCount === 1;
}
