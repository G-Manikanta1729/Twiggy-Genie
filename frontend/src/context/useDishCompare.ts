import { useContext } from "react";
import { DishCompareContext } from "./dishCompareStore";

export function useDishCompare() {
  const ctx = useContext(DishCompareContext);
  if (!ctx) {
    throw new Error("useDishCompare must be used inside DishCompareProvider");
  }
  return ctx;
}
