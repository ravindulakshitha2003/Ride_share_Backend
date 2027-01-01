# Repository Guidelines

This checkout is the backend. Paths beginning with `backend/Ride_share_Backend/` in the shared instructions or skills are relative to this repository root. The mobile frontend and admin locations refer to separate checkouts in the wider workspace.

## Project Structure

- `backend/Ride_share_Backend/` contains the Express services `authentication_service`, `bookin_service`, `rideshare_service`, and `Notification_service`, plus the Nginx gateway configuration in `nginx/nginx.conf`. Backend tests live in each service's `tests/` directory where present.
- `frontEnd/Ride-share/` is the Expo React Native app. Routes live in `app/`, shared UI in `components/`, API clients in `api/`, and images in `assets/`.
- `web monitoring/share-ride-admin/` contains the Vite React dashboard (`frontend/src/`, `frontend/public/`), the Express API (`backend/src/`, `backend/tests/`), and the API contract (`docs/api-contract.yaml`). The workspace also contains a separate admin checkout under `web monitoring/clone/`.

## Build, Test, and Development Commands

Run `npm ci` from the package you are working on. Run these commands from that same package directory.

- Mobile app: `npm start` launches Expo, and `npm run android` builds and runs the native Android app.
- Backend services and admin API: `npm run dev` starts the service with Nodemon.
- Admin frontend: `npm run dev` starts Vite, `npm run build` produces the production bundle, and `npm run lint` runs ESLint.

## Coding Style and Naming

Match nearby JavaScript conventions, including indentation, quotes, and semicolons. React code typically uses two spaces, while some service modules use four. Use PascalCase for component names and `use` prefixes for hooks, as in `useRideSearch.jsx`. Preserve Expo Router filenames when changing existing screens.

When implementing or updating a task, add a concise comment to each function or event handler you create or modify that explains its purpose and any important behavior. Keep comments accurate and update them when the implementation changes.

## Testing

Run `npm test` in the authentication, booking, and rideshare packages for Node's built-in test runner, or in the admin backend for Vitest. Put new tests in the package's `tests/` directory and follow its `*.test.js`, `*.unit.test.js`, or `*.integration.test.js` pattern. For booking integration tests, run `npm run test:integration` with `DATABASE_URL` pointing to a local PostgreSQL test database with migrations applied. Add regression coverage for behavior changes. The test configs define no numeric coverage threshold.

## Commits and Pull Requests

Use short, action-oriented commit subjects. Recent history includes plain subjects and scoped prefixes such as `feat(auth):` and `fix(users):`. Open pull requests in the affected Git checkout, summarize the change, record verification commands and results, link related issues when available, and include screenshots for visible UI changes.

### GitHub workflow for new tasks and features

Use the GitHub MCP tools to identify the repository, check its current default branch, and create or update pull requests. Use local Git commands for fetching, branching, committing, and pushing the working checkout.

1. Identify the affected Git checkout and its remote. Fetch the latest default branch before beginning implementation.
2. Create a new, descriptively named task or feature branch from the fetched remote default branch. Preserve existing local changes by using a separate worktree when needed. Continue follow-up work for the same task on its existing branch.
3. Implement the requested changes and run the applicable verification. Review the diff, stage the task's changes, and commit them to the task branch with a clear commit message.
4. Push the task branch to GitHub and open a pull request against the repository's current default branch using the GitHub MCP tools. Include a descriptive title and a detailed description covering the purpose, changes, verification results, related issues, and any relevant screenshots or remaining limitations.
5. Report the branch name, commit, and pull request link when the task is complete. For a task affecting multiple Git checkouts, follow this workflow in each affected repository.
