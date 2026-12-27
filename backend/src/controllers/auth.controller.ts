import type { Request, Response } from "express";
import { unauthorized, badRequest } from "../lib/errors";
import { clearSessionCookie, setSessionCookie } from "../middleware/auth";
import {
  createAddressSchema,
  evalTokenSchema,
  loginSchema,
  registerSchema,
  updateAddressSchema,
  updateProfileSchema,
} from "../schemas/auth.schema";
import {
  createEvalTokenUser,
  createUserAddress,
  deleteUserAddress,
  getUserProfile,
  listUserAddresses,
  loginUser,
  logoutUser,
  registerUser,
  updateUserAddress,
  updateUserProfile,
} from "../services/auth.service";

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw unauthorized("Authentication required");
  }
  return req.user.id;
}

function getParamId(req: Request, name = "id"): string {
  const value = req.params[name];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw badRequest(`Invalid ${name} parameter`);
  }
  return value.trim();
}

export async function handleRegister(req: Request, res: Response): Promise<void> {
  const input = registerSchema.parse(req.body);
  const result = await registerUser(input);
  setSessionCookie(res, result.token);
  res.status(201).json(result);
}

export async function handleLogin(req: Request, res: Response): Promise<void> {
  const input = loginSchema.parse(req.body);
  const result = await loginUser(input);
  setSessionCookie(res, result.token);
  res.status(200).json(result);
}

export async function handleLogout(req: Request, res: Response): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  await logoutUser(userId);
  clearSessionCookie(res);
  res.status(200).json({ message: "Signed out successfully" });
}

export async function handleGetMe(req: Request, res: Response): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  const profile = await getUserProfile(userId);
  res.status(200).json(profile);
}

export async function handleGetProfile(req: Request, res: Response): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  const profile = await getUserProfile(userId);
  res.status(200).json(profile);
}

export async function handleUpdateProfile(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  const input = updateProfileSchema.parse(req.body);
  const user = await updateUserProfile(userId, input);
  res.status(200).json({ user });
}

export async function handleListAddresses(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  const addresses = await listUserAddresses(userId);
  res.status(200).json({ addresses });
}

export async function handleCreateAddress(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  const input = createAddressSchema.parse(req.body);
  const address = await createUserAddress(userId, input);
  res.status(201).json({ address });
}

export async function handleUpdateAddress(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  const addressId = getParamId(req, "id");
  const input = updateAddressSchema.parse(req.body);
  const address = await updateUserAddress(userId, addressId, input);
  res.status(200).json({ address });
}

export async function handleDeleteAddress(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = getAuthenticatedUserId(req);
  const addressId = getParamId(req, "id");
  await deleteUserAddress(userId, addressId);
  res.status(200).json({ message: "Address deleted" });
}

export async function handleEvalToken(
  req: Request,
  res: Response,
): Promise<void> {
  const input = evalTokenSchema.parse(req.body);
  const result = await createEvalTokenUser(input);
  // Exact challenge contract: { "token": "..." }
  res.status(201).json({ token: result.token });
}
