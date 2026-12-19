import { Router, type NextFunction, type Request, type Response } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import { onlyAdmin } from "../../middlewares/roles.js";
import {
  handleCreateCategory,
  handleDeleteCategory,
  handleGetCategories,
  handleUpdateCategory,
} from "./categories.controller.js";

// categories মডিউলের রাউটার
const router = Router();

// ?all=true হলে শুধু অ্যাডমিন অ্যাক্সেস পাবে, নাহলে পাবলিক অ্যাক্টিভ তালিকা দেখাবে
function verifyAdminIfAllRequested(req: Request, res: Response, next: NextFunction) {
  if (req.query.all === "true") {
    return verifyToken(req, res, () => onlyAdmin(req, res, next));
  }
  return next();
}

// পাবলিক + অ্যাডমিন (?all=true) ক্যাটাগরি লিস্ট রাউট
router.get("/", verifyAdminIfAllRequested, handleGetCategories);

// শুধু অ্যাডমিন ক্যাটাগরি CRUD রাউট
router.post("/", verifyToken, onlyAdmin, handleCreateCategory);
router.patch("/:id", verifyToken, onlyAdmin, handleUpdateCategory);
router.delete("/:id", verifyToken, onlyAdmin, handleDeleteCategory);

export default router;
