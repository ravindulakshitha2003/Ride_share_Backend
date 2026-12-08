import "dotenv/config";
import mongoose from "mongoose";

/*
  Lorry support for the vehicles collection. Nothing is deleted or changed in vehicle records.

  What it does:
    1. Removes indexes left over from earlier drafts of the lorry work
       ("crNumber_unique_when_present" and any index on verificationStatus).
    2. Makes sure registration numbers (plateNumber) and CR numbers are unique.
    3. Creates the index used by the admin review queue (pending lorries).

    node migrations/001-lorry-support.js --dry-run     shows what it would do
    node migrations/001-lorry-support.js               does it

  Safe to run more than once. Run it once for each environment (development, staging, production).
*/
const DRY_RUN = process.argv.includes("--dry-run");

const sameKey = (index, key) => JSON.stringify(index.key) === JSON.stringify(key);

async function main() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from .env");

  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  console.log(DRY_RUN ? "DRY RUN: nothing will be changed" : "Applying lorry migration");

  const found = await db.listCollections({ name: "vehicles" }).toArray();
  const vehicles = db.collection("vehicles");
  let indexes = found.length ? await vehicles.indexes() : [];

  // 1. Leftovers from earlier drafts
  const leftovers = indexes.filter(
    (i) => i.name === "crNumber_unique_when_present" || Object.keys(i.key).includes("verificationStatus")
  );
  for (const index of leftovers) {
    console.log(`- dropping the old index "${index.name}"`);
    if (!DRY_RUN) await vehicles.dropIndex(index.name);
  }
  indexes = indexes.filter((i) => !leftovers.includes(i));

  // 2. Unique registration number and CR number
  for (const field of ["plateNumber", "crNumber"]) {
    const key = { [field]: 1 };
    const existing = indexes.find((i) => sameKey(i, key));
    if (existing?.unique && !existing.partialFilterExpression) {
      console.log(`- unique index on ${field} already exists`);
    } else {
      console.log(`- creating the unique index on ${field}`);
      if (!DRY_RUN) await vehicles.createIndex(key, { unique: true });
    }
  }

  // 3. Admin review queue
  const queue = { vehicleType: 1, status: 1, createdAt: -1 };
  if (indexes.some((i) => sameKey(i, queue))) {
    console.log("- review queue index already exists");
  } else {
    console.log("- creating the review queue index");
    if (!DRY_RUN) await vehicles.createIndex(queue);
  }

  await mongoose.disconnect();
  console.log("Done");
}

main().catch(async (error) => {
  console.error("Migration failed:", error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});