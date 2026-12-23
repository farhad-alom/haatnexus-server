import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { sendResponse } from "../../utils/sendResponse.js";
import type { OrderDocument } from "../orders/orders.model.js";
import type { UserDocument } from "../users/users.model.js";
import type { AdminOrderFilters, AdminSellerStatus } from "./admin.model.js";
import {
  getAdminOrderDetails,
  getAdminOrders,
  getAdminSellerDetails,
  getAdminSellers,
  getAdminUserDetails,
  getAdminUsers,
  promoteUserToSeller,
  reviewPendingSeller,
  setUserBanned,
  suspendSeller,
} from "./admin.service.js";

const USER_ROLES: UserDocument["role"][] = ["user", "seller", "admin"];
const SELLER_STATUSES: AdminSellerStatus[] = ["pending", "approved", "rejected"];
const ORDER_STATUSES: OrderDocument["status"][] = [
  "pending",
  "confirmed",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
];
const PAYMENT_STATUSES: OrderDocument["paymentStatus"][] = [
  "unpaid",
  "paid",
  "failed",
  "refunded",
];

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
): { page: number; limit: number } | null {
  const pageText = getQueryString(req.query.page);
  const limitText = getQueryString(req.query.limit);
  if (pageText === null || limitText === null) {
    return null;
  }

  const page = pageText === undefined ? 1 : Number(pageText);
  const limit = limitText === undefined ? 20 : Number(limitText);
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

// date-only value-কে সঠিক UTC দিনের সীমায় রূপান্তর করা হয়।
function parseDate(value: string, endOfDay: boolean): Date | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    ) {
      return null;
    }
    if (endOfDay) {
      date.setUTCHours(23, 59, 59, 999);
    }
    return date;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// user search ও role filter validate করে paginated list পাঠানো হয়।
export async function handleGetAdminUsers(req: Request, res: Response) {
  try {
    const search = getQueryString(req.query.search);
    const roleText = getQueryString(req.query.role);
    const pagination = getPagination(req);
    if (
      search === null ||
      roleText === null ||
      !pagination ||
      (search !== undefined && search.length > 100) ||
      (roleText !== undefined &&
        roleText !== "" &&
        !USER_ROLES.includes(roleText as UserDocument["role"]))
    ) {
      return sendResponse(res, 400, false, "Invalid user filters or pagination");
    }

    const users = await getAdminUsers(
      search || undefined,
      roleText ? (roleText as UserDocument["role"]) : undefined,
      pagination.page,
      pagination.limit,
    );
    return sendResponse(res, 200, true, "Users fetched successfully", users);
  } catch (error) {
    console.error("Get admin users failed:", error);
    return sendResponse(res, 500, false, "Failed to fetch users");
  }
}

// user id যাচাই করে তার details ও orders পাঠানো হয়।
export async function handleGetAdminUserDetails(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid user id");
    }
    const details = await getAdminUserDetails(id);
    if (!details) {
      return sendResponse(res, 404, false, "User not found");
    }
    return sendResponse(res, 200, true, "User details fetched successfully", details);
  } catch (error) {
    console.error("Get admin user details failed:", error);
    return sendResponse(res, 500, false, "Failed to fetch user details");
  }
}

// seller status filter যাচাই করে paginated seller list পাঠানো হয়।
export async function handleGetAdminSellers(req: Request, res: Response) {
  try {
    const statusText = getQueryString(req.query.sellerStatus);
    const pagination = getPagination(req);
    if (
      statusText === null ||
      !pagination ||
      (statusText !== undefined &&
        statusText !== "" &&
        !SELLER_STATUSES.includes(statusText as AdminSellerStatus))
    ) {
      return sendResponse(res, 400, false, "Invalid seller filters or pagination");
    }

    const sellers = await getAdminSellers(
      statusText ? (statusText as AdminSellerStatus) : undefined,
      pagination.page,
      pagination.limit,
    );
    return sendResponse(res, 200, true, "Sellers fetched successfully", sellers);
  } catch (error) {
    console.error("Get admin sellers failed:", error);
    return sendResponse(res, 500, false, "Failed to fetch sellers");
  }
}

// seller id যাচাই করে profile, listings ও sales পাঠানো হয়।
export async function handleGetAdminSellerDetails(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid seller id");
    }
    const details = await getAdminSellerDetails(id);
    if (!details) {
      return sendResponse(res, 404, false, "Seller not found");
    }
    return sendResponse(res, 200, true, "Seller details fetched successfully", details);
  } catch (error) {
    console.error("Get admin seller details failed:", error);
    return sendResponse(res, 500, false, "Failed to fetch seller details");
  }
}

// order filters, date range ও pagination validate করা হয়।
export async function handleGetAdminOrders(req: Request, res: Response) {
  try {
    const search = getQueryString(req.query.search);
    const statusText = getQueryString(req.query.status);
    const paymentText = getQueryString(req.query.paymentStatus);
    const dateFromText = getQueryString(req.query.dateFrom);
    const dateToText = getQueryString(req.query.dateTo);
    const pagination = getPagination(req);
    if (
      search === null ||
      statusText === null ||
      paymentText === null ||
      dateFromText === null ||
      dateToText === null ||
      !pagination ||
      (search !== undefined && search.length > 100) ||
      (statusText !== undefined &&
        statusText !== "" &&
        !ORDER_STATUSES.includes(statusText as OrderDocument["status"])) ||
      (paymentText !== undefined &&
        paymentText !== "" &&
        !PAYMENT_STATUSES.includes(
          paymentText as OrderDocument["paymentStatus"],
        ))
    ) {
      return sendResponse(res, 400, false, "Invalid order filters or pagination");
    }

    const dateFrom =
      dateFromText === undefined || dateFromText === ""
        ? undefined
        : parseDate(dateFromText, false);
    const dateTo =
      dateToText === undefined || dateToText === ""
        ? undefined
        : parseDate(dateToText, true);
    if (
      (dateFromText && !dateFrom) ||
      (dateToText && !dateTo) ||
      (dateFrom && dateTo && dateFrom > dateTo)
    ) {
      return sendResponse(res, 400, false, "Select a valid order date range");
    }

    const filters: AdminOrderFilters = {
      search: search || undefined,
      status:
        statusText && ORDER_STATUSES.includes(statusText as OrderDocument["status"])
          ? (statusText as OrderDocument["status"])
          : undefined,
      paymentStatus:
        paymentText &&
        PAYMENT_STATUSES.includes(paymentText as OrderDocument["paymentStatus"])
          ? (paymentText as OrderDocument["paymentStatus"])
          : undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    };
    const orders = await getAdminOrders(
      filters,
      pagination.page,
      pagination.limit,
    );
    return sendResponse(res, 200, true, "Orders fetched successfully", orders);
  } catch (error) {
    console.error("Get admin orders failed:", error);
    return sendResponse(res, 500, false, "Failed to fetch orders");
  }
}

// order id যাচাই করে নির্দিষ্ট order পাঠানো হয়।
export async function handleGetAdminOrderDetails(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid order id");
    }
    const order = await getAdminOrderDetails(id);
    if (!order) {
      return sendResponse(res, 404, false, "Order not found");
    }
    return sendResponse(res, 200, true, "Order details fetched successfully", order);
  } catch (error) {
    console.error("Get admin order details failed:", error);
    return sendResponse(res, 500, false, "Failed to fetch order details");
  }
}

// mutation result-কে উপযুক্ত HTTP response-এ রূপান্তর করা হয়।
function sendMutationResponse(
  res: Response,
  result: Awaited<ReturnType<typeof setUserBanned>>,
  successMessage: string,
) {
  if (result.kind === "not-found") {
    return sendResponse(res, 404, false, "User not found");
  }
  if (result.kind === "protected-admin") {
    return sendResponse(res, 403, false, "Admin accounts cannot be changed");
  }
  return sendResponse(res, 200, true, successMessage, result.user);
}

// non-admin user-কে ban করা হয়।
export async function handleBanUser(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid user id");
    }
    return sendMutationResponse(
      res,
      await setUserBanned(id, true),
      "User banned successfully",
    );
  } catch (error) {
    console.error("Ban user failed:", error);
    return sendResponse(res, 500, false, "Failed to ban user");
  }
}

// non-admin user-এর ban অপসারণ করা হয়।
export async function handleUnbanUser(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid user id");
    }
    return sendMutationResponse(
      res,
      await setUserBanned(id, false),
      "User unbanned successfully",
    );
  } catch (error) {
    console.error("Unban user failed:", error);
    return sendResponse(res, 500, false, "Failed to unban user");
  }
}

// non-admin user-কে approved seller role দেওয়া হয়।
export async function handlePromoteUser(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid user id");
    }
    return sendMutationResponse(
      res,
      await promoteUserToSeller(id),
      "User promoted to seller successfully",
    );
  } catch (error) {
    console.error("Promote user failed:", error);
    return sendResponse(res, 500, false, "Failed to promote user");
  }
}

// seller account-এ suspension flag প্রয়োগ করা হয়।
export async function handleSuspendSeller(req: Request, res: Response) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid seller id");
    }
    const result = await suspendSeller(id);
    if (result.kind === "not-found") {
      return sendResponse(res, 404, false, "Seller not found");
    }
    return sendResponse(res, 200, true, "Seller suspended successfully", result.user);
  } catch (error) {
    console.error("Suspend seller failed:", error);
    return sendResponse(res, 500, false, "Failed to suspend seller");
  }
}

// pending seller (যাদের আলাদা application নেই তারাও) approve বা reject করা হয়।
async function handleReviewSellerDecision(
  req: Request,
  res: Response,
  decision: "approved" | "rejected",
) {
  try {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ObjectId.isValid(id)) {
      return sendResponse(res, 400, false, "Invalid seller id");
    }
    const result = await reviewPendingSeller(id, decision, req.user!.id);
    if (result.kind === "not-found") {
      return sendResponse(res, 404, false, "Seller not found");
    }
    if (result.kind === "not-pending") {
      return sendResponse(res, 409, false, "Only pending sellers can be reviewed");
    }
    return sendResponse(
      res,
      200,
      true,
      decision === "approved" ? "Seller approved successfully" : "Seller rejected successfully",
      result.user,
    );
  } catch (error) {
    console.error("Review seller failed:", error);
    return sendResponse(res, 500, false, "Failed to review seller");
  }
}

export async function handleApproveSeller(req: Request, res: Response) {
  return handleReviewSellerDecision(req, res, "approved");
}

export async function handleRejectSeller(req: Request, res: Response) {
  return handleReviewSellerDecision(req, res, "rejected");
}
