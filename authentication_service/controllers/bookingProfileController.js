import User from '../models/User.js';
import Review from '../models/Review.js';

// Project only booking-relevant profile information and aggregate active received ratings in one batch.
export async function getBookingPassengerProfiles(req, res, next) {
  try {
    const { userIds } = req.body ?? {};
    if (!Array.isArray(userIds) || userIds.length === 0 || userIds.length > 50 ||
        userIds.some(id => typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id))) {
      return res.status(400).json({ success: false, message: 'Provide 1 to 50 valid user IDs' });
    }
    const ids = [...new Set(userIds.map(id => id.toLowerCase()))];
    const users = await User.find({ _id: { $in: ids } }).select('name profilePhotoUrl emailVerified').lean();
    let ratings = null;
    try {
      const rows = await Review.aggregate([
        { $match: { revieweeId: { $in: ids }, status: 'ACTIVE' } },
        { $group: { _id: '$revieweeId', average: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]);
      ratings = new Map(rows.map(row => [row._id, { average: Number(row.average.toFixed(1)), count: row.count }]));
    } catch (error) {
      console.error('Booking review summary unavailable:', error.message);
    }
    const data = users.map(user => ({
      id: String(user._id),
      name: user.name,
      profilePhotoUrl: user.profilePhotoUrl ?? null,
      emailVerified: typeof user.emailVerified === 'boolean' ? user.emailVerified : null,
      rating: ratings ? ratings.get(String(user._id)) ?? { average: null, count: 0 } : null,
    }));
    const found = new Set(data.map(profile => profile.id));
    return res.json({ success: true, data, missingUserIds: ids.filter(id => !found.has(id)) });
  } catch (error) {
    next(error);
  }
}
