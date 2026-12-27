import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { corsOrigins } from "./config/env";
import { authRouter, profileRouter } from "./routes/auth.routes";
import { cartRouter } from "./routes/cart.routes";
import { evalRouter } from "./routes/eval.routes";
import { favoritesRouter } from "./routes/favorites.routes";
import { groupOrderRouter } from "./routes/groupOrder.routes";
import { intelligenceRouter } from "./routes/intelligence.routes";
import { notificationsRouter } from "./routes/notifications.routes";
import { orderRouter } from "./routes/order.routes";
import { passportRouter } from "./routes/passport.routes";
import { preferencesRouter } from "./routes/preferences.routes";
import { recommendationsRouter } from "./routes/recommendations.routes";
import { restaurantRouter } from "./routes/restaurant.routes";
import { reviewsRouter } from "./routes/reviews.routes";
import { savingsRouter } from "./routes/savings.routes";
import { sproutRouter } from "./routes/sprout.routes";
import { mcpRouter } from "./mcp/router";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { prisma } from "./lib/prisma";

export const app = express();

app.disable("x-powered-by");

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser clients (curl, MCP Inspector, tests) with no Origin header
      if (!origin || corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Mcp-Session-Id",
      "X-Participant-Token",
    ],
  }),
);

app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      status: "ok",
      service: "twiggy-genie-api",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      status: "degraded",
      service: "twiggy-genie-api",
      database: "disconnected",
      timestamp: new Date().toISOString(),
    });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/profile", profileRouter);
app.use("/api/eval", evalRouter);
app.use("/api/restaurants", restaurantRouter);
app.use("/api/cart", cartRouter);
app.use("/api/orders", orderRouter);
app.use("/api/group-orders", groupOrderRouter);
app.use("/api/passport", passportRouter);
app.use("/api/favorites", favoritesRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/reviews", reviewsRouter);
app.use("/api/savings", savingsRouter);
app.use("/api/preferences", preferencesRouter);
app.use("/api/recommendations", recommendationsRouter);
app.use("/api/intelligence", intelligenceRouter);
app.use("/api/sprout", sproutRouter);
app.use("/mcp", mcpRouter);

app.use(notFoundHandler);
app.use(errorHandler);
