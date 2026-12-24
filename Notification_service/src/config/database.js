
import mongoose from "mongoose";
import Notification from '../models/Notification.js';

export async function connectDatabase() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    await Notification.init();

    console.log("Connected to MongoDB");
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    throw error;
  }
}
