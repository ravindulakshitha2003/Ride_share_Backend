// Optional filter for the vehicle list:
//   (nothing) or ?type=all   everything, cars and lorries together
//   ?type=lorry              lorries only
//   ?type=passenger          cars, vans, SUVs and others (what the passenger ride screen can use)
const TYPES = ["lorry", "passenger", "all"];

export function isValidVehicleTypeParam(type) {
  return type === undefined || (typeof type === "string" && TYPES.includes(type.toLowerCase()));
}

export function vehicleTypeFilter(type) {
  switch (String(type ?? "all").toLowerCase()) {
    case "lorry":
      return { vehicleType: "lorry" };
    case "passenger":
      return { vehicleType: { $ne: "lorry" } };
    default:
      return {};
  }
}