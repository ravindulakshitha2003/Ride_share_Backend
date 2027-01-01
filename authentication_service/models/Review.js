import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema(
  {
    bookingId: {
      type: String,
      required: true,
      trim: true,
    },

    reviewerId: {
      type: String,
      required: true,
    },

    reviewerName: {
      type: String,
      required: true,
    },

    reviewerRole: {
      type: String,
      required: true,
    },

    revieweeId: {
      type: String,
      required: true,
    },

    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },

    comment: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },

    status: {
      type: String,
      enum: ['ACTIVE', 'HIDDEN'],
      default: 'ACTIVE',
    },
  },
  {
    timestamps: true,
  }
);

// One reviewer can submit only one review for a booking.
reviewSchema.index(
  { bookingId: 1, reviewerId: 1 },
  { unique: true }
);

reviewSchema.index({ revieweeId: 1, status: 1 });

const Review = mongoose.model('Review', reviewSchema);

export default Review;