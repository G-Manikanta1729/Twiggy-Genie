import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";
import { unauthorized } from "./errors";

export interface AuthTokenPayload {
  sub: string;
  email: string;
  tv: number;
  isEval?: boolean;
}

export function signAuthToken(payload: AuthTokenPayload): string {
  const options: SignOptions = {
    algorithm: "HS256",
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
    issuer: "twiggy-genie",
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "twiggy-genie",
    });

    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof decoded.sub !== "string" ||
      typeof decoded.email !== "string" ||
      typeof decoded.tv !== "number"
    ) {
      throw unauthorized("Invalid authentication token");
    }

    return {
      sub: decoded.sub,
      email: decoded.email,
      tv: decoded.tv,
      isEval: decoded.isEval === true,
    };
  } catch {
    throw unauthorized("Invalid or expired authentication token");
  }
}
