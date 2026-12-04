
import mongoose from 'mongoose';
import Review from '../models/Review.js';

// Helper: standard API error response.
function sendError(res, status, message, code) {
  return res.status(status).json({
    success: false,
    message,
    code,
  });
}

// Helper: format a MongoDB review for the frontend.
function formatReview(review) {
  return {
    reviewId: review._id.toString(),
    bookingId: review.bookingId,
    reviewerId: review.reviewerId,
    revieweeId: review.revieweeId,
    rating: review.rating,
    comment: review.comment,
    status: review.status,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,

    reviewer: {
      id: review.reviewerId,
      name: review.reviewerName,
      role: review.reviewerRole,
    },

    // Your current schema does not store the reviewee's name or role.
    reviewee: {
      id: review.revieweeId,
      name: null,
      role: null,
    },

    // Your current schema does not store journey information.
    ride: null,
  };
}

// ============================================================
// 1. CREATE REVIEW
// POST /api/reviews
// ============================================================

export async function createReview(req, res) {
  try {
    const {
      bookingId,
      revieweeId,
      rating,
      comment = '',
    } = req.body;

    if (!bookingId || !revieweeId || rating === undefined) {
      return sendError(
        res,
        400,
        'bookingId, revieweeId and rating are required',
        'VALIDATION_ERROR'
      );
    }

    if (
      !Number.isInteger(Number(rating)) ||
      Number(rating) < 1 ||
      Number(rating) > 5
    ) {
      return sendError(
        res,
        400,
        'Rating must be a number between 1 and 5',
        'INVALID_RATING'
      );
    }

    if (typeof comment !== 'string' || comment.length > 500) {
      return sendError(
        res,
        400,
        'Comment must be 500 characters or fewer',
        'INVALID_COMMENT'
      );
    }

    const reviewerId = req.user.id;

    if (reviewerId === revieweeId) {
      return sendError(
        res,
        400,
        'You cannot review yourself',
        'SELF_REVIEW'
      );
    }

    const review = await Review.create({
      bookingId,
      reviewerId,
      reviewerName: req.user.name,
      reviewerRole: req.user.role,
      revieweeId,
      rating: Number(rating),
      comment: comment.trim(),
      status: 'ACTIVE',
    });

    return res.status(201).json({
      success: true,
      data: {
        review: formatReview(review),
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return sendError(
        res,
        409,
        'You have already submitted a review for this booking',
        'DUPLICATE_REVIEW'
      );
    }

    console.error('Create review error:', error);

    return sendError(
      res,
      500,
      'Failed to submit review',
      'SERVER_ERROR'
    );
  }
}

// ============================================================
// 2. GET REVIEW CONTEXT
// GET /api/reviews/booking/:bookingId/context
// ============================================================

export async function getReviewContext(req, res) {
  try {
    const { bookingId } = req.params;
    const reviewerId = req.user.id;

    if (!bookingId) {
      return sendError(
        res,
        400,
        'Booking ID is required',
        'VALIDATION_ERROR'
      );
    }

    // Check whether this user has already reviewed this booking.
    const existingReview = await Review.findOne({
      bookingId,
      reviewerId,
    });

    /*
      IMPORTANT:
      A Review collection alone cannot tell us whether a booking
      exists, is completed, or which user should be reviewed.

      Do not claim that the booking is eligible based only on its ID.
      This endpoint needs trusted booking context to be completed.
    */

    return res.status(200).json({
      success: true,
      message:
        'not cheecked ',
      code: ' ',
      data: {
        bookingId,
        myReview: existingReview
          ? formatReview(existingReview)
          : null,
      },
    });
  } catch (error) {
    console.error('Get review context error:', error);

    return sendError(
      res,
      500,
      'Failed to retrieve review context',
      'SERVER_ERROR'
    );
  }
}

// ============================================================
// 3. UPDATE REVIEW
// PATCH /api/reviews/:reviewId
// ============================================================

export async function updateReview(req, res) {
  try {
    const { reviewId } = req.params;
    const { rating, comment = '' } = req.body;
    const reviewerId = req.user.id;

    if (!mongoose.Types.ObjectId.isValid(reviewId)) {
      return sendError(
        res,
        400,
        'Invalid review ID',
        'INVALID_REVIEW_ID'
      );
    }

    if (
      rating !== undefined &&
      (
        !Number.isInteger(Number(rating)) ||
        Number(rating) < 1 ||
        Number(rating) > 5
      )
    ) {
      return sendError(
        res,
        400,
        'Rating must be a number between 1 and 5',
        'INVALID_RATING'
      );
    }

    if (typeof comment !== 'string' || comment.length > 500) {
      return sendError(
        res,
        400,
        'Comment must be 500 characters or fewer',
        'INVALID_COMMENT'
      );
    }

    const review = await Review.findOne({
      _id: reviewId,
      reviewerId,
    });

    if (!review) {
      return sendError(
        res,
        404,
        'Review not found',
        'REVIEW_NOT_FOUND'
      );
    }

    if (review.status !== 'ACTIVE') {
      return sendError(
        res,
        403,
        'This review cannot be edited',
        'REVIEW_NOT_EDITABLE'
      );
    }

    if (rating !== undefined) {
      review.rating = Number(rating);
    }

    review.comment = comment.trim();

    await review.save();

    return res.status(200).json({
      success: true,
      data: {
        review: formatReview(review),
      },
    });
  } catch (error) {
    console.error('Update review error:', error);

    return sendError(
      res,
      500,
      'Failed to update review',
      'SERVER_ERROR'
    );
  }
}

// ============================================================
// 4. GET USER REVIEWS
// GET /api/reviews/user/:userId?type=received&page=1&limit=10
// ============================================================

export async function getUserReviews(req, res) {
  try {
    const { userId } = req.params;

    const {
      type = 'received',
      page = 1,
      limit = 10,
    } = req.query;

    if (!['received', 'written'].includes(type)) {
      return sendError(
        res,
        400,
        'Type must be received or written',
        'INVALID_REVIEW_TYPE'
      );
    }

    // Users may only retrieve their own written reviews.
    if (type === 'written' && userId !== req.user.id) {
      return sendError(
        res,
        403,
        'You can only view your own written reviews',
        'FORBIDDEN'
      );
    }

    const pageNumber = Math.max(1, Number(page) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(limit) || 10));
    const skip = (pageNumber - 1) * pageSize;

    const filter = type === 'received'
      ? {
          revieweeId: userId,
          status: 'ACTIVE',
        }
      : {
          reviewerId: userId,
        };

    const [reviews, total] = await Promise.all([
      Review.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize),

      Review.countDocuments(filter),
    ]);

    let summary = null;

    if (type === 'received') {
      const result = await Review.aggregate([
        {
          $match: {
            revieweeId: userId,
            status: 'ACTIVE',
          },
        },
        {
          $group: {
            _id: null,
            average: { $avg: '$rating' },
            count: { $sum: 1 },
            ratings: { $push: '$rating' },
          },
        },
      ]);

      if (result.length > 0) {
        const breakdown = {
          1: 0,
          2: 0,
          3: 0,
          4: 0,
          5: 0,
        };

        result[0].ratings.forEach((rating) => {
          breakdown[rating] += 1;
        });

        summary = {
          average: Number(result[0].average.toFixed(1)),
          count: result[0].count,
          breakdown,
        };
      } else {
        summary = {
          average: 0,
          count: 0,
          breakdown: {
            1: 0,
            2: 0,
            3: 0,
            4: 0,
            5: 0,
          },
        };
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        summary,
        reviews: reviews.map(formatReview),
        page: pageNumber,
        hasMore: skip + reviews.length < total,
      },
    });
  } catch (error) {
    console.error('Get user reviews error:', error);

    return sendError(
      res,
      500,
      'Failed to retrieve user reviews',
      'SERVER_ERROR'
    );
  }
}

// ============================================================
// 5. GET ONE REVIEW
// GET /api/reviews/:reviewId
// ============================================================

export async function getReviewById(req, res) {
  try {
    const { reviewId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(reviewId)) {
      return sendError(
        res,
        400,
        'Invalid review ID',
        'INVALID_REVIEW_ID'
      );
    }

    const review = await Review.findOne({
      _id: reviewId,
      status: 'ACTIVE',
    });

    if (!review) {
      return sendError(
        res,
        404,
        'Review not found',
        'REVIEW_NOT_FOUND'
      );
    }

    return res.status(200).json({
      success: true,
      data: {
        review: formatReview(review),
      },
    });
  } catch (error) {
    console.error('Get review by ID error:', error);

    return sendError(
      res,
      500,
      'Failed to retrieve review',
      'SERVER_ERROR'
    );
  }
}
