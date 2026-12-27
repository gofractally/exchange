import { openMarket } from "./mock-market";

export const hooks = openMarket(typeof location === "undefined" ? "" : location.search);
