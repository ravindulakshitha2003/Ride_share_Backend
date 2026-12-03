import Review from '../models/Review.js';

export async function createReview(req, res) {
  try {
    const {
      bookingId,
      revieweeId,
      rating,
      comment = '',
    } = req.body;

    // Validate required fields.
    if (!bookingId || !revieweeId || rating === undefined) {
      return res.status(400).json({
        message: 'bookingId, revieweeId and rating are required',
      });
    }

    // Validate rating.
    if (
      !Number.isInteger(Number(rating)) ||
      Number(rating) < 1 ||
      Number(rating) > 5
    ) {
      return res.status(400).json({
        message: 'Rating must be a number between 1 and 5',
      });
    }

    // Validate comment.
    if (typeof comment !== 'string' || comment.length > 500) {
      return res.status(400).json({
        message: 'Comment must be 500 characters or fewer',
      });
    }

    // Get reviewer information from the authenticated JWT.
    const reviewerId = req.user.id;

    // Prevent users from reviewing themselves.
    if (reviewerId === revieweeId) {
      return res.status(400).json({
        message: 'You cannot review yourself',
      });
    }

    // Save the review in MongoDB.
    const review = await Review.create({
      bookingId,
      reviewerId,
      reviewerName: req.user.name,
      reviewerRole: req.user.role,
      revieweeId,
      rating: Number(rating),
      comment: comment.trim(),
    });

    return res.status(201).json({
      message: 'Review submitted successfully',
      review,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: 'You have already submitted a review for this booking',
      });
    }

    console.error('Create review error:', error);

    return res.status(500).json({
      message: 'Failed to submit review',
    });
  }
}