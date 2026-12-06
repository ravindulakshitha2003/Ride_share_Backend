import "dotenv/config";
import mongoose from "mongoose";

/*
  Lorry support for the vehicles collection.

  What it does:
    1. Removes the old unique index on crNumber (it would treat every lorry without a CR number
       as a duplicate of the others).
    2. Creates a unique index on crNumber that only applies when a crNumber exists.

  Safe to run more than once. Nothing is deleted or changed in the vehicle records.

    node migrations/001-lorry-support.js --dry-run     shows what it would do
    node migrations/001-lorry-support.js               does it

  Run it once for each environment (development, staging, production).
*/
const DRY_RUN = process.argv.includes("--dry-run");
const OLD_INDEX = "crNumber_1";
const NEW_INDEX = "crNumber_unique_when_present";

async function main() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from .env");

  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  console.log(DRY_RUN ? "DRY RUN: nothing will be changed" : "Applying lorry migration");

  const found = await db.listCollections({ name: "vehicles" }).toArray();
  const vehicles = db.collection("vehicles");
  const indexes = found.length ? await vehicles.indexes() : [];

  const old = indexes.find((i) => i.name === OLD_INDEX && !i.partialFilterExpression);
  if (old) {
    console.log(`- dropping the old index "${OLD_INDEX}"`);
    if (!DRY_RUN) await vehicles.dropIndex(OLD_INDEX);
  } else {
    console.log(`- old index "${OLD_INDEX}" is not there (already done)`);
  }

  if (!indexes.some((i) => i.name === NEW_INDEX)) {
    console.log(`- creating the index "${NEW_INDEX}"`);
    if (!DRY_RUN) {
      await vehicles.createIndex(
        { crNumber: 1 },
        { unique: true, name: NEW_INDEX, partialFilterExpression: { crNumber: { $type: "string" } } }
      );
    }
  } else {
    console.log(`- index "${NEW_INDEX}" already exists (already done)`);
  }

  await mongoose.disconnect();
  console.log("Done");
}

main().catch(async (error) => {
  console.error("Migration failed:", error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});