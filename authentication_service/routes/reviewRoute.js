
import express from 'express';

import {
  createReview,
  getReviewContext,
  updateReview,
  getUserReviews,
  getReviewById,
} from '../controllers/reviewController.js';

import { verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// All review endpoints require authentication.
router.use(verifyToken);

// 1. Create a review.
router.post('/', createReview);

// 2. Get review context for a booking.
router.get('/booking/:bookingId/context', getReviewContext);

// 3. Get reviews written or received by a user.
router.get('/user/:userId', getUserReviews);

// 4. Update an existing review.
router.patch('/:reviewId', updateReview);

// 5. Get one review.
router.get('/:reviewId', getReviewById);

export default router;
