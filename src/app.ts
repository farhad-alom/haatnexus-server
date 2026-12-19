import cors from "cors";
import express, { type Express, type Request, type Response } from "express";

// Express app toiri
const app: Express = express();

// Client URL env theke neya hocche
const clientUrl = process.env.CLIENT_URL || "http://localhost:3000";

// CORS sudhu client URL theke allow
app.use(
  cors({
    origin: clientUrl,
    credentials: true,
  })
);

// JSON body parse (max 10mb)
app.use(express.json({ limit: "10mb" }));

// Root route
app.get("/", (req: Request, res: Response) => {
  res.send("Hello HaatNexus Server !");
});

// Health check route
app.get("/api/health", (req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "HaatNexus server is running",
  });
});

export default app;
