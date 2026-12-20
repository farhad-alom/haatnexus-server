import { ObjectId, type Document } from "mongodb";
import {
  statsListingsCollection,
  statsOrdersCollection,
  statsReviewsCollection,
  statsUsersCollection,
  type SellerStatsResponse,
  type UserStatsResponse,
} from "./stats.model.js";

interface UserOrderTotals {
  totalOrders: number;
  totalAmountSpent: number;
}

interface WishlistCount {
  wishlistCount: number;
}

interface SellerOrderTotals {
  totalOrdersReceived: number;
  totalSalesRevenue: number;
  pendingShipments: number;
}

interface ListingStatusCount {
  status: string;
  count: number;
}

interface MonthlyOrderStats {
  month: string;
  revenue: number;
  orders: number;
}

// buyer-এর সব order ও paid amount aggregation দিয়ে গণনা করা হয়।
async function getUserOrderTotals(buyerId: ObjectId): Promise<UserOrderTotals> {
  const pipeline: Document[] = [
    // buyer-এর order-গুলো বাছাই করা হয়।
    { $match: { buyerId } },
    // মোট order এবং paid amount একসাথে যোগ করা হয়।
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        totalAmountSpent: {
          $sum: {
            $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
          },
        },
      },
    },
    // response থেকে group id বাদ দেওয়া হয়।
    { $project: { _id: 0, totalOrders: 1, totalAmountSpent: 1 } },
  ];

  const totals = await statsOrdersCollection
    .aggregate<UserOrderTotals>(pipeline)
    .next();
  return totals || { totalOrders: 0, totalAmountSpent: 0 };
}

// buyer-এর wishlist array length aggregation দিয়ে গণনা করা হয়।
async function getUserWishlistCount(userId: ObjectId): Promise<number> {
  const pipeline: Document[] = [
    // নির্দিষ্ট user-কে বাছাই করা হয়।
    { $match: { _id: userId } },
    // array হলে তার দৈর্ঘ্য, অন্যথায় শূন্য গণনা করা হয়।
    {
      $project: {
        _id: 0,
        wishlistCount: {
          $cond: [
            { $isArray: "$wishlist" },
            { $size: "$wishlist" },
            0,
          ],
        },
      },
    },
  ];

  const result = await statsUsersCollection
    .aggregate<WishlistCount>(pipeline)
    .next();
  return result?.wishlistCount || 0;
}

// buyer-এর সর্বশেষ পাঁচটি order aggregation দিয়ে আনা হয়।
async function getUserRecentOrders(buyerId: ObjectId): Promise<Document[]> {
  const pipeline: Document[] = [
    // buyer-এর order-গুলো বাছাই করা হয়।
    { $match: { buyerId } },
    // নতুন order আগে রাখা হয়।
    { $sort: { createdAt: -1 } },
    // শুধু সর্বশেষ পাঁচটি order রাখা হয়।
    { $limit: 5 },
    // dashboard-এর জন্য প্রয়োজনীয় order field রাখা হয়।
    {
      $project: {
        _id: 1,
        listingId: 1,
        listingSnapshot: 1,
        amount: 1,
        status: 1,
        paymentStatus: 1,
        createdAt: 1,
      },
    },
  ];
  return statsOrdersCollection.aggregate<Document>(pipeline).toArray();
}

// buyer-এর সর্বশেষ পাঁচটি review এবং listing title aggregation দিয়ে আনা হয়।
async function getUserRecentReviews(reviewerId: ObjectId): Promise<Document[]> {
  const pipeline: Document[] = [
    // reviewer-এর নিজের review-গুলো বাছাই করা হয়।
    { $match: { reviewerId } },
    // নতুন review আগে রাখা হয়।
    { $sort: { createdAt: -1 } },
    // শুধু সর্বশেষ পাঁচটি review রাখা হয়।
    { $limit: 5 },
    // review listing-এর title যুক্ত করা হয়।
    {
      $lookup: {
        from: "listings",
        localField: "listingId",
        foreignField: "_id",
        pipeline: [
          // listing title ছাড়া অতিরিক্ত field নেওয়া হয় না।
          { $project: { title: 1 } },
        ],
        as: "listingDocuments",
      },
    },
    // প্রথম listing-টি review response-এ বসানো হয়।
    {
      $set: {
        listing: { $arrayElemAt: ["$listingDocuments", 0] },
      },
    },
    // temporary lookup array বাদ দেওয়া হয়।
    { $unset: "listingDocuments" },
  ];
  return statsReviewsCollection.aggregate<Document>(pipeline).toArray();
}

// buyer dashboard-এর সব সংখ্যা এবং সাম্প্রতিক record তৈরি করা হয়।
export async function getUserStats(userIdText: string): Promise<UserStatsResponse> {
  const userId = new ObjectId(userIdText);
  const [totals, wishlistCount, recentOrders, recentReviews] = await Promise.all([
    getUserOrderTotals(userId),
    getUserWishlistCount(userId),
    getUserRecentOrders(userId),
    getUserRecentReviews(userId),
  ]);
  return { ...totals, wishlistCount, recentOrders, recentReviews };
}

// seller-এর listing status count aggregation দিয়ে গণনা করা হয়।
async function getSellerListingCounts(
  sellerId: ObjectId,
): Promise<SellerStatsResponse["listingsByStatus"]> {
  const pipeline: Document[] = [
    // seller-এর active, pending ও sold listing-গুলো বাছাই করা হয়।
    {
      $match: {
        sellerId,
        isDeleted: { $ne: true },
        status: { $in: ["active", "pending", "sold"] },
      },
    },
    // প্রতিটি status-এর listing সংখ্যা গণনা করা হয়।
    { $group: { _id: "$status", count: { $sum: 1 } } },
    // status ও count-কে নির্দিষ্ট response shape-এ রাখা হয়।
    { $project: { _id: 0, status: "$_id", count: 1 } },
    // status নাম অনুযায়ী sort করা হয়।
    { $sort: { status: 1 } },
  ];
  const counts = await statsListingsCollection
    .aggregate<ListingStatusCount>(pipeline)
    .toArray();
  return {
    active: counts.find((item) => item.status === "active")?.count || 0,
    pending: counts.find((item) => item.status === "pending")?.count || 0,
    sold: counts.find((item) => item.status === "sold")?.count || 0,
  };
}

// seller-এর order count, paid revenue ও confirmed shipments গণনা করা হয়।
async function getSellerOrderTotals(
  sellerId: ObjectId,
): Promise<SellerOrderTotals> {
  const pipeline: Document[] = [
    // seller-এর সব order-গুলো বাছাই করা হয়।
    { $match: { sellerId } },
    // order, paid amount ও confirmed shipment গণনা করা হয়।
    {
      $group: {
        _id: null,
        totalOrdersReceived: { $sum: 1 },
        totalSalesRevenue: {
          $sum: {
            $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
          },
        },
        pendingShipments: {
          $sum: {
            $cond: [{ $eq: ["$status", "confirmed"] }, 1, 0],
          },
        },
      },
    },
    // group id বাদ দিয়ে summary field ফেরত দেওয়া হয়।
    {
      $project: {
        _id: 0,
        totalOrdersReceived: 1,
        totalSalesRevenue: 1,
        pendingShipments: 1,
      },
    },
  ];
  const totals = await statsOrdersCollection
    .aggregate<SellerOrderTotals>(pipeline)
    .next();
  return totals || {
    totalOrdersReceived: 0,
    totalSalesRevenue: 0,
    pendingShipments: 0,
  };
}

// seller-এর সর্বশেষ পাঁচটি order এবং buyer-এর public name/image আনা হয়।
async function getSellerRecentOrders(sellerId: ObjectId): Promise<Document[]> {
  const pipeline: Document[] = [
    // seller-এর order-গুলো বাছাই করা হয়।
    { $match: { sellerId } },
    // নতুন order আগে রাখা হয়।
    { $sort: { createdAt: -1 } },
    // শুধু সর্বশেষ পাঁচটি order রাখা হয়।
    { $limit: 5 },
    // buyer-এর সীমিত profile তথ্য যুক্ত করা হয়।
    {
      $lookup: {
        from: "users",
        localField: "buyerId",
        foreignField: "_id",
        pipeline: [
          // buyer-এর শুধু public name ও image রাখা হয়।
          { $project: { name: 1, profileImage: 1 } },
        ],
        as: "buyerDocuments",
      },
    },
    // buyer lookup-এর প্রথম ফল response-এ বসানো হয়।
    { $set: { buyer: { $arrayElemAt: ["$buyerDocuments", 0] } } },
    // temporary lookup array বাদ দেওয়া হয়।
    { $unset: "buyerDocuments" },
  ];
  return statsOrdersCollection.aggregate<Document>(pipeline).toArray();
}

// seller-এর ছয় মাসের revenue এবং order trend aggregation দিয়ে তৈরি করা হয়।
async function getSellerMonthlyTrends(
  sellerId: ObjectId,
  now: Date,
): Promise<{
  monthlyRevenueTrend: SellerStatsResponse["monthlyRevenueTrend"];
  monthlyOrderTrend: SellerStatsResponse["monthlyOrderTrend"];
}> {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1),
  );
  const pipeline: Document[] = [
    // ছয় মাসের window-তে seller-এর order-গুলো বাছাই করা হয়।
    { $match: { sellerId, createdAt: { $gte: start } } },
    // year-month অনুযায়ী paid revenue এবং order count যোগ করা হয়।
    {
      $group: {
        _id: {
          $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: "UTC" },
        },
        revenue: {
          $sum: {
            $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
          },
        },
        orders: { $sum: 1 },
      },
    },
    // month নাম ও trend values response-এ রাখা হয়।
    { $project: { _id: 0, month: "$_id", revenue: 1, orders: 1 } },
    // মাসগুলো পুরনো থেকে নতুন সাজানো হয়।
    { $sort: { month: 1 } },
  ];
  const monthlyResults = await statsOrdersCollection
    .aggregate<MonthlyOrderStats>(pipeline)
    .toArray();
  const byMonth = new Map(monthlyResults.map((item) => [item.month, item]));
  const months: MonthlyOrderStats[] = [];

  // aggregation-এ অনুপস্থিত মাসগুলো শূন্য দিয়ে পূরণ করা হয়।
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1),
    );
    const month = `${date.getUTCFullYear()}-${String(
      date.getUTCMonth() + 1,
    ).padStart(2, "0")}`;
    const result = byMonth.get(month);
    months.push({
      month,
      revenue: result?.revenue || 0,
      orders: result?.orders || 0,
    });
  }

  return {
    monthlyRevenueTrend: months.map(({ month, revenue }) => ({ month, revenue })),
    monthlyOrderTrend: months.map(({ month, orders }) => ({ month, orders })),
  };
}

// seller dashboard-এর সব aggregation result এক response-এ যুক্ত করা হয়।
export async function getSellerStats(
  sellerIdText: string,
): Promise<SellerStatsResponse> {
  const sellerId = new ObjectId(sellerIdText);
  const now = new Date();
  const [listingsByStatus, orderTotals, recentOrders, trends] = await Promise.all([
    getSellerListingCounts(sellerId),
    getSellerOrderTotals(sellerId),
    getSellerRecentOrders(sellerId),
    getSellerMonthlyTrends(sellerId, now),
  ]);
  return { listingsByStatus, ...orderTotals, recentOrders, ...trends };
}
