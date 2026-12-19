import { Router, type Request, type Response } from "express";
import categoriesRouter from "./modules/categories/categories.route.js";
import uploadRouter from "./modules/upload/upload.route.js";
import usersRouter from "./modules/users/users.route.js";
import { sendResponse } from "./utils/sendResponse.js";

// সব মডিউলের রাউট এখানে মাউন্ট হবে
const router = Router();

// হেলথ চেক রাউট
router.get("/health", (req: Request, res: Response) => {
  return sendResponse(res, 200, true, "HaatNexus server is running");
});

// আপলোড, ইউজার ও ক্যাটাগরি মডিউল রাউট
router.use("/upload", uploadRouter);
router.use("/users", usersRouter);
router.use("/categories", categoriesRouter);

export default router;
