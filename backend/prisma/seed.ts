import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient, type VegType } from "@prisma/client";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

const prisma = new PrismaClient();

async function main() {
  const dataDir = path.resolve(__dirname, "../data");
  const restaurantsPath = path.join(dataDir, "restaurants.json");
  const dishesPath = path.join(dataDir, "dishes.json");

  if (!fs.existsSync(restaurantsPath) || !fs.existsSync(dishesPath)) {
    throw new Error(
      `Dataset files not found in ${dataDir}. Expected restaurants.json and dishes.json.`,
    );
  }

  const restaurants = JSON.parse(
    fs.readFileSync(restaurantsPath, "utf-8"),
  ) as RawRestaurant[];
  const dishes = JSON.parse(
    fs.readFileSync(dishesPath, "utf-8"),
  ) as RawDish[];

  console.log(
    `Loaded ${restaurants.length} restaurants and ${dishes.length} dishes from ${dataDir}`,
  );

  // Idempotent insert preserving all original IDs and fields
  await prisma.restaurant.createMany({
    data: restaurants.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    })),
    skipDuplicates: true,
  });

  // Batch dish inserts for fast, reliable seeding over remote Neon
  const BATCH_SIZE = 500;
  for (let i = 0; i < dishes.length; i += BATCH_SIZE) {
    const batch = dishes.slice(i, i + BATCH_SIZE);
    await prisma.dish.createMany({
      data: batch.map((d) => ({
        id: d.id,
        restaurantId: d.restaurant_id,
        name: d.name,
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level,
        allergens: Array.isArray(d.allergens)
          ? d.allergens.map((a) => a.trim().toLowerCase())
          : [],
        price: d.price,
        prepMinutes: d.prep_minutes,
        rating: d.rating,
      })),
      skipDuplicates: true,
    });
  }

  const restaurantCount = await prisma.restaurant.count();
  const dishCount = await prisma.dish.count();

  console.log(
    `Database verified: ${restaurantCount} restaurants, ${dishCount} dishes.`,
  );

  if (restaurantCount !== 120 || dishCount !== 3000) {
    throw new Error(
      `Unexpected record counts after seed: restaurants=${restaurantCount}, dishes=${dishCount}`,
    );
  }
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
