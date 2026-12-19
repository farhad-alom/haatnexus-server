import "dotenv/config";
import app from "./app.js";
import { connectToMongoDB } from "./config/db.js";

// Server port env theke neya hocche
const port = Number(process.env.PORT) || 5000;

// Server start korar function
async function startServer() {
  try {
    // Age database connect
    await connectToMongoDB();

    // Tarpor server listen
    app.listen(port, () => {
      console.log(`HaatNexus server is running on port ${port}`);
    });
  } catch (error) {
    console.error("Server start failed:", error);
    process.exit(1);
  }
}

startServer();
