// The external web origins the apps link to, in one place. The Mac app, the phone app and Convex share this file. The Convex backend
// reads its own API origins from the deployment env (convex/config.ts); these are the pages people open. The agent's
// own pages come from the deployment, with its connection (Connection.web).
/** Capy's web app: threads, issues and Captain avatars. */
export const CAPY_WEB = 'https://capy.ai';
