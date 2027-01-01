---
name: expo-react-native-development
description: Development patterns, file-based routing with Expo Router, state management, API integration, and mobile standards for Expo SDK 58 and React Native.
---

# Expo & React Native Mobile Development Skill

## 1. Purpose of the Skill
This skill guides engineers and AI agents in developing, maintaining, and testing the Share-Ride cross-platform mobile client (`frontEnd/Ride-share`) built with Expo SDK 58, React Native 0.88, React 19, and Expo Router.

---

## 2. When to Use the Skill
- Creating or updating mobile screens, components, layouts, or navigators.
- Adding or modifying routes inside the `frontEnd/Ride-share/app` directory.
- Interacting with device hardware or native features (Maps, Location, SecureStore, Camera/ImagePicker, Push Notifications).
- Implementing authentication flows and state management using React Context.
- Integrating backend API endpoints via Axios or fetch clients.
- Installing new mobile packages or resolving Expo SDK compatibility issues.

---

## 3. Existing Project Architecture & Conventions

### Directory Layout (`frontEnd/Ride-share`):
```
frontEnd/Ride-share/
├── api/             # HTTP clients (client.js, bookingApi.js, notifications.js)
├── app/             # Expo Router file-based screens & navigators
│   ├── (auth)/      # Login, registration, OTP verify, password reset
│   ├── (booking)/   # Incoming requests, request details
│   ├── (dashbord)/  # Ride search, results, publish ride, profile, notifications
│   ├── (Driver)/    # Vehicle onboarding and management
│   └── _layout.jsx  # Root application layout and context providers
├── components/      # Reusable UI widgets (Field, IconField, RideCard, Chips)
├── config/          # Dynamic network IP configuration (bookingConfig.js)
├── context/         # React Contexts (authContext.jsx, notificationContext.jsx, RouteContext.jsx)
├── hooks/           # Custom hooks (useAuth, useNotifications, useRideSearch)
├── theme/           # Color palettes and global style constants (colors.js)
└── utils/           # Client helpers (date, formatting, validation)
```

### Core Technologies:
- **Expo SDK**: `~58.0.21` (Continuous Native Generation - CNG).
- **React Native**: `0.88.1`, **React**: `19.3.0`.
- **Navigation**: Expo Router (`~58.0.28`).
- **Icons**: `lucide-react-native` (`^1.67.0`) and `@expo/vector-icons`.
- **Storage**: `expo-secure-store` for sensitive tokens; `@react-native-async-storage/async-storage` for non-sensitive cache.
- **Maps**: `react-native-maps` (`1.29.11`).

---

## 4. Step-by-Step Development Workflow

### Step 4.1: Package Installation Rule
**CRITICAL**: Never use bare `npm install <package>` or `yarn add` for native libraries.
Always use:
```bash
npx expo install <package-name>
```
This guarantees the package version matches the current Expo SDK 58 runtime.
To check for compatibility issues or broken dependencies:
```bash
npx expo-doctor
npx expo install --fix
```

### Step 4.2: Creating Screens with Expo Router
1. Place route files inside `app/`:
   - Route groups in parentheses (e.g. `(auth)`, `(dashbord)`) group screens without affecting the URL path.
   - Root layouts (`_layout.jsx`) define Stack, Tabs, or Drawer navigators.
2. Route Navigation:
   ```jsx
   import { router, useLocalSearchParams } from 'expo-router';

   export default function RideDetailsScreen() {
     const { rideId } = useLocalSearchParams();

     const handleBookPress = () => {
       router.push({
         pathname: '/(dashbord)/request-ride',
         params: { rideId }
       });
     };

     return ( ... );
   }
   ```

### Step 4.3: Secure Authentication Context
Tokens are stored securely using `expo-secure-store`:
```jsx
import * as SecureStore from 'expo-secure-store';

export const TOKEN_KEY = 'access_token';

// Read token
const token = await SecureStore.getItemAsync(TOKEN_KEY);

// Save token on login
await SecureStore.setItemAsync(TOKEN_KEY, token);

// Remove on logout
await SecureStore.deleteItemAsync(TOKEN_KEY);
```

### Step 4.4: Dynamic Network Configuration (Connecting to Local Backend)
Because mobile devices on physical Wi-Fi cannot connect to `localhost`, the app automatically derives the laptop's LAN IP from the Expo connection:
```javascript
import Constants from 'expo-constants';

const expoHost = Constants.expoConfig?.hostUri?.split(':')[0];
const expoIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(expoHost ?? '') ? expoHost : null;

export const SERVER_IP = expoIp || '192.168.1.8'; // fallback
export const BASE_URL = `http://${SERVER_IP}:4001`;
```

---

## 5. Coding Standards & Conventions

- **Component Design**: Functional components using hooks. Keep UI screens decoupled from raw HTTP fetch calls; delegate data fetching to `api/` modules or custom hooks.
- **Form Controls**: Use existing reusable components (`components/Field.jsx`, `components/IconField.jsx`, `components/CodeInput.jsx`) to maintain consistent styling and error display.
- **Safe Area**: Wrap top-level screens in `SafeAreaView` from `react-native-safe-area-context` to prevent notch and navigation bar overlap.
- **Theme Usage**: Import semantic colors from `theme/colors.js` rather than hardcoding hex codes.

---

## 6. Important Implementation Rules

1. **Continuous Native Generation (CNG)**: Never manually modify or commit `ios/` or `android/` folders. Configure all native permissions, splash screens, and bundle identifiers in `app.json`.
2. **Handle Network Failures Gracefully**: Always handle offline scenarios and timeout errors (`AbortError`) with friendly user messages instead of crashing.
3. **Optimized Map Rendering**: When rendering routes on `react-native-maps`, avoid passing excessive raw GPS points. Simplify polylines or downsample coordinates to preserve 60 FPS performance.
4. **No Direct `console.error` Crashes**: Parse server error envelopes via `getErrorMessage(error)` in `api/client.js` to extract validation field errors.

---

## 7. Common Mistakes to Avoid

- **Using Bare `localhost` in Mobile HTTP Calls**: On physical phones or Android emulators (`10.0.2.2`), `localhost` refers to the mobile device itself, causing `Network Error` / connection refused.
- **Hardcoding Dimensions**: Using fixed pixel widths (`width: 380`) instead of flexbox or percentage layouts causes UI breakage across different screen sizes.
- **Forgetting Keyboard Dismissal**: Not wrapping form screens in `KeyboardAvoidingView` or `TouchableWithoutFeedback` causes keyboards to block submit buttons.

---

## 8. Testing & Verification Requirements

- Verify screens render cleanly on iOS and Android viewports without layout clipping.
- Verify authentication state persists across app reloads via `expo-secure-store`.
- Run typecheck and linting before submitting code:
  ```bash
  npx tsc --noEmit
  npx expo lint
  ```
