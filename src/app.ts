import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import { errorHandler } from "./middlewares/errorHandler.js";
import { notFound } from "./middlewares/notFound.js";
import routes from "./routes.js";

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

// API routes mount
app.use("/api", routes);

// 404 handler
app.use(notFound);

// Global error handler
app.use(errorHandler);

export default app;
