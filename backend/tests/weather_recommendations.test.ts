import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { verifyAuthToken } from "../src/lib/jwt";
import { prisma } from "../src/lib/prisma";
import { createEvalTokenUser } from "../src/services/auth.service";
import {
  getContextualRecommendations,
  resetWeatherCacheForTests,
} from "../src/services/recommendations.service";

const createdUserIds: string[] = [];

async function makeTempUser(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}) {
  const { token } = await createEvalTokenUser(profile);
  const { sub } = verifyAuthToken(token);
  createdUserIds.push(sub);
  return prisma.user.findUniqueOrThrow({ where: { id: sub } });
}

function mockWeatherFetch(temperatureC: number, weatherCode: number): typeof fetch {
  return (async () =>
    new Response(
      JSON.stringify({
        current: { temperature_2m: temperatureC, weather_code: weatherCode },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;
}

describe("Weather-Aware Smart Picks Recommendations", () => {
  after(async () => {
    resetWeatherCacheForTests();
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it("classifies rainy, hot, cold, and pleasant weather deterministically with contextual insight", async () => {
    const rainy = await getContextualRecommendations({
      city: "Bengaluru",
      hour: 18,
      limit: 4,
      fetchImpl: mockWeatherFetch(22, 61),
    });
    assert.equal(rainy.weatherStatus, "live");
    assert.equal(rainy.weather?.condition, "rainy");
    assert.equal(rainy.weather?.temperatureC, 22);
    assert.equal(rainy.weatherLocationSource, "city_fallback");
    assert.match(rainy.weatherInsight ?? "", /Rainy evening/i);
    assert.ok(rainy.items.length > 0);

    const hot = await getContextualRecommendations({
      city: "Hyderabad",
      hour: 14,
      limit: 4,
      fetchImpl: mockWeatherFetch(35.4, 0),
    });
    assert.equal(hot.weatherStatus, "live");
    assert.equal(hot.weather?.condition, "hot");
    assert.equal(hot.weather?.temperatureC, 35);
    assert.match(hot.weatherInsight ?? "", /Warm afternoon/i);

    const cold = await getContextualRecommendations({
      city: "Delhi",
      hour: 21,
      limit: 4,
      fetchImpl: mockWeatherFetch(14, 3),
    });
    assert.equal(cold.weatherStatus, "live");
    assert.equal(cold.weather?.condition, "cold");
    assert.match(cold.weatherInsight ?? "", /Cool night/i);

    const pleasant = await getContextualRecommendations({
      city: "Pune",
      hour: 9,
      limit: 4,
      fetchImpl: mockWeatherFetch(24, 1),
    });
    assert.equal(pleasant.weatherStatus, "live");
    assert.equal(pleasant.weather?.condition, "pleasant");
    assert.match(pleasant.weatherInsight ?? "", /Pleasant morning/i);
  });

  it("falls back gracefully on weather API failure and unknown city without fabricating weather claims", async () => {
    const failed = await getContextualRecommendations({
      city: "Bengaluru",
      hour: 18,
      limit: 4,
      fetchImpl: (async () => {
        throw new Error("Simulated Open-Meteo outage");
      }) as typeof fetch,
    });
    assert.equal(failed.weather, null);
    assert.equal(failed.weatherStatus, "unavailable");
    assert.equal(failed.weatherInsight, null);
    assert.equal(failed.weatherLocationSource, null);
    assert.ok(failed.items.length > 0, "Should still return time-of-day picks");

    const unknown = await getContextualRecommendations({
      city: "Atlantis",
      hour: 18,
      limit: 4,
      fetchImpl: mockWeatherFetch(25, 0),
    });
    assert.equal(unknown.knownCity, false);
    assert.equal(unknown.weather, null);
    assert.equal(unknown.weatherStatus, "unavailable");
    assert.equal(unknown.weatherInsight, null);
  });

  it("uses authenticated user's saved default address coordinates when available", async () => {
    const user = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: "Mumbai",
      budget: 500,
    });
    await prisma.address.create({
      data: {
        userId: user.id,
        label: "Home",
        line1: "Bandra West",
        city: "Mumbai",
        lat: 19.0596,
        lng: 72.8295,
        isDefault: true,
      },
    });

    let requestedUrl = "";
    const res = await getContextualRecommendations(
      {
        city: "Mumbai",
        hour: 18,
        limit: 4,
        fetchImpl: (async (url) => {
          requestedUrl = String(url);
          return new Response(
            JSON.stringify({ current: { temperature_2m: 28, weather_code: 80 } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }) as typeof fetch,
      },
      user,
    );
    assert.ok(requestedUrl.includes("latitude=19.0596"));
    assert.ok(requestedUrl.includes("longitude=72.8295"));
    assert.equal(res.weatherLocationSource, "address_coordinates");
    assert.equal(res.weather?.condition, "rainy");
  });

  it("strictly enforces diet, allergen, and budget guardrails even under weather boosts", async () => {
    const user = await makeTempUser({
      diet: "jain",
      allergens: ["peanut", "dairy"],
      city: "Bengaluru",
      budget: 200,
    });
    const res = await getContextualRecommendations(
      {
        city: "Bengaluru",
        hour: 18,
        limit: 12,
        fetchImpl: mockWeatherFetch(15, 95),
      },
      user,
    );
    assert.equal(res.weather?.condition, "rainy");
    for (const item of res.items) {
      assert.equal(item.vegType, "veg", `Non-veg dish leaked: ${item.dishName}`);
      assert.equal(item.jainFriendly, true, `Non-jain dish leaked: ${item.dishName}`);
      assert.ok(item.price <= 200, `Budget exceeded: ₹${item.price}`);
      assert.ok(
        !item.allergens.some((a) => ["peanut", "dairy"].includes(a.toLowerCase())),
        `Blocked allergen leaked in ${item.dishName}: ${item.allergens.join(",")}`,
      );
    }
  });
});
