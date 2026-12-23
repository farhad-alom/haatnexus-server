import { ObjectId, type Document, type Filter } from "mongodb";
import {
  adminListingsCollection,
  adminOrdersCollection,
  adminSellerApplicationsCollection,
  adminUsersCollection,
  type AdminOrderFilters,
  type AdminPage,
  type AdminSellerStatus,
  type AdminUserView,
} from "./admin.model.js";
import type { UserDocument } from "../users/users.model.js";
import { createNotification } from "../notifications/notifications.service.js";
import { sendEmail } from "../../utils/sendEmail.js";

const USER_PROJECTION = {
  name: 1,
  email: 1,
  role: 1,
  sellerStatus: 1,
  isBanned: 1,
  profileImage: 1,
  phone: 1,
  address: 1,
  businessName: 1,
  businessDescription: 1,
  createdAt: 1,
  updatedAt: 1,
};

// search text-কে literal case-insensitive regex-এ রূপান্তর করা হয়।
function createSearchRegex(search: string): RegExp {
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escaped, "i");
}

// pagination তথ্যসহ response তৈরি করা হয়।
function createPage<T>(
  items: T[],
  total: number,
  page: number,
  limit: number,
): AdminPage<T> {
  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

// নাম বা email দিয়ে user list ফিল্টার করা হয়।
function createUserFilter(
  search?: string,
  role?: UserDocument["role"],
): Filter<UserDocument> {
  const filter: Filter<UserDocument> = {};
  if (search) {
    const regex = createSearchRegex(search);
    filter.$or = [{ name: regex }, { email: regex }];
  }
  if (role) {
    filter.role = role;
  }
  return filter;
}

// user list ও pagination database থেকেই তৈরি করা হয়।
export async function getAdminUsers(
  search: string | undefined,
  role: UserDocument["role"] | undefined,
  page: number,
  limit: number,
): Promise<AdminPage<AdminUserView>> {
  const filter = createUserFilter(search, role);
  const [items, total] = await Promise.all([
    adminUsersCollection
      .find(filter, { projection: USER_PROJECTION })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    adminUsersCollection.countDocuments(filter),
  ]);
  return createPage(items, total, page, limit);
}

// নির্দিষ্ট user-এর profile ও সংশ্লিষ্ট order-গুলো আনা হয়।
export async function getAdminUserDetails(
  id: string,
): Promise<{ user: AdminUserView; orders: Document[] } | null> {
  const userId = new ObjectId(id);
  const user = await adminUsersCollection.findOne(
    { _id: userId },
    { projection: USER_PROJECTION },
  );
  if (!user) {
    return null;
  }
  const orders = await adminOrdersCollection
    .find({ $or: [{ buyerId: userId }, { sellerId: userId }] })
    .sort({ createdAt: -1 })
    .toArray();
  return { user, orders };
}

// seller status অনুযায়ী seller list তৈরি করা হয়।
export async function getAdminSellers(
  sellerStatus: AdminSellerStatus | undefined,
  page: number,
  limit: number,
): Promise<AdminPage<AdminUserView>> {
  const filter: Filter<UserDocument> = { role: "seller" };
  if (sellerStatus) {
    filter.sellerStatus = sellerStatus;
  }
  const [items, total] = await Promise.all([
    adminUsersCollection
      .find(filter, { projection: USER_PROJECTION })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    adminUsersCollection.countDocuments(filter),
  ]);
  return createPage(items, total, page, limit);
}

// seller profile, listings এবং buyer-সহ sales একত্রে আনা হয়।
export async function getAdminSellerDetails(
  id: string,
): Promise<{
  seller: AdminUserView;
  listings: Document[];
  sales: Document[];
} | null> {
  const sellerId = new ObjectId(id);
  const seller = await adminUsersCollection.findOne(
    { _id: sellerId, role: "seller" },
    { projection: USER_PROJECTION },
  );
  if (!seller) {
    return null;
  }

  const [listings, sales] = await Promise.all([
    adminListingsCollection
      .find({ sellerId, isDeleted: { $ne: true } })
      .sort({ createdAt: -1 })
      .toArray(),
    adminOrdersCollection
      .aggregate<Document>([
        // নির্দিষ্ট seller-এর সব order বাছাই করা হয়।
        { $match: { sellerId } },
        // buyer-এর নিরাপদ profile তথ্য যোগ করা হয়।
        {
          $lookup: {
            from: "users",
            localField: "buyerId",
            foreignField: "_id",
            pipeline: [{ $project: { name: 1, email: 1, profileImage: 1 } }],
            as: "buyerDocuments",
          },
        },
        // buyer profile-টি sales record-এ বসানো হয়।
        {
          $set: {
            buyer: {
              $ifNull: [{ $arrayElemAt: ["$buyerDocuments", 0] }, null],
            },
          },
        },
        // lookup-এর temporary field বাদ দেওয়া হয়।
        { $unset: "buyerDocuments" },
        // সাম্প্রতিক sales আগে দেখানো হয়।
        { $sort: { createdAt: -1, _id: -1 } },
      ])
      .toArray(),
  ]);
  return { seller, listings, sales };
}

// order filters-গুলো MongoDB match stage-এ রূপান্তর করা হয়।
function createOrderMatch(filters: AdminOrderFilters): Document {
  const match: Document = {};
  if (filters.status) {
    match.status = filters.status;
  }
  if (filters.paymentStatus) {
    match.paymentStatus = filters.paymentStatus;
  }
  if (filters.dateFrom || filters.dateTo) {
    const createdAt: Document = {};
    if (filters.dateFrom) {
      createdAt.$gte = filters.dateFrom;
    }
    if (filters.dateTo) {
      createdAt.$lte = filters.dateTo;
    }
    match.createdAt = createdAt;
  }
  return match;
}

// order-এ buyer ও seller-এর সীমিত profile যুক্ত করা হয়।
function orderUserStages(): Document[] {
  return [
    // buyer-এর নিরাপদ profile তথ্য lookup করা হয়।
    {
      $lookup: {
        from: "users",
        localField: "buyerId",
        foreignField: "_id",
        pipeline: [{ $project: { name: 1, email: 1, profileImage: 1 } }],
        as: "buyerDocuments",
      },
    },
    // seller-এর নিরাপদ profile তথ্য lookup করা হয়।
    {
      $lookup: {
        from: "users",
        localField: "sellerId",
        foreignField: "_id",
        pipeline: [{ $project: { name: 1, email: 1, profileImage: 1 } }],
        as: "sellerDocuments",
      },
    },
  ];
}

// admin-এর order search, filters, pagination ও participant তথ্য তৈরি করা হয়।
export async function getAdminOrders(
  filters: AdminOrderFilters,
  page: number,
  limit: number,
): Promise<AdminPage<Document>> {
  const pipeline: Document[] = [
    // status, payment এবং date filters প্রয়োগ করা হয়।
    { $match: createOrderMatch(filters) },
    ...orderUserStages(),
  ];

  if (filters.search) {
    pipeline.push(
      // order id search-এর জন্য id-কে string করা হয়।
      { $set: { orderIdText: { $toString: "$_id" } } },
      // order id, buyer email অথবা seller email দিয়ে search করা হয়।
      {
        $match: {
          $or: [
            { orderIdText: createSearchRegex(filters.search) },
            { "buyerDocuments.email": createSearchRegex(filters.search) },
            { "sellerDocuments.email": createSearchRegex(filters.search) },
          ],
        },
      },
    );
  }

  pipeline.push({
    // ফলাফল ও মোট সংখ্যা এক query-তে pagination-সহ ফেরত দেওয়া হয়।
    $facet: {
      items: [
        { $sort: { createdAt: -1, _id: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        {
          $set: {
            buyer: {
              $ifNull: [{ $arrayElemAt: ["$buyerDocuments", 0] }, null],
            },
            seller: {
              $ifNull: [{ $arrayElemAt: ["$sellerDocuments", 0] }, null],
            },
          },
        },
        { $unset: ["buyerDocuments", "sellerDocuments", "orderIdText"] },
      ],
      counts: [{ $count: "total" }],
    },
  });

  const result = await adminOrdersCollection
    .aggregate<{
      items: Document[];
      counts: Array<{ total: number }>;
    }>(pipeline)
    .next();
  const total = result?.counts[0]?.total || 0;
  return createPage(result?.items || [], total, page, limit);
}

// নির্দিষ্ট order-এর buyer ও seller profile যুক্ত করা হয়।
export async function getAdminOrderDetails(id: string): Promise<Document | null> {
  const result = await adminOrdersCollection
    .aggregate<Document>([
      // নির্দিষ্ট order-টি বাছাই করা হয়।
      { $match: { _id: new ObjectId(id) } },
      ...orderUserStages(),
      // participant profile-গুলো order response-এ বসানো হয়।
      {
        $set: {
          buyer: {
            $ifNull: [{ $arrayElemAt: ["$buyerDocuments", 0] }, null],
          },
          seller: {
            $ifNull: [{ $arrayElemAt: ["$sellerDocuments", 0] }, null],
          },
        },
      },
      // lookup-এর temporary field বাদ দেওয়া হয়।
      { $unset: ["buyerDocuments", "sellerDocuments"] },
    ])
    .next();
  return result || null;
}

// admin user mutation-এর ফলাফল চিহ্নিত করা হয়।
export type AdminMutationResult =
  | { kind: "updated"; user: AdminUserView }
  | { kind: "not-found" }
  | { kind: "protected-admin" };

// admin account পরিবর্তন না করে user-কে ban বা unban করা হয়।
export async function setUserBanned(
  id: string,
  isBanned: boolean,
): Promise<AdminMutationResult> {
  const userId = new ObjectId(id);
  const updated = await adminUsersCollection.findOneAndUpdate(
    { _id: userId, role: { $ne: "admin" } },
    { $set: { isBanned, updatedAt: new Date() } },
    { returnDocument: "after", projection: USER_PROJECTION },
  );
  if (updated) {
    return { kind: "updated", user: updated };
  }
  const existing = await adminUsersCollection.findOne(
    { _id: userId },
    { projection: { role: 1 } },
  );
  if (!existing) {
    return { kind: "not-found" };
  }
  return existing.role === "admin"
    ? { kind: "protected-admin" }
    : { kind: "not-found" };
}

// admin account পরিবর্তন না করে user-কে approved seller করা হয়।
export async function promoteUserToSeller(
  id: string,
): Promise<AdminMutationResult> {
  const userId = new ObjectId(id);
  const updated = await adminUsersCollection.findOneAndUpdate(
    { _id: userId, role: { $ne: "admin" } },
    {
      $set: {
        role: "seller",
        sellerStatus: "approved",
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after", projection: USER_PROJECTION },
  );
  if (updated) {
    return { kind: "updated", user: updated };
  }
  const existing = await adminUsersCollection.findOne(
    { _id: userId },
    { projection: { role: 1 } },
  );
  if (!existing) {
    return { kind: "not-found" };
  }
  return existing.role === "admin"
    ? { kind: "protected-admin" }
    : { kind: "not-found" };
}

// শুধু seller account-এ suspension flag প্রয়োগ করা হয়।
export async function suspendSeller(
  id: string,
): Promise<
  | { kind: "updated"; user: AdminUserView }
  | { kind: "not-found" }
> {
  const updated = await adminUsersCollection.findOneAndUpdate(
    { _id: new ObjectId(id), role: "seller" },
    { $set: { isBanned: true, updatedAt: new Date() } },
    { returnDocument: "after", projection: USER_PROJECTION },
  );
  return updated
    ? { kind: "updated", user: updated }
    : { kind: "not-found" };
}

// application না থাকা pending seller-কেও approve/reject করে notification ও email পাঠানো হয়।
export async function reviewPendingSeller(
  id: string,
  decision: "approved" | "rejected",
  adminId: string,
): Promise<
  | { kind: "updated"; user: AdminUserView }
  | { kind: "not-found" }
  | { kind: "not-pending" }
> {
  const sellerId = new ObjectId(id);
  const now = new Date();
  const updated = await adminUsersCollection.findOneAndUpdate(
    { _id: sellerId, role: "seller", sellerStatus: "pending" },
    { $set: { sellerStatus: decision, updatedAt: now } },
    { returnDocument: "after", projection: USER_PROJECTION },
  );
  if (!updated) {
    const existing = await adminUsersCollection.findOne(
      { _id: sellerId, role: "seller" },
      { projection: { _id: 1 } },
    );
    return existing ? { kind: "not-pending" } : { kind: "not-found" };
  }

  // কোনো pending sellerApplication থাকলে সেটিও একই সিদ্ধান্তে হালনাগাদ করা হয়।
  await adminSellerApplicationsCollection.updateMany(
    { userId: sellerId, status: "pending" },
    {
      $set: {
        status: decision,
        reviewedBy: new ObjectId(adminId),
        reviewedAt: now,
        updatedAt: now,
      },
    },
  );

  await createNotification(
    sellerId,
    decision === "approved"
      ? "Your seller application was approved"
      : "Your seller application was rejected",
    decision === "approved"
      ? "/dashboard/seller"
      : "/dashboard/user/become-seller",
  );

  try {
    if (updated.email) {
      await sendEmail(
        updated.email,
        decision === "approved"
          ? "Your HaatNexus seller application was approved"
          : "Your HaatNexus seller application was rejected",
        decision === "approved"
          ? "<p>Your seller account was approved. You can now manage your seller dashboard on HaatNexus.</p>"
          : "<p>Your seller account request was not approved. Please review your details before applying again.</p>",
      );
    }
  } catch {
    console.error("Seller review email could not be prepared");
  }

  return { kind: "updated", user: updated };
}
