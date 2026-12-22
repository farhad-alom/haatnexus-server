import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { createNotification } from "../notifications/notifications.service.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { sendEmail } from "../../utils/sendEmail.js";
import { usersCollection } from "../users/users.model.js";
import type { ShippingAddress } from "./orders.model.js";
import {
  cancelOrder,
  createOrder,
  deliverOrder,
  getOrderById,
  getOrdersByBuyer,
  getOrdersBySeller,
  shipOrder,
} from "./orders.service.js";

const SHIPPING_ADDRESS_FIELDS = ["name", "phone", "address", "city"];

// body object এবং string field হাতে যাচাই করা হয়।
function getBody(body: unknown): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  return body as Record<string, unknown>;
}

// ঠিকানার প্রতিটি field required এবং সীমিত দৈর্ঘ্যের কি না যাচাই করা হয়।
function getShippingAddress(value: unknown): ShippingAddress | null {
  const address = getBody(value);
  if (!address) {
    return null;
  }

  for (const field of SHIPPING_ADDRESS_FIELDS) {
    const text = address[field];
    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.trim().length > 300
    ) {
      return null;
    }
  }

  return {
    name: (address.name as string).trim(),
    phone: (address.phone as string).trim(),
    address: (address.address as string).trim(),
    city: (address.city as string).trim(),
  };
}

// route parameter একক বৈধ order id কি না যাচাই করা হয়।
function getOrderId(req: Request): string | null {
  const id = req.params.id;
  return typeof id === "string" && ObjectId.isValid(id) ? id : null;
}

// response status অনুযায়ী order action-এর ফল পাঠানো হয়।
function sendOrderActionResult(
  res: Response,
  result: Awaited<ReturnType<typeof shipOrder>>,
) {
  if (result.kind === "not-found") {
    return sendResponse(res, 404, false, "Order not found");
  }
  if (result.kind === "forbidden") {
    return sendResponse(res, 403, false, "Forbidden: You cannot update this order");
  }
  if (result.kind === "invalid-status") {
    return sendResponse(res, 409, false, "Order status does not allow this action");
  }
  return sendResponse(res, 200, true, "Order status updated", result.order);
}

// database listing থেকে amount নিয়ে নতুন অথবা existing order ফেরত দেওয়া হয়।
export async function handleCreateOrder(req: Request, res: Response) {
  const body = getBody(req.body);
  if (
    !body ||
    Object.keys(body).some(
      (key) => key !== "listingId" && key !== "shippingAddress",
    ) ||
    typeof body.listingId !== "string" ||
    !ObjectId.isValid(body.listingId)
  ) {
    return sendResponse(res, 400, false, "A valid listingId is required");
  }

  const shippingAddress = getShippingAddress(body.shippingAddress);
  if (!shippingAddress) {
    return sendResponse(res, 400, false, "A valid shippingAddress is required");
  }

  try {
    const result = await createOrder(
      req.user!.id,
      body.listingId,
      shippingAddress,
    );
    if (result.kind === "listing-unavailable") {
      return sendResponse(
        res,
        409,
        false,
        "Listing is unavailable or cannot be purchased by its seller",
      );
    }
    if (result.kind === "existing") {
      return sendResponse(res, 200, true, "Existing open order reused", result.order);
    }
    return sendResponse(res, 201, true, "Order created", result.order);
  } catch (error) {
    console.error("Create order failed:", error);
    return sendResponse(res, 500, false, "Failed to create order");
  }
}

// login user-এর buyer order তালিকা পাঠানো হয়।
export async function handleGetMyOrders(req: Request, res: Response) {
  try {
    const orders = await getOrdersByBuyer(req.user!.id);
    return sendResponse(res, 200, true, "Orders retrieved", orders);
  } catch (error) {
    console.error("Get buyer orders failed:", error);
    return sendResponse(res, 500, false, "Failed to retrieve orders");
  }
}

// approved seller-এর sales তালিকা পাঠানো হয়।
export async function handleGetSales(req: Request, res: Response) {
  try {
    const orders = await getOrdersBySeller(req.user!.id);
    return sendResponse(res, 200, true, "Sales retrieved", orders);
  } catch (error) {
    console.error("Get seller sales failed:", error);
    return sendResponse(res, 500, false, "Failed to retrieve sales");
  }
}

// buyer, seller অথবা admin-কে order details দেখতে দেওয়া হয়।
export async function handleGetOrder(req: Request, res: Response) {
  const id = getOrderId(req);
  if (!id) {
    return sendResponse(res, 400, false, "Invalid order id");
  }

  try {
    const order = await getOrderById(id);
    if (!order) {
      return sendResponse(res, 404, false, "Order not found");
    }
    const isAllowed =
      req.user!.role === "admin" ||
      order.buyerId.toString() === req.user!.id ||
      order.sellerId.toString() === req.user!.id;
    if (!isAllowed) {
      return sendResponse(res, 403, false, "Forbidden: You cannot view this order");
    }
    return sendResponse(res, 200, true, "Order retrieved", order);
  } catch (error) {
    console.error("Get order failed:", error);
    return sendResponse(res, 500, false, "Failed to retrieve order");
  }
}

// order id যাচাই করে seller-এর shipping transition চালানো হয়।
export async function handleShipOrder(req: Request, res: Response) {
  const id = getOrderId(req);
  if (!id) {
    return sendResponse(res, 400, false, "Invalid order id");
  }

  try {
    const result = await shipOrder(id, req.user!.id);
    if (result.kind === "updated") {
      await createNotification(
        result.order.buyerId,
        `Your order "${result.order.listingSnapshot.title}" has been shipped`,
        `/dashboard/user/orders/${result.order._id.toString()}`,
      );
      // order shipped হলে buyer-কে email পাঠানো হয়।
      try {
        const buyer = await usersCollection.findOne(
          { _id: result.order.buyerId },
          { projection: { email: 1 } },
        );
        if (buyer?.email) {
          await sendEmail(
            buyer.email,
            "Your HaatNexus order has shipped",
            `<p>Your order ${result.order._id.toString()} has shipped.</p><p>Check your order page for updates.</p>`,
          );
        }
      } catch {
        console.error("Order shipped email could not be prepared");
      }
    }
    return sendOrderActionResult(res, result);
  } catch (error) {
    console.error("Ship order failed:", error);
    return sendResponse(res, 500, false, "Failed to ship order");
  }
}

// buyer অথবা approved seller-এর delivery transition চালানো হয়।
export async function handleDeliverOrder(req: Request, res: Response) {
  const id = getOrderId(req);
  if (!id) {
    return sendResponse(res, 400, false, "Invalid order id");
  }

  try {
    const result = await deliverOrder(
      id,
      req.user!.id,
      req.user!.role,
      req.user!.sellerStatus,
    );
    if (result.kind === "updated") {
      await createNotification(
        result.order.sellerId,
        `Order "${result.order.listingSnapshot.title}" was delivered`,
        `/dashboard/seller/sales`,
      );
      // order delivered হলে seller-কে email পাঠানো হয়।
      try {
        const seller = await usersCollection.findOne(
          { _id: result.order.sellerId },
          { projection: { email: 1 } },
        );
        if (seller?.email) {
          await sendEmail(
            seller.email,
            "Your HaatNexus order was delivered",
            `<p>Order ${result.order._id.toString()} was marked as delivered.</p>`,
          );
        }
      } catch {
        console.error("Order delivered email could not be prepared");
      }
    }
    return sendOrderActionResult(res, result);
  } catch (error) {
    console.error("Deliver order failed:", error);
    return sendResponse(res, 500, false, "Failed to deliver order");
  }
}

// buyer অথবা admin-এর pending unpaid order cancel করা হয়।
export async function handleCancelOrder(req: Request, res: Response) {
  const id = getOrderId(req);
  if (!id) {
    return sendResponse(res, 400, false, "Invalid order id");
  }

  try {
    const result = await cancelOrder(
      id,
      req.user!.id,
      req.user!.role === "admin",
    );
    return sendOrderActionResult(res, result);
  } catch (error) {
    console.error("Cancel order failed:", error);
    return sendResponse(res, 500, false, "Failed to cancel order");
  }
}
