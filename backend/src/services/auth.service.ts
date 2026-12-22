import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import type { Address, DietType } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { conflict, notFound, unauthorized } from "../lib/errors";
import { signAuthToken } from "../lib/jwt";
import type {
  CreateAddressInput,
  EvalTokenInput,
  LoginInput,
  RegisterInput,
  UpdateAddressInput,
  UpdateProfileInput,
} from "../schemas/auth.schema";

const BCRYPT_ROUNDS = 12;
// Pre-computed dummy hash used to keep login timing consistent when email is not found
const DUMMY_PASSWORD_HASH =
  "$2b$12$C6UzMDM.H6dfI/f/IKxGhu6cY1Q7I6k2A9v2lZ2nF6gM5X5oD8p5i";

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  city: string;
  diet: DietType;
  allergens: string[];
  budget: number;
  isEvalUser: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const safeUserSelect = {
  id: true,
  name: true,
  email: true,
  city: true,
  diet: true,
  allergens: true,
  budget: true,
  isEvalUser: true,
  createdAt: true,
  updatedAt: true,
} as const;

export interface SafeAddress {
  id: string;
  label: string;
  line1: string;
  area: string | null;
  city: string;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function toSafeAddress(addr: Address): SafeAddress {
  return {
    id: addr.id,
    label: addr.label,
    line1: addr.line1,
    area: addr.area,
    city: addr.city,
    pincode: addr.pincode,
    lat: addr.lat,
    lng: addr.lng,
    isDefault: addr.isDefault,
    createdAt: addr.createdAt,
    updatedAt: addr.updatedAt,
  };
}

export async function registerUser(input: RegisterInput): Promise<{
  user: SafeUser;
  token: string;
}> {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });

  if (existing) {
    throw conflict("An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      city: input.city,
      diet: input.diet,
      allergens: input.allergens,
      budget: input.budget,
    },
    select: {
      ...safeUserSelect,
      tokenVersion: true,
    },
  });

  const token = signAuthToken({
    sub: user.id,
    email: user.email,
    tv: user.tokenVersion,
  });

  const { tokenVersion: _tv, ...safeUser } = user;
  return { user: safeUser, token };
}

export async function loginUser(input: LoginInput): Promise<{
  user: SafeUser;
  token: string;
}> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    select: {
      ...safeUserSelect,
      passwordHash: true,
      tokenVersion: true,
    },
  });

  const hashToCompare = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const isValid = await bcrypt.compare(input.password, hashToCompare);

  if (!user || !isValid) {
    throw unauthorized("Invalid email or password");
  }

  const token = signAuthToken({
    sub: user.id,
    email: user.email,
    tv: user.tokenVersion,
  });

  const { passwordHash: _ph, tokenVersion: _tv, ...safeUser } = user;
  return { user: safeUser, token };
}

export async function logoutUser(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
    select: { id: true },
  });
}

export async function getUserProfile(userId: string): Promise<{
  user: SafeUser;
  addresses: SafeAddress[];
}> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...safeUserSelect,
      addresses: {
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      },
    },
  });

  if (!user) {
    throw notFound("User profile not found");
  }

  const { addresses, ...safeUser } = user;
  return {
    user: safeUser,
    addresses: addresses.map(toSafeAddress),
  };
}

export async function updateUserProfile(
  userId: string,
  input: UpdateProfileInput,
): Promise<SafeUser> {
  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.diet !== undefined ? { diet: input.diet } : {}),
      ...(input.allergens !== undefined ? { allergens: input.allergens } : {}),
      ...(input.budget !== undefined ? { budget: input.budget } : {}),
    },
    select: safeUserSelect,
  });

  return user;
}

export async function listUserAddresses(userId: string): Promise<SafeAddress[]> {
  const addresses = await prisma.address.findMany({
    where: { userId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });
  return addresses.map(toSafeAddress);
}

export async function createUserAddress(
  userId: string,
  input: CreateAddressInput,
): Promise<SafeAddress> {
  return prisma.$transaction(async (tx) => {
    const existingCount = await tx.address.count({ where: { userId } });
    const shouldBeDefault = input.isDefault || existingCount === 0;

    if (shouldBeDefault) {
      await tx.address.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
    }

    const created = await tx.address.create({
      data: {
        userId,
        label: input.label,
        line1: input.line1,
        area: input.area ?? null,
        city: input.city,
        pincode: input.pincode ?? null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        isDefault: shouldBeDefault,
      },
    });

    return toSafeAddress(created);
  });
}

export async function updateUserAddress(
  userId: string,
  addressId: string,
  input: UpdateAddressInput,
): Promise<SafeAddress> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.address.findFirst({
      where: { id: addressId, userId },
    });

    if (!existing) {
      throw notFound("Address not found");
    }

    if (input.isDefault === true) {
      await tx.address.updateMany({
        where: { userId, isDefault: true, NOT: { id: addressId } },
        data: { isDefault: false },
      });
    }

    const updated = await tx.address.update({
      where: { id: addressId },
      data: {
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.line1 !== undefined ? { line1: input.line1 } : {}),
        ...(input.area !== undefined ? { area: input.area } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.pincode !== undefined ? { pincode: input.pincode } : {}),
        ...(input.lat !== undefined ? { lat: input.lat } : {}),
        ...(input.lng !== undefined ? { lng: input.lng } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      },
    });

    return toSafeAddress(updated);
  });
}

export async function deleteUserAddress(
  userId: string,
  addressId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.address.findFirst({
      where: { id: addressId, userId },
    });

    if (!existing) {
      throw notFound("Address not found");
    }

    await tx.address.delete({ where: { id: addressId } });

    if (existing.isDefault) {
      const nextDefault = await tx.address.findFirst({
        where: { userId },
        orderBy: { updatedAt: "desc" },
      });
      if (nextDefault) {
        await tx.address.update({
          where: { id: nextDefault.id },
          data: { isDefault: true },
        });
      }
    }
  });
}

export async function createEvalTokenUser(input: EvalTokenInput): Promise<{
  token: string;
}> {
  const uniqueSuffix = crypto.randomUUID();
  const email = `eval-${uniqueSuffix}@twiggy-genie.local`;
  const randomPassword = crypto.randomBytes(24).toString("hex");
  const passwordHash = await bcrypt.hash(randomPassword, BCRYPT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      name: `Eval User (${input.city})`,
      email,
      passwordHash,
      city: input.city,
      diet: input.diet,
      allergens: input.allergens,
      budget: input.budget,
      isEvalUser: true,
    },
    select: {
      id: true,
      email: true,
      tokenVersion: true,
    },
  });

  const token = signAuthToken({
    sub: user.id,
    email: user.email,
    tv: user.tokenVersion,
    isEval: true,
  });

  return { token };
}
