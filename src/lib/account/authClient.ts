/** The Better Auth browser client. Imported only by the sign-in panel, which loads on demand. */
import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({ plugins: [passkeyClient()] });
