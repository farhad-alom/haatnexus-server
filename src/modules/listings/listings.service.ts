import { ObjectId, type Document, type Filter } from "mongodb";
import {
  categoriesCollection,
  listingsCollection,
  ordersCollection,
  type CreateListingInput,
  type ListingDocument,
  type ListingPage,
  type ListingSort,
  type UpdateListingInput,
  type ListingWithDetails,
  type PublicListingFilters,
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

// listing-এর seller ও category তথ্য lookup করে যোগ করা হয়।
function listingDetailsStages(): Document[] {
  return [
    {
      $lookup: {
        from: "users",
        localField: "sellerId",
        foreignField: "_id",
        pipeline: [
          {
            $project: {
              name: 1,
              businessName: 1,
              profileImage: 1,
              address: 1,
            },
          },
        ],
        as: "sellerDocuments",
      },
    },
    {
      $lookup: {
        from: "categories",
        localField: "categoryId",
        foreignField: "_id",
        pipeline: [{ $project: { name: 1 } }],
        as: "categoryDocuments",
      },
    },
    {
      $lookup: {
        from: "reviews",
        localField: "sellerId",
        foreignField: "sellerId",
        pipeline: [
          {
            $group: {
              _id: null,
              averageRating: { $avg: "$rating" },
              reviewCount: { $sum: 1 },
            },
          },
          { $project: { _id: 0, averageRating: 1, reviewCount: 1 } },
        ],
        as: "sellerRatingDocuments",
      },
    },
    {
      $set: {
        averageRating: {
          $ifNull: [
            { $arrayElemAt: ["$sellerRatingDocuments.averageRating", 0] },
            0,
          ],
        },
        reviewCount: {
          $ifNull: [
            { $arrayElemAt: ["$sellerRatingDocuments.reviewCount", 0] },
            0,
          ],
        },
        seller: {
          $let: {
            vars: { seller: { $arrayElemAt: ["$sellerDocuments", 0] } },
            in: {
              $cond: [
                { $eq: ["$$seller", null] },
                null,
                {
                  _id: "$$seller._id",
                  name: "$$seller.name",
                  businessName: "$$seller.businessName",
                  image: "$$seller.profileImage",
                  location: "$$seller.address",
                  averageRating: {
                    $ifNull: [
                      { $arrayElemAt: ["$sellerRatingDocuments.averageRating", 0] },
                      0,
                    ],
                  },
                  reviewCount: {
                    $ifNull: [
                      { $arrayElemAt: ["$sellerRatingDocuments.reviewCount", 0] },
                      0,
                    ],
                  },
                },
              ],
            },
          },
        },
        category: { $arrayElemAt: ["$categoryDocuments", 0] },
      },
    },
    { $unset: ["sellerDocuments", "categoryDocuments", "sellerRatingDocuments"] },
  ];
}

// URL-এর search text-কে literal regex হিসেবে ব্যবহার করা হয়।
function createSearchRegex(search: string): RegExp {
  const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escapedSearch, "i");
}

// sort option অনুযায়ী MongoDB sort তৈরি করা হয়।
function getListingSort(sort: ListingSort): Document {
  if (sort === "oldest") {
    return { createdAt: 1, _id: 1 };
  }
  if (sort === "price_asc") {
    return { price: 1, createdAt: -1 };
  }
  if (sort === "price_desc") {
    return { price: -1, createdAt: -1 };
  }
  if (sort === "popular") {
    return { views: -1, createdAt: -1 };
  }
  return { createdAt: -1, _id: -1 };
}

interface ListingPageAggregate extends Document {
  items: ListingWithDetails[];
  counts: Array<{ total: number }>;
}

// pagination ও join-সহ listing ফলাফল MongoDB থেকেই তৈরি করা হয়।
async function getListingPage(
  filter: Filter<ListingDocument>,
  sort: ListingSort,
  page: number,
  limit: number,
): Promise<ListingPage> {
  const result = await listingsCollection
    .aggregate<ListingPageAggregate>([
      { $match: filter },
      {
        $facet: {
          items: [
            { $sort: getListingSort(sort) },
            { $skip: (page - 1) * limit },
            { $limit: limit },
            ...listingDetailsStages(),
          ],
          counts: [{ $count: "total" }],
        },
      },
    ])
    .next();

  const total = result?.counts[0]?.total || 0;
  return {
    items: result?.items || [],
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
}

// public filters-গুলো active এবং মুছে না ফেলা listing-এ প্রয়োগ করা হয়।
export async function getPublicListings(
  filters: PublicListingFilters,
  sort: ListingSort,
  page: number,
  limit: number,
): Promise<ListingPage> {
  const match: Filter<ListingDocument> = {
    status: "active",
    isDeleted: { $ne: true },
  };

  if (filters.search) {
    const searchRegex = createSearchRegex(filters.search);
    match.$or = [{ title: searchRegex }, { description: searchRegex }];
  }
  if (filters.categoryId) {
    match.categoryId = filters.categoryId;
  }
  if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
    match.price = {};
    if (filters.minPrice !== undefined) {
      match.price.$gte = filters.minPrice;
    }
    if (filters.maxPrice !== undefined) {
      match.price.$lte = filters.maxPrice;
    }
  }
  if (filters.condition) {
    match.condition = filters.condition;
  }
  if (filters.location) {
    match.location = createSearchRegex(filters.location);
  }
  if (filters.featured) {
    match.isFeatured = true;
  }

  return getListingPage(match, sort, page, limit);
}

// active listing এবং নিজের বা admin-এর pending listing detail-এ দেখা যায়।
export async function getListingDetails(
  id: string,
  viewerId?: string,
  viewerRole?: string,
): Promise<ListingWithDetails | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  const allowedStatuses: Filter<ListingDocument>[] = [{ status: "active" }];
  if (viewerRole === "admin") {
    allowedStatuses.push({ status: "pending" });
  } else if (viewerId && ObjectId.isValid(viewerId)) {
    allowedStatuses.push({
      status: "pending",
      sellerId: new ObjectId(viewerId),
    });
  }

  const listing = await listingsCollection.findOneAndUpdate(
    {
      _id: new ObjectId(id),
      isDeleted: { $ne: true },
      $or: allowedStatuses,
    },
    { $inc: { views: 1 } },
    { returnDocument: "after" },
  );
  if (!listing) {
    return null;
  }

  return listingsCollection
    .aggregate<ListingWithDetails>([
      {
        $match: {
          _id: listing._id,
          isDeleted: { $ne: true },
          $or: allowedStatuses,
        },
      },
      ...listingDetailsStages(),
    ])
    .next();
}

// admin-এর listing search ও status filter database query-তে প্রয়োগ করা হয়।
export async function getAdminListings(
  search: string | undefined,
  status: ListingDocument["status"] | undefined,
  sort: ListingSort,
  page: number,
  limit: number,
): Promise<ListingPage> {
  const match: Filter<ListingDocument> = { isDeleted: { $ne: true } };
  if (search) {
    const searchRegex = createSearchRegex(search);
    match.$or = [{ title: searchRegex }, { description: searchRegex }];
  }
  if (status) {
    match.status = status;
  }

  return getListingPage(match, sort, page, limit);
}

// pending listing-কে admin active অথবা rejected করে।
export async function updateListingReviewStatus(
  id: string,
  status: "active" | "rejected",
): Promise<ListingDocument | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  return listingsCollection.findOneAndUpdate(
    {
      _id: new ObjectId(id),
      status: "pending",
      isDeleted: { $ne: true },
    },
    { $set: { status, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
}

// admin-এর জন্য listing-এর featured অবস্থা toggle করা হয়।
export async function toggleListingFeatured(
  id: string,
): Promise<ListingDocument | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  return listingsCollection.findOneAndUpdate(
    { _id: new ObjectId(id), isDeleted: { $ne: true } },
    [
      {
        $set: {
          isFeatured: {
            $not: [{ $ifNull: ["$isFeatured", false] }],
          },
          updatedAt: new Date(),
        },
      },
    ],
    { returnDocument: "after" },
  );
}

// admin listing-কে লুকিয়ে রেখে আগের order reference সংরক্ষণ করে।
export async function removeListingByAdmin(id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) {
    return false;
  }

  const result = await listingsCollection.updateOne(
    { _id: new ObjectId(id), isDeleted: { $ne: true } },
    { $set: { isDeleted: true, updatedAt: new Date() } },
  );
  return result.modifiedCount === 1;
}
