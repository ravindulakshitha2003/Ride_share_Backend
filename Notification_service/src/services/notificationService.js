
import Notification from "../models/Notification.js";

// 1. Create and save a notification
export async function createNotification(notificationData) {
  const {
    eventId,
    userId,
    type,
    title,
    body,
    data = {},
    
  } = notificationData;

  if (!eventId || !userId || !type || !title || !body) {
    throw new Error("Required notification fields are missing");
  }

  try {
  return await Notification.findOneAndUpdate(
    { eventId, userId },
    {
      $setOnInsert: {
        eventId,
        userId,
        type,
        title,
        body,
        data,
      },
    },
    {
      upsert: true,
      returnDocument: 'after',
      runValidators: true,
      setDefaultsOnInsert: true,
    }
  );

  } catch (error) {
    if (error.code !== 11000) throw error;
    const existing = await Notification.findOne({ eventId, userId });
    if (!existing) throw error;
    return existing;
  }
}

// 2. Get all notifications for a user
export async function getUserNotifications(
  userId,
  page = 1,
  limit = 20
) {
  const parsedPage = Number(page);
  const parsedLimit = Number(limit);
  page = Number.isSafeInteger(parsedPage) ? Math.max(1, parsedPage) : 1;
  limit = Number.isSafeInteger(parsedLimit) ? Math.min(100, Math.max(1, parsedLimit)) : 20;

  const skip = Math.min(Number.MAX_SAFE_INTEGER, (page - 1) * limit);

  const [notifications, total] = await Promise.all([
    Notification.find({ userId })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit),

    Notification.countDocuments({ userId }),
  ]);

  return {
    notifications,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
}

// 3. Get unread notifications
export async function getUnreadNotifications(userId) {
  return Notification.find({
    userId,
    readAt: null,
  }).sort({ createdAt: -1, _id: -1 });
}

// 4. Mark one notification as read
export async function markNotificationAsRead(
  notificationId,
  userId
) {
  const updated = await Notification.findOneAndUpdate(
    {
      _id: notificationId,
      userId,
      readAt: null,
    },
    {
      $set: { readAt: new Date() },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    }
  );
  return updated ?? Notification.findOne({ _id: notificationId, userId });
}

// 5. Mark all notifications as read
export async function markAllNotificationsAsRead(userId) {
  const result = await Notification.updateMany(
    {
      userId,
      readAt: null,
    },
    {
      $set: { readAt: new Date() },
    }
  );

  return {
    modifiedCount: result.modifiedCount,
  };
}
export async function getUnreadNotificationCount(userId) {
  return Notification.countDocuments({
    userId,
    readAt: null,
  });
}

