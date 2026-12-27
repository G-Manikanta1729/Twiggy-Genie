import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { unauthorized } from "../lib/errors";
import { verifyAuthToken } from "../lib/jwt";
import type { DietType } from "@prisma/client";

export const SESSION_COOKIE_NAME = "twiggy_session";

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
  });
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  city: string;
  diet: DietType;
  allergens: string[];
  budget: number;
  isEvalUser: boolean;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      token?: string;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header) {
    const parts = header.split(" ");
    if (parts.length === 2 && parts[0]?.toLowerCase() === "bearer" && parts[1]) {
      return parts[1].trim();
    }
  }
  const cookieToken = (req.cookies as Record<string, unknown> | undefined)?.[
    SESSION_COOKIE_NAME
  ];
  if (typeof cookieToken === "string" && cookieToken.trim().length > 0) {
    return cookieToken.trim();
  }
  return null;
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    throw unauthorized("Missing bearer token");
  }

  const payload = verifyAuthToken(token);

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      name: true,
      email: true,
      city: true,
      diet: true,
      allergens: true,
      budget: true,
      isEvalUser: true,
      tokenVersion: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!user) {
    throw unauthorized("User account no longer exists");
  }

  // Reject tokens revoked by logout or credential reset
  if (user.tokenVersion !== payload.tv) {
    throw unauthorized("Session has been revoked. Please sign in again.");
  }

  req.user = user;
  req.token = token;
  next();
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }

  try {
    const payload = verifyAuthToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        name: true,
        email: true,
        city: true,
        diet: true,
        allergens: true,
        budget: true,
        isEvalUser: true,
        tokenVersion: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (user && user.tokenVersion === payload.tv) {
      req.user = user;
      req.token = token;
    }
  } catch {
    // Public routes ignore invalid/expired optional tokens cleanly
  }
  next();
}
