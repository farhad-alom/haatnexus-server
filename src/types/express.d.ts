import type { Request } from "express";

declare global {
  namespace Express {
    // রিকোয়েস্টে লগইন করা ইউজারের টাইপ
    interface Request {
      user?: {
        id: string;
        email: string;
        role: string;
        sellerStatus?: string;
      };
    }
  }
}

export { };
