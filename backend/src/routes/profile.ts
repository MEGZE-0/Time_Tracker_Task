import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthGuards } from '../auth/middleware.js';
import { getAuthUser } from '../auth/middleware.js';
import { badRequest } from '../lib/errors.js';
import { parseOrThrow } from '../lib/validation.js';
import type { Repository } from '../repositories/types.js';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME_TO_EXT: Record<string, 'png' | 'jpg' | 'webp'> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

const base64AvatarSchema = z.object({
  fileName: z.string().trim().min(1, 'fileName is required.'),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp'], {
    errorMap: () => ({ message: 'Avatar must be a PNG, JPEG, or WebP image.' }),
  }),
  base64Data: z.string().trim().min(1, 'base64Data is required.'),
});

export function registerProfileRoutes(
  app: FastifyInstance,
  repo: Repository,
  guards: AuthGuards,
): void {
  app.post(
    '/profile/avatar',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Profile'],
        security: [{ bearerAuth: [] }],
        description: 'Upload profile avatar (PNG, JPEG, or WebP, max 2MB) via multipart or JSON base64.',
      },
    },
    async (request) => {
      const user = getAuthUser(request);

      let buffer: Buffer;
      let mimeType: 'image/png' | 'image/jpeg' | 'image/webp';

      if (request.isMultipart()) {
        const file = await request.file({
          limits: {
            fileSize: MAX_AVATAR_BYTES,
            files: 1,
          },
        });
        if (!file) {
          throw badRequest('Avatar file is required.');
        }

        const ext = ALLOWED_MIME_TO_EXT[file.mimetype];
        if (!ext) {
          throw badRequest('Avatar must be a PNG, JPEG, or WebP image.');
        }

        buffer = await file.toBuffer();
        mimeType = file.mimetype as 'image/png' | 'image/jpeg' | 'image/webp';
      } else {
        const body = parseOrThrow(base64AvatarSchema, request.body);
        const rawB64 = (
          body.base64Data.includes(',')
            ? body.base64Data.slice(body.base64Data.indexOf(',') + 1)
            : body.base64Data
        ).replace(/\s+/g, '');
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(rawB64) || rawB64.length % 4 !== 0) {
          throw badRequest('Invalid base64 image payload.');
        }
        buffer = Buffer.from(rawB64, 'base64');
        mimeType = body.mimeType;
      }

      if (buffer.length === 0) {
        throw badRequest('Avatar file cannot be empty.');
      }
      if (buffer.length > MAX_AVATAR_BYTES) {
        throw badRequest('Avatar file exceeds the 2MB maximum size.');
      }

      const ext = ALLOWED_MIME_TO_EXT[mimeType]!;
      const objectPath = `${user.id}/avatar.${ext}`;
      const stored = await repo.storeAvatar({
        userId: user.id,
        objectPath,
        bytes: buffer,
        contentType: mimeType,
      });
      await repo.updateProfileAvatarPath(user.id, stored.avatar_path);
      const updatedUser = (await repo.findProfileById(user.id)) ?? {
        ...user,
        avatar_path: stored.avatar_path,
        avatar_url: stored.avatar_url,
      };

      return {
        avatar_path: stored.avatar_path,
        avatar_url: stored.avatar_url,
        user: updatedUser,
      };
    },
  );

  app.get(
    '/employees',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Employees'],
        security: [{ bearerAuth: [] }],
        description: 'List all employee and staff profiles (admin/manager only).',
      },
    },
    async () => {
      const employees = await repo.listEmployees();
      return { data: employees };
    },
  );

  app.get(
    '/break-rules',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Break Rules'],
        security: [{ bearerAuth: [] }],
        description: 'List active break compliance rules.',
      },
    },
    async () => {
      const rules = await repo.listBreakRules(true);
      return { data: rules };
    },
  );
}
