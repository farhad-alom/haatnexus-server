import { Router, type Request, type Response } from "express";
import uploadRouter from "./modules/upload/upload.route.js";
import { sendResponse } from "./utils/sendResponse.js";

// সব মডিউলের রাউট এখানে মাউন্ট হবে
const router = Router();

// হেলথ চেক রাউট
router.get("/health", (req: Request, res: Response) => {
  return sendResponse(res, 200, true, "HaatNexus server is running");
});

// আপলোড মডিউল রাউট
router.use("/upload", uploadRouter);

export default router;
