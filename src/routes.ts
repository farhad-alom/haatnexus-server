import { Router, type Request, type Response } from "express";
import categoriesRouter from "./modules/categories/categories.route.js";
import assistantRouter from "./modules/assistant/assistant.route.js";
import adminRouter from "./modules/admin/admin.route.js";
import listingsRouter from "./modules/listings/listings.route.js";
import notificationsRouter from "./modules/notifications/notifications.route.js";
import ordersRouter from "./modules/orders/orders.route.js";
import paymentsRouter from "./modules/payments/payments.route.js";
import reviewsRouter from "./modules/reviews/reviews.route.js";
import sellerApplicationsRouter from "./modules/sellerApplications/sellerApplications.route.js";
import statsRouter from "./modules/stats/stats.route.js";
import uploadRouter from "./modules/upload/upload.route.js";
import usersRouter from "./modules/users/users.route.js";
import wishlistRouter from "./modules/wishlist/wishlist.route.js";
import { sendResponse } from "./utils/sendResponse.js";

// সব মডিউলের রাউট এখানে মাউন্ট হবে
const router = Router();

// হেলথ চেক রাউট
router.get("/health", (req: Request, res: Response) => {
  return sendResponse(res, 200, true, "HaatNexus server is running");
});

// আপলোড, ইউজার, ক্যাটাগরি, listing, order, payment ও সেলার আবেদন রাউট
router.use("/upload", uploadRouter);
router.use("/assistant", assistantRouter);
router.use("/admin", adminRouter);
router.use("/users", usersRouter);
router.use("/categories", categoriesRouter);
router.use("/listings", listingsRouter);
router.use("/orders", ordersRouter);
router.use("/payments", paymentsRouter);
router.use("/reviews", reviewsRouter);
router.use("/seller-applications", sellerApplicationsRouter);
router.use("/wishlist", wishlistRouter);
router.use("/notifications", notificationsRouter);
router.use("/stats", statsRouter);

export default router;
