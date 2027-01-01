---
name: auth-and-identity-management
description: Authentication, JWT management, password hashing, multi-step email OTP verification, driver onboarding, and Cloudinary media uploads.
---

# Authentication & Identity Management Skill

## 1. Purpose of the Skill
This skill defines standards and implementation workflows for user authentication, password security, JWT token lifecycle, role-based authorization (passenger/driver), multi-step OTP verification, and secure media uploads using Cloudinary.

---

## 2. When to Use the Skill
- Creating or updating authentication endpoints (signup, login, email verification, password reset).
- Securing endpoints with JWT authentication middleware (`verifyToken`).
- Managing user roles and role transitions (`passenger` vs `driver`).
- Implementing driver registration, license verification, or vehicle management.
- Handling image uploads with Multer and streaming to Cloudinary.
- Implementing email OTP flows with rate limiting and expiration.

---

## 3. Existing Project Architecture & Conventions

Identity management is encapsulated within `backend/Ride_share_Backend/authentication_service`:

- **Data Models (Mongoose)**:
  - `User`: Basic profile, mobile, email, password hash, role (`passenger` or `driver`), gender, birthdate, `profilePhotoUrl`.
  - `Driver`: License details, approval status, active status.
  - `Vehicle`: Vehicle make, model, year, license plate, seat capacity, vehicle photo.
  - `EmailVerification`: Stores SHA-256 hashed OTP, expiration timestamp, attempt counters.

- **Token Lifecycle**:
  - **Access Token**: JWT containing `{ name, role }` with `subject: user._id.toString()`, expiry typically `1d`.
  - **Signup Token**: Temporary signed token issued after successful OTP verification, required to complete final registration.
  - **Reset Token**: Temporary signed token issued after OTP verification for password reset.

---

## 4. Step-by-Step Development Workflow

### Step 4.1: Implementing Protected Routes with JWT Middleware
In `src/middleware/authMiddleware.js`:
```javascript
import jwt from "jsonwebtoken";

export function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Authentication token required" });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = {
      id: decoded.sub,
      name: decoded.name,
      role: decoded.role,
    };
    next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
}
```

### Step 4.2: Enforcing Role-Based Access Control (RBAC)
```javascript
export function requireRole(allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: "Access forbidden: insufficient permissions" });
    }
    next();
  };
}
```

### Step 4.3: Multi-Step Email Verification Flow
1. **Request OTP (`/api/auth/send-verification-code`)**:
   - Generate 6-digit numeric OTP.
   - Hash OTP with SHA-256 before storing in database (`hashOtp(otp)`).
   - Set 10-minute expiration (`OTP_TTL_MS`).
   - Deliver OTP using Nodemailer via SMTP.
2. **Verify OTP (`/api/auth/verify-code`)**:
   - Verify attempt count is below threshold (`MAX_OTP_ATTEMPTS`).
   - Compare hash of submitted OTP against stored hash.
   - If valid, issue a temporary signed `signupToken`.
3. **Complete Registration (`/api/auth/register`)**:
   - Verify `signupToken` matches the verified email.
   - Hash password with `bcrypt.hash(password, 10)`.
   - Upload profile photo to Cloudinary.
   - Persist user record in MongoDB.

### Step 4.4: Cloudinary Media Uploads
Images are received into memory via Multer and streamed directly to Cloudinary:
```javascript
function uploadPhoto(buffer, folder = "share-ride/profile-photos") {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
        transformation: [{ width: 800, height: 800, crop: "limit" }],
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result.secure_url);
      }
    );
    stream.end(buffer);
  });
}
```

---

## 5. Coding Standards & Conventions

- **Sanitized Public User Output**: Never return `password` or internal verification tokens in API responses. Always transform user objects through `publicUser(user)`:
  ```javascript
  function publicUser(user) {
    return {
      id: user._id.toString(),
      name: user.name,
      mobile: user.mobile,
      email: user.email,
      role: user.role,
      gender: user.gender ?? null,
      dateOfBirth: user.dateOfBirth ? user.dateOfBirth.toISOString().slice(0, 10) : null,
      profilePhotoUrl: user.profilePhotoUrl ?? null,
    };
  }
  ```
- **Email Normalization**: Always trim and convert emails to lowercase: `email.trim().toLowerCase()`.
- **Mobile Number Formatting**: Normalize mobile phone prefixes (e.g. `077...` to `+9477...`).

---

## 6. Important Implementation Rules

1. **Never Store Plaintext Passwords or OTPs**: Passwords must be hashed with bcrypt; OTPs must be hashed with SHA-256 before persisting.
2. **Rate Limit Sensitive Endpoints**: Apply `express-rate-limit` on login, OTP dispatch, and password reset endpoints to mitigate brute force attacks.
3. **Graceful Cloudinary Error Handling**: Validate file size (max 5 MB) and MIME types (`image/jpeg`, `image/png`, `image/webp`) in Multer before attempting Cloudinary uploads.
4. **Environment Check**: Verify `JWT_SECRET`, `MONGO_URI`, and `CLOUDINARY_*` credentials on server startup; fail fast if missing.

---

## 7. Common Mistakes to Avoid

- **Storing Plaintext OTPs in Database**: Leaving raw OTPs in DB allows database readers to hijack user accounts.
- **Ignoring Token Expiry in Mobile Clients**: Failing to catch 401 errors on the client leaves users stuck in broken UI states instead of redirecting to login.
- **Leaking Password Hashes**: Returning raw Mongoose documents (`res.json(user)`) exposes the bcrypt password hash.

---

## 8. Testing & Verification Requirements

- Verify login returns valid JWT token and `publicUser` payload.
- Verify invalid credentials return `401 Unauthorized` without revealing whether the email or password was wrong.
- Verify expired or modified tokens are rejected by `verifyToken`.
- Verify upload rejects files larger than 5 MB or non-image MIME types.
