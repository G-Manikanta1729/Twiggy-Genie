const EARTH_RADIUS_KM = 6371;
const AVERAGE_DELIVERY_SPEED_KMH = 22;
const FALLBACK_TRAVEL_MINUTES = 18;
const MIN_TRAVEL_MINUTES = 8;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export interface EtaEstimate {
  etaMinutes: number;
  prepMinutes: number;
  travelMinutes: number;
  distanceKm: number | null;
  etaSource: "haversine_gps" | "city_fallback_no_gps";
}

export function calculateDeliveryEta(input: {
  prepMinutes: number;
  restaurantLat: number;
  restaurantLng: number;
  userLat?: number | null;
  userLng?: number | null;
}): EtaEstimate {
  const { prepMinutes, restaurantLat, restaurantLng, userLat, userLng } = input;

  if (
    typeof userLat === "number" &&
    typeof userLng === "number" &&
    Number.isFinite(userLat) &&
    Number.isFinite(userLng)
  ) {
    const distanceKm = haversineDistanceKm(
      restaurantLat,
      restaurantLng,
      userLat,
      userLng,
    );
    const travelMinutes = Math.max(
      MIN_TRAVEL_MINUTES,
      Math.round((distanceKm / AVERAGE_DELIVERY_SPEED_KMH) * 60),
    );
    return {
      etaMinutes: prepMinutes + travelMinutes,
      prepMinutes,
      travelMinutes,
      distanceKm: Number(distanceKm.toFixed(2)),
      etaSource: "haversine_gps",
    };
  }

  // Explicit fallback when delivery GPS coordinates are unavailable
  return {
    etaMinutes: prepMinutes + FALLBACK_TRAVEL_MINUTES,
    prepMinutes,
    travelMinutes: FALLBACK_TRAVEL_MINUTES,
    distanceKm: null,
    etaSource: "city_fallback_no_gps",
  };
}
